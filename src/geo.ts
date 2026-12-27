export interface GeoSuggestion {
  label: string;
  name: string;
  area: string;
  city: string;
  state: string;
  country: string;
  lat: number;
  lng: number;
}

export interface ParsedGoogleLocation {
  lat?: number;
  lng?: number;
  query?: string;
  sourceUrl?: string;
  isShortLink: boolean;
}

function validCoords(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

function cleanQuery(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' ')).trim();
  } catch {
    return value.replace(/\+/g, ' ').trim();
  }
}

export function isGoogleMapsUrl(input: string): boolean {
  const match = input.trim().match(/https?:\/\/[^\s]+/i);
  if (!match) return false;
  try {
    const url = new URL(match[0].replace(/[),.]+$/, ''));
    const host = url.hostname.toLowerCase();
    return (
      ((host === 'google.com' || host.endsWith('.google.com') || /^maps\.google\.[a-z.]+$/.test(host)) &&
        (url.pathname.startsWith('/maps') || host.startsWith('maps.'))) ||
      (host === 'goo.gl' && url.pathname.startsWith('/maps')) ||
      host === 'maps.app.goo.gl' ||
      (host === 'g.co' && url.pathname.startsWith('/kgs'))
    );
  } catch {
    return false;
  }
}

export interface ResolvedGooglePlace {
  name?: string;
  address?: string;
  lat: number;
  lng: number;
  sourceUrl: string;
  finalUrl?: string;
}

/** Ask the Cloudflare Worker to resolve a Google link server-side. */
export async function resolveGoogleMapsLink(
  input: string,
  signal?: AbortSignal,
): Promise<ResolvedGooglePlace | null> {
  const match = input.trim().match(/https?:\/\/[^\s]+/i);
  const sourceUrl = match?.[0]?.replace(/[),.]+$/, '');
  if (!sourceUrl || !isGoogleMapsUrl(sourceUrl)) return null;
  try {
    const response = await fetch(`/api/resolve-place?url=${encodeURIComponent(sourceUrl)}`, {
      signal,
      headers: { accept: 'application/json' },
    });
    if (!response.ok) return null;
    const data = (await response.json()) as Partial<ResolvedGooglePlace>;
    if (
      typeof data.lat !== 'number' ||
      typeof data.lng !== 'number' ||
      !validCoords(data.lat, data.lng)
    ) {
      return null;
    }
    return {
      lat: data.lat,
      lng: data.lng,
      name: typeof data.name === 'string' ? data.name : undefined,
      address: typeof data.address === 'string' ? data.address : undefined,
      sourceUrl,
      finalUrl: typeof data.finalUrl === 'string' ? data.finalUrl : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Best-match place search via our Worker (Google embed lookup, biased to
 * Delhi NCR). Used when OpenStreetMap search misses a restaurant, which is
 * common for small/new Indian outlets. One result, exact pin.
 */
export async function searchGooglePlace(
  query: string,
): Promise<{ lat: number; lng: number; name?: string; address?: string } | null> {
  try {
    const response = await fetch(`/api/search-place?q=${encodeURIComponent(query.trim())}`);
    if (!response.ok) return null;
    const data = (await response.json()) as { lat?: unknown; lng?: unknown; name?: unknown; address?: unknown };
    if (typeof data.lat !== 'number' || typeof data.lng !== 'number') return null;
    if (!validCoords(data.lat, data.lng) || !isInDelhiNcr(data.lat, data.lng)) return null;
    return { lat: data.lat, lng: data.lng, name: typeof data.name === 'string' ? data.name : undefined, address: typeof data.address === 'string' ? data.address : undefined };
  } catch {
    return null;
  }
}

/**
 * Extract a location from common Google Maps links/shared text without
 * scraping Google. Short links (maps.app.goo.gl) contain no coordinates
 * client-side, so they are flagged for a graceful fallback message.
 */
export function parseGoogleMapsText(input: string): ParsedGoogleLocation {
  const text = input.trim();
  const urlMatch = text.match(/https?:\/\/[^\s]+/i);
  const sourceUrl = urlMatch?.[0]?.replace(/[),.]+$/, '');
  const isShortLink = Boolean(sourceUrl && /(?:maps\.app\.goo\.gl|goo\.gl\/maps)/i.test(sourceUrl));
  const haystack = sourceUrl ?? text;

  const patterns: RegExp[] = [
    /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/, // place coords in data param
    /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?:,\d+(?:\.\d+)?z)?/, // @lat,lng,zoom
    /[?&](?:ll|center)=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
    /[?&]q=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?:[&]|$)/,
    /[?&]query=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?:[&]|$)/,
    /[?&](?:destination|daddr)=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?:[&]|$)/,
    /\\u0026!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/,
    /^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/, // pasted coords (advanced fallback)
  ];
  for (const pattern of patterns) {
    const match = haystack.match(pattern);
    if (match) {
      const lat = Number(match[1]);
      const lng = Number(match[2]);
      if (validCoords(lat, lng)) {
        const placeMatch = haystack.match(/\/(?:place|search)\/([^/@?]+)/);
        return {
          lat,
          lng,
          query: placeMatch ? cleanQuery(placeMatch[1]) : undefined,
          sourceUrl,
          isShortLink,
        };
      }
    }
  }

  const placeMatch = haystack.match(/\/(?:place|search)\/([^/@?]+)/);
  if (placeMatch) return { query: cleanQuery(placeMatch[1]), sourceUrl, isShortLink };

  try {
    const url = new URL(haystack);
    for (const key of ['q', 'query', 'destination', 'daddr']) {
      const value = url.searchParams.get(key);
      if (value && !/^-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?$/.test(value)) {
        return { query: value.trim(), sourceUrl, isShortLink };
      }
    }
  } catch {
    // Not a URL: treat plain shared text as a search query if it looks like one.
    if (text && !/^https?:\/\//i.test(text)) return { query: text, isShortLink: false };
  }
  return { sourceUrl, isShortLink };
}

