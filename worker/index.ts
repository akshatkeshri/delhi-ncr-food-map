interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

const ALLOWED_HOSTS = new Set([
  'google.com',
  'www.google.com',
  'maps.google.com',
  'goo.gl',
  'maps.app.goo.gl',
  'g.co',
  'consent.google.com',
]);

function isAllowedGoogleUrl(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
  if (ALLOWED_HOSTS.has(host)) {
    if (host === 'goo.gl') return url.pathname.startsWith('/maps');
    if (host === 'g.co') return url.pathname.startsWith('/kgs');
    if (host === 'maps.app.goo.gl') return true;
    if (host === 'consent.google.com') return true;
    return url.pathname.startsWith('/maps') || url.pathname.startsWith('/search') || host.startsWith('maps.');
  }
  // Regional Google Maps hosts, e.g. maps.google.co.in.
  return /^maps\.google\.[a-z]{2,}(?:\.[a-z]{2,})?$/.test(host);
}

function validCoords(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    !(lat === 0 && lng === 0)
  );
}

function decodeHtml(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\\u0026/g, '&')
    .replace(/\\u003d/g, '=')
    .trim();
}

function titleCasePlace(value: string): string {
  const cleaned = decodeHtml(value.replace(/\+/g, ' ')).replace(/\s+/g, ' ').trim();
  if (!cleaned) return cleaned;
  // Google slugs are often lowercase; keep names that already have capitals.
  if (/[A-Z]/.test(cleaned)) return cleaned;
  return cleaned.replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

function extractName(text: string, finalUrl: string): string | undefined {
  const place = finalUrl.match(/\/(?:place|search)\/([^/@?]+)/);
  if (place) {
    const name = titleCasePlace(decodeURIComponent(place[1]));
    if (name && !/^-?\d/.test(name)) return name;
  }
  const meta =
    text.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ??
    text.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i) ??
    text.match(/<title>([^<]+)<\/title>/i);
  if (meta) {
    const name = decodeHtml(meta[1])
      .replace(/\s*[-–|]\s*Google (Maps|Search).*$/i, '')
      .replace(/^Google Maps$/i, '')
      .trim();
    if (name) return name;
  }
  return undefined;
}

function extractCoords(text: string): { lat: number; lng: number } | null {
  const haystack = text
    .replace(/\\u0026/g, '&')
    .replace(/\\u003d/g, '=')
    .replace(/&amp;/g, '&');
  const patterns: RegExp[] = [
    /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/g,
    /!2d(-?\d+(?:\.\d+)?)!3d(-?\d+(?:\.\d+)?)/g,
    /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?:,\d+(?:\.\d+)?z)?/g,
    /[?&](?:ll|center|q|query|destination|daddr)=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g,
    /\[\s*(-?\d{1,2}\.\d{4,})\s*,\s*(-?\d{1,3}\.\d{4,})\s*\]/g,
    /"latitude"\s*:\s*(-?\d+(?:\.\d+)?)[^}]{0,80}"longitude"\s*:\s*(-?\d+(?:\.\d+)?)/g,
  ];
  for (const pattern of patterns) {
    for (const match of haystack.matchAll(pattern)) {
      const embedOrder = match[0].startsWith('!2d');
      const lat = Number(embedOrder ? match[2] : match[1]);
      const lng = Number(embedOrder ? match[1] : match[2]);
      if (validCoords(lat, lng)) return { lat, lng };
    }
  }
  return null;
}


function decodeBase64ish(value: string): string {
  try {
    const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
    const binary = atob(padded);
    return [...binary].map((ch) => (ch.charCodeAt(0) >= 32 && ch.charCodeAt(0) < 127 ? ch : ' ')).join(' ');
  } catch {
    return '';
  }
}

