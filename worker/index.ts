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
]);

function isAllowedGoogleUrl(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
  if (ALLOWED_HOSTS.has(host)) {
    if (host === 'goo.gl') return url.pathname.startsWith('/maps');
    if (host === 'g.co') return url.pathname.startsWith('/kgs');
    if (host === 'maps.app.goo.gl') return true;
    return url.pathname.startsWith('/maps') || host.startsWith('maps.');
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
  const place = finalUrl.match(/\/place\/([^/@?]+)/);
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
    /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?:,\d+(?:\.\d+)?z)?/g,
    /[?&](?:ll|center|q|query|destination|daddr)=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g,
    /\[\s*(-?\d{1,2}\.\d{4,})\s*,\s*(-?\d{1,3}\.\d{4,})\s*\]/g,
    /"latitude"\s*:\s*(-?\d+(?:\.\d+)?)[^}]{0,80}"longitude"\s*:\s*(-?\d+(?:\.\d+)?)/g,
  ];
  for (const pattern of patterns) {
    for (const match of haystack.matchAll(pattern)) {
      const lat = Number(match[1]);
      const lng = Number(match[2]);
      if (validCoords(lat, lng)) return { lat, lng };
    }
  }
  return null;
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
    return json({ ...direct, name: extractName('', current.toString()), finalUrl: current.toString() });
  }

  let finalUrl = current.toString();
  let html = '';
  for (let hop = 0; hop < 6; hop += 1) {
    if (!isAllowedGoogleUrl(current)) {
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
          'user-agent':
            'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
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
      const fromRedirect = extractCoords(next.toString());
      if (fromRedirect) {
        return json({
          ...fromRedirect,
          name: extractName('', next.toString()),
          finalUrl: next.toString(),
        });
      }
      current = next;
      continue;
    }

    // Read a bounded slice; coordinates/meta live near the top or in scripts.
    const text = await response.text().catch(() => '');
    html = text.slice(0, 2_000_000);
    break;
  }

  let coords = extractCoords(`${finalUrl}\n${html}`);
  let embedName: string | undefined;
  if (!coords) {
    // Google's place page is a JS shell with no coordinates in the HTML.
    // Its embed endpoint, queried by place name, returns the exact pin.
    const query =
      extractName(html, finalUrl) ??
      (() => {
        try {
          const parsed = new URL(finalUrl);
          return parsed.searchParams.get('q') ?? parsed.searchParams.get('query') ?? undefined;
        } catch {
          return undefined;
        }
      })();
    if (query) {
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
              'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
            'accept-language': 'en-IN,en;q=0.9',
          },
        });
        const embedHtml = (await response.text().catch(() => '')).slice(0, 500_000);
        coords = extractCoords(embedHtml);
        const nameMatch = embedHtml.match(/"([^"]{2,80})",\["/);
        if (nameMatch) embedName = decodeHtml(nameMatch[1]);
      } catch {
        // Fall through to the 404 below.
      } finally {
        clearTimeout(timer);
      }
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
  return json({ ...coords, name: embedName ?? extractName(html, finalUrl), finalUrl });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api/resolve-place') {
      if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405);
      return resolvePlace(request);
    }
    if (url.pathname.startsWith('/api/')) return json({ error: 'Not found.' }, 404);
    return env.ASSETS.fetch(request);
  },
};
