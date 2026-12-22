export type PlaceStatus = 'want_to_visit' | 'visited';
/** Who can see a recommendation. No public visibility in the MVP. */
export type EntryVisibility = 'private' | 'friends';
export type FriendshipStatus = 'pending' | 'accepted' | 'blocked';

export interface AppUser {
  id: string;
  username: string;
  name: string;
  initials: string;
  color: string;
  isSample?: boolean;
  homeCity?: string;
  onboarded?: boolean;
}

export interface Friendship {
  id: string;
  requesterId: string;
  addresseeId: string;
  status: FriendshipStatus;
  /** Set only when status is `blocked`: the user who blocked the other. */
  blockedBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Place {
  id: string;
  name: string;
  /** Free-form location: launch seed is Delhi/Noida/Gurgaon, but any city works. */
  city: string;
  state: string;
  country: string;
  area: string;
  cuisine: string[];
  tags: string[];
  priceLevel: 1 | 2 | 3 | 4;
  lat: number;
  lng: number;
  sourceUrl: string;
  addedBy: string;
  createdAt: string;
}

export interface PlaceEntry {
  id: string;
  placeId: string;
  userId: string;
  status: PlaceStatus;
  rating: number | null;
  mustOrder: string;
  notes: string;
  visibility: EntryVisibility;
  updatedAt: string;
}

export interface CollectionState {
  version: 2;
  currentUserId: string;
  /** Demo-only placeholder invite code for the current user. Live invites are created server-side. */
  friendInviteCode: string;
  users: AppUser[];
  friendships: Friendship[];
  places: Place[];
  entries: PlaceEntry[];
}

export interface PlaceFormValues {
  name: string;
  city: string;
  state: string;
  country: string;
  area: string;
  cuisine: string;
  tags: string;
  priceLevel: 1 | 2 | 3 | 4;
  lat: number;
  lng: number;
  sourceUrl: string;
  status: PlaceStatus;
  rating: number | null;
  mustOrder: string;
  notes: string;
  visibility: EntryVisibility;
}

export interface ProfileSearchResult {
  id: string;
  username: string;
  name: string;
  initials: string;
  color: string;
  relationship: 'none' | 'friends' | 'incoming' | 'outgoing' | 'blocked';
}