function queryFromUrl(rawUrl: string): string | undefined {
  try {
    const url = new URL(rawUrl);
    const pathQuery = url.pathname.match(/\/(?:place|search)\/([^/@?]+)/)?.[1];
    if (pathQuery) {
      const decoded = decodeURIComponent(pathQuery.replace(/\+/g, ' ')).trim();
      if (decoded && !/^-?\d/.test(decoded)) return decoded;
    }
    for (const key of ['q', 'query', 'destination', 'daddr', 'place_id', 'query_place_id', 'ftid', 'cid', 'ludocid']) {
      const value = url.searchParams.get(key)?.trim();
      if (value) return value;
    }
    // Google Search local-result links carry the place in pvq/lqi protobuf-ish
    // params. Decode printable strings and look for a Knowledge Graph id or
    // a readable place query inside.
    for (const key of ['pvq', 'lqi']) {
      const value = url.searchParams.get(key);
      if (!value) continue;
      const decoded = decodeBase64ish(value);
      const kg = decoded.match(/\/g\/[a-z0-9_]+/i)?.[0];
      if (kg) return kg;
      const readable = decoded
        .split(/\s{2,}/)
        .map((part) => part.trim())
        .find((part) => /^[A-Za-z][A-Za-z0-9 '&.,-]{4,80}$/.test(part));
      if (readable) return readable;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'public, max-age=3600',
    },
  });
}

function extractAddress(html: string, name?: string): string | undefined {
  const candidates: string[] = [];
  for (const match of html.matchAll(/"([^"]{10,180})"/g)) {
    const value = decodeHtml(match[1].replace(/\\u0026/g, '&'));
    if (!/\b\d{6}\b/.test(value)) continue;
    if ((value.match(/,/g) ?? []).length < 3) continue;
    if (/https?:|www\./i.test(value)) continue;
    candidates.push(value.replace(/,\s*India$/i, '').trim());
  }
  if (!candidates.length) return undefined;
  const cleanName = name?.trim().toLowerCase();
  const withoutName = cleanName
    ? candidates.filter(
        (value) => !value.split(',').some((part) => part.trim().toLowerCase() === cleanName),
      )
    : candidates;
  const pool = withoutName.length ? withoutName : candidates;
  return pool.sort((a, b) => b.length - a.length)[0];
}

async function embedLookup(
  rawQuery: string,
): Promise<{ lat: number; lng: number; name?: string; address?: string } | null> {
  let query = rawQuery;
  if (!/delhi|noida|gurgaon|gurugram|faridabad|ghaziabad/i.test(query) && !query.startsWith('/g/')) {
    query = `${query} Delhi NCR`;
  }
  const embed = new URL('https://www.google.com/maps/embed');
  embed.searchParams.set('origin', 'mfe');
  embed.searchParams.set('pb', `!1m2!2m1!1s${query}`);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(embed.toString(), {
      signal: controller.signal,
      headers: {
        'user-agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'accept-language': 'en-IN,en;q=0.9',
      },
    });
    const embedHtml = (await response.text().catch(() => '')).slice(0, 500_000);
    const coords = extractCoords(embedHtml);
    if (!coords) return null;
    const nameMatch = embedHtml.match(/"([^"]{2,80})",\["/);
    const name = nameMatch ? decodeHtml(nameMatch[1]) : undefined;
    return { ...coords, name, address: extractAddress(embedHtml, name) };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function withAddress(
  coords: { lat: number; lng: number },
  name: string | undefined,
  finalUrl: string,
): Promise<Response> {
  let address: string | undefined;
  if (name) {
    const found = await embedLookup(name);
    if (
      found?.address &&
      Math.abs(found.lat - coords.lat) < 0.008 &&
      Math.abs(found.lng - coords.lng) < 0.008
    ) {
      address = found.address;
    }
  }
  return json({ ...coords, name, address, finalUrl });
}