export const DELHI_NCR_BOUNDS = {
  south: 28.3,
  west: 76.8,
  north: 28.92,
  east: 77.68,
} as const;

export function isInDelhiNcr(lat: number, lng: number): boolean {
  return lat >= DELHI_NCR_BOUNDS.south && lat <= DELHI_NCR_BOUNDS.north
    && lng >= DELHI_NCR_BOUNDS.west && lng <= DELHI_NCR_BOUNDS.east;
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: Record<string, string | undefined>;
}

function photonToSuggestion(feature: PhotonFeature): GeoSuggestion | null {
  const coords = feature.geometry?.coordinates;
  if (!coords) return null;
  const [lng, lat] = coords;
  if (!validCoords(lat, lng)) return null;
  const p = feature.properties ?? {};
  const name = p.name || p.street || p.city || 'Dropped pin';
  const areaParts = [p.suburb || p.locality || p.district, p.street].filter(Boolean);
  const city = p.city || p.county || p.state || '';
  const labelParts = [name, ...areaParts, city, p.state, p.country].filter(
    (part, index, all) => part && all.indexOf(part) === index,
  );
  return {
    label: labelParts.join(', '),
    name,
    area: areaParts.join(', '),
    city,
    state: p.state || '',
    country: p.country || '',
    lat,
    lng,
  };
}

/**
 * Photon (OpenStreetMap) search-as-you-type. Public instance is fair-use:
 * callers must debounce, require a few characters, bias to the map centre,
 * and cache the chosen result (we store coords on the place).
 */
export async function photonSearch(
  query: string,
  bias?: { lat: number; lng: number },
  signal?: AbortSignal,
): Promise<GeoSuggestion[]> {
  const centre = bias ?? { lat: 28.58, lng: 77.22 }; // Delhi NCR bias by default.
  const variants = [...new Set([
    query.trim(),
    query.replace(/[\u2019']/g, '').trim(),
    query.replace(/[\u2019']/g, ' ').replace(/\s+/g, ' ').trim(),
  ].filter((value) => value.length >= 3))];

  const batches = await Promise.all(
    variants.slice(0, 2).map(async (variant) => {
      const params = new URLSearchParams({
        q: variant,
        limit: '15',
        lang: 'en',
        lat: String(centre.lat),
        lon: String(centre.lng),
        zoom: '12',
        location_bias_scale: '0.9',
        bbox: `${DELHI_NCR_BOUNDS.west},${DELHI_NCR_BOUNDS.south},${DELHI_NCR_BOUNDS.east},${DELHI_NCR_BOUNDS.north}`,
      });
      const response = await fetch(`https://photon.komoot.io/api/?${params}`, { signal });
      if (!response.ok) throw new Error(`Place search failed (${response.status})`);
      const data = (await response.json()) as { features?: PhotonFeature[] };
      return (data.features ?? [])
        .map(photonToSuggestion)
        .filter((item): item is GeoSuggestion => Boolean(item));
    }),
  );

  const seen = new Set<string>();
  return batches.flat().filter((item) => isInDelhiNcr(item.lat, item.lng)).filter((item) => {
    const key = `${item.label.toLowerCase()}|${item.lat.toFixed(5)}|${item.lng.toFixed(5)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 6);
}

/** Submit-time reverse lookup to prefill area/city for a dropped pin. */
export async function photonReverse(lat: number, lng: number): Promise<GeoSuggestion | null> {
  const params = new URLSearchParams({ lat: String(lat), lon: String(lng), lang: 'en' });
  const response = await fetch(`https://photon.komoot.io/reverse?${params}`);
  if (!response.ok) return null;
  const data = (await response.json()) as { features?: PhotonFeature[] };
  const first = data.features?.[0];
  return first ? photonToSuggestion(first) : null;
}

export function isValidRating(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 10;
}

export function normaliseRating(value: unknown): number | null {
  if (value == null || value === '') return null;
  const num = Number(value);
  return isValidRating(num) ? num : null;
}
