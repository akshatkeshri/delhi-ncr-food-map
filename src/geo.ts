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
  return decodeURIComponent(value.replace(/\+/g, ' ')).trim();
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
    /^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/, // pasted coords (advanced fallback)
  ];
  for (const pattern of patterns) {
    const match = haystack.match(pattern);
    if (match) {
      const lat = Number(match[1]);
      const lng = Number(match[2]);
      if (validCoords(lat, lng)) {
        const placeMatch = haystack.match(/\/place\/([^/@?]+)/);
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

  const placeMatch = haystack.match(/\/place\/([^/@?]+)/);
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
  const areaParts = [p.district, p.suburb, p.locality, p.street].filter(Boolean);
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
  const params = new URLSearchParams({ q: query, limit: '6', lang: 'en' });
  if (bias) {
    params.set('lat', String(bias.lat));
    params.set('lon', String(bias.lng));
    params.set('zoom', '12');
    params.set('location_bias_scale', '0.6');
  }
  const response = await fetch(`https://photon.komoot.io/api/?${params}`, { signal });
  if (!response.ok) throw new Error(`Place search failed (${response.status})`);
  const data = (await response.json()) as { features?: PhotonFeature[] };
  return (data.features ?? [])
    .map(photonToSuggestion)
    .filter((item): item is GeoSuggestion => Boolean(item));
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