async function resolvePlace(request: Request): Promise<Response> {
  const requestUrl = new URL(request.url);
  const target = requestUrl.searchParams.get('url') ?? '';
  let current: URL;
  try {
    current = new URL(target);
  } catch {
    return json({ error: 'Invalid URL.' }, 400);
  }
  if (!isAllowedGoogleUrl(current)) {
    return json({ error: 'Only Google Maps links can be resolved.' }, 400);
  }

  // Coordinates already present in the pasted link need no fetch.
  const direct = extractCoords(current.toString());
  if (direct) {
    return withAddress(direct, extractName('', current.toString()), current.toString());
  }

  let finalUrl = current.toString();
  let html = '';
  for (let hop = 0; hop < 6; hop += 1) {
    if (!isAllowedGoogleUrl(current)) {
      const fallbackQuery = queryFromUrl(target);
      const fallback = fallbackQuery ? await embedLookup(fallbackQuery) : null;
      if (fallback) {
        return json({ lat: fallback.lat, lng: fallback.lng, name: fallback.name ?? extractName('', target), address: fallback.address, finalUrl: target });
      }
      return json({ error: 'Redirect left Google Maps; refusing to follow it.' }, 400);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let response: Response;
    try {
      response = await fetch(current.toString(), {
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          // Short share links (maps.app.goo.gl) serve desktop UAs a JS
          // deep-link interstitial with no redirect; mobile UAs get a 302
          // straight to the place URL with coordinates.
          'user-agent':
            current.hostname === 'maps.app.goo.gl' || current.hostname === 'goo.gl'
              ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
              : 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          'accept-language': 'en-IN,en;q=0.9',
          accept: 'text/html,application/xhtml+xml',
        },
      });
    } catch {
      return json({ error: 'Google Maps link could not be reached.' }, 502);
    } finally {
      clearTimeout(timer);
    }

    finalUrl = current.toString();
    const location = response.headers.get('location');
    if (response.status >= 300 && response.status < 400 && location) {
      let next: URL;
      try {
        next = new URL(location, current);
      } catch {
        return json({ error: 'Google returned an invalid redirect.' }, 502);
      }
      const continueUrl = next.searchParams.get('continue');
      if (next.hostname === 'consent.google.com' && continueUrl) {
        try {
          const continued = new URL(continueUrl);
          if (isAllowedGoogleUrl(continued)) {
            current = continued;
            continue;
          }
        } catch {
          // Fall through to normal redirect handling.
        }
      }
      const fromRedirect = extractCoords(next.toString());
      if (fromRedirect) {
        return withAddress(fromRedirect, extractName('', next.toString()), next.toString());
      }
      current = next;
      continue;
    }

    // Read a bounded slice; coordinates/meta live near the top or in scripts.
    const text = await response.text().catch(() => '');
    html = text.slice(0, 2_000_000);
    break;
  }

  let coords = extractCoords(`${finalUrl}
${html}`);
  let embedName: string | undefined;
  let embedAddress: string | undefined;
  if (!coords) {
    const query = queryFromUrl(finalUrl) ?? queryFromUrl(target) ?? extractName(html, finalUrl);
    const fallback = query ? await embedLookup(query) : null;
    if (fallback) {
      coords = { lat: fallback.lat, lng: fallback.lng };
      embedName = fallback.name;
      embedAddress = fallback.address;
    }
  }
  if (!coords) {
    return json(
      {
        error: 'Could not find coordinates in that Google Maps link.',
        name: extractName(html, finalUrl),
        finalUrl,
      },
      404,
    );
  }
  if (embedAddress) {
    return json({ ...coords, name: embedName ?? extractName(html, finalUrl), address: embedAddress, finalUrl });
  }
  return withAddress(coords, embedName ?? extractName(html, finalUrl), finalUrl);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api/search-place') {
      if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405);
      const q = (url.searchParams.get('q') ?? '').trim().slice(0, 120);
      if (q.length < 3) return json({ error: 'Search query too short.' }, 400);
      const found = await embedLookup(q);
      const inNcr = found && found.lat >= 28.3 && found.lat <= 28.92 && found.lng >= 76.8 && found.lng <= 77.68;
      if (!found || !inNcr) return json({ error: 'No Delhi NCR match found for that search.' }, 404);
      return json({ lat: found.lat, lng: found.lng, name: found.name, address: found.address });
    }
    if (url.pathname === '/api/resolve-place') {
      if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405);
      return resolvePlace(request);
    }
    if (url.pathname.startsWith('/api/')) return json({ error: 'Not found.' }, 404);
    return env.ASSETS.fetch(request);
  },
};
