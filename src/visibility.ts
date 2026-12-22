import type { CollectionState, Friendship, Place, PlaceEntry } from './types';

/**
 * Personalised-map rules, mirrored server-side by Postgres RLS
 * (see supabase/schema.sql: is_friend / can_view_entry / can_view_place).
 *
 * A viewer sees:
 *  - their own recommendations (private or friends-visible), and
 *  - friends-visible recommendations from accepted friends only.
 * Pending, removed, blocked and stranger recommendations never appear.
 */

export function acceptedFriendIds(state: CollectionState, viewerId = state.currentUserId): Set<string> {
  const ids = new Set<string>();
  for (const friendship of state.friendships) {
    if (friendship.status !== 'accepted') continue;
    if (friendship.requesterId === viewerId) ids.add(friendship.addresseeId);
    if (friendship.addresseeId === viewerId) ids.add(friendship.requesterId);
  }
  return ids;
}

export function isBlockedBetween(state: CollectionState, a: string, b: string): boolean {
  return state.friendships.some(
    (friendship) =>
      friendship.status === 'blocked' &&
      ((friendship.requesterId === a && friendship.addresseeId === b) ||
        (friendship.requesterId === b && friendship.addresseeId === a)),
  );
}

export function canViewEntry(
  entry: PlaceEntry,
  viewerId: string,
  friendIds: Set<string>,
  state: CollectionState,
): boolean {
  if (entry.userId === viewerId) return true;
  if (entry.visibility !== 'friends') return false;
  if (!friendIds.has(entry.userId)) return false;
  return !isBlockedBetween(state, viewerId, entry.userId);
}

export function visibleEntries(state: CollectionState, viewerId = state.currentUserId): PlaceEntry[] {
  const friendIds = acceptedFriendIds(state, viewerId);
  return state.entries.filter((entry) => canViewEntry(entry, viewerId, friendIds, state));
}

/**
 * A place is visible only if the viewer created it or has at least one
 * visible recommendation for it. A place created by a non-friend therefore
 * stays hidden unless the viewer (or a visible friend) has an entry on it.
 */
export function visiblePlaces(state: CollectionState, viewerId = state.currentUserId): Place[] {
  const entries = visibleEntries(state, viewerId);
  const placeIdsWithVisibleEntry = new Set(entries.map((entry) => entry.placeId));
  return state.places.filter(
    (place) => place.addedBy === viewerId || placeIdsWithVisibleEntry.has(place.id),
  );
}

export function relationshipWith(
  state: CollectionState,
  otherUserId: string,
  viewerId = state.currentUserId,
): { kind: 'self' | 'none' | 'friends' | 'incoming' | 'outgoing' | 'blocked'; friendship?: Friendship } {
  if (otherUserId === viewerId) return { kind: 'self' };
  const friendship = state.friendships.find(
    (item) =>
      (item.requesterId === viewerId && item.addresseeId === otherUserId) ||
      (item.requesterId === otherUserId && item.addresseeId === viewerId),
  );
  if (!friendship) return { kind: 'none' };
  if (friendship.status === 'accepted') return { kind: 'friends', friendship };
  if (friendship.status === 'blocked') return { kind: 'blocked', friendship };
  return friendship.requesterId === viewerId
    ? { kind: 'outgoing', friendship }
    : { kind: 'incoming', friendship };
}
