import type { CollectionState } from './types';

const STATE_BY_LAUNCH_CITY: Record<string, string> = {
  Delhi: 'Delhi',
  Noida: 'Uttar Pradesh',
  Gurgaon: 'Haryana',
};

function slugUsername(name: string, fallback: string): string {
  const slug = name
    .toLowerCase()
    .replace(/\(you\)/g, '')
    .replace(/·.*$/g, '')
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '');
  return slug || fallback;
}

/**
 * Accepts a v2 backup as-is and migrates a v1 group-based backup/localStorage
 * state into the friend-graph model: everyone who was in the old shared group
 * becomes an accepted friend of the current user, entries default to
 * friends-visible, and launch cities gain state/country.
 */
export function migrateState(raw: unknown): CollectionState | null {
  if (!raw || typeof raw !== 'object') return null;
  const parsed = raw as Record<string, unknown>;
  if (!Array.isArray(parsed.users) || !Array.isArray(parsed.places) || !Array.isArray(parsed.entries)) {
    return null;
  }
  if (parsed.version === 2 && Array.isArray(parsed.friendships)) {
    const state = parsed as unknown as CollectionState;
    state.entries = state.entries.map((entry) => ({
      ...entry,
      rating:
        entry.rating != null && Number.isInteger(entry.rating) && entry.rating >= 1 && entry.rating <= 10
          ? entry.rating
          : null,
    }));
    return state;
  }
  if (parsed.version !== 1) return null;

  const currentUserId = String(parsed.currentUserId ?? '');
  const now = new Date().toISOString();
  const users = (parsed.users as Array<Record<string, unknown>>).map((user, index) => ({
    id: String(user.id),
    username: slugUsername(String(user.name ?? ''), `user${index + 1}`),
    name: String(user.name ?? 'Food explorer'),
    initials: String(user.initials ?? 'U'),
    color: String(user.color ?? '#c2410c'),
    isSample: Boolean(user.isSample),
  }));
  const friendships = users
    .filter((user) => user.id !== currentUserId)
    .map((user) => ({
      id: `migrated-${user.id}`,
      requesterId: currentUserId,
      addresseeId: user.id,
      status: 'accepted' as const,
      createdAt: now,
      updatedAt: now,
    }));
  const places = (parsed.places as Array<Record<string, unknown>>).map((place) => ({
    id: String(place.id),
    name: String(place.name ?? ''),
    city: String(place.city ?? ''),
    state: String(place.state ?? STATE_BY_LAUNCH_CITY[String(place.city ?? '')] ?? ''),
    country: String(place.country ?? 'India'),
    area: String(place.area ?? ''),
    cuisine: Array.isArray(place.cuisine) ? (place.cuisine as string[]) : [],
    tags: Array.isArray(place.tags) ? (place.tags as string[]) : [],
    priceLevel: (Number(place.priceLevel) || 2) as 1 | 2 | 3 | 4,
    lat: Number(place.lat),
    lng: Number(place.lng),
    sourceUrl: String(place.sourceUrl ?? ''),
    addedBy: String(place.addedBy ?? currentUserId),
    createdAt: String(place.createdAt ?? now),
  }));
  const entries = (parsed.entries as Array<Record<string, unknown>>).map((entry) => ({
    id: String(entry.id),
    placeId: String(entry.placeId),
    userId: String(entry.userId),
    status: entry.status === 'visited' ? ('visited' as const) : ('want_to_visit' as const),
    rating: entry.rating == null ? null : Math.min(10, Math.max(1, Math.round(Number(entry.rating) <= 5 ? Number(entry.rating) * 2 : Number(entry.rating)))),
    mustOrder: String(entry.mustOrder ?? ''),
    notes: String(entry.notes ?? ''),
    visibility: entry.visibility === 'private' ? ('private' as const) : ('friends' as const),
    updatedAt: String(entry.updatedAt ?? now),
  }));

  return {
    version: 2,
    currentUserId,
    friendInviteCode: 'DEMO-FOOD-FRIENDS',
    users,
    friendships,
    places,
    entries,
  };
}
