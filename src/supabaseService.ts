import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from './supabaseClient';
import type {
  AppUser,
  CollectionState,
  Friendship,
  Place,
  PlaceEntry,
  PlaceFormValues,
  ProfileSearchResult,
} from './types';

function requireClient() {
  if (!supabase) throw new Error('Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.');
  return supabase;
}

function splitList(value: string): string[] {
  return value.split(',').map((item) => item.trim()).filter(Boolean);
}

const COLORS = ['#c2410c', '#0f766e', '#7c3aed', '#0369a1', '#be185d', '#a16207', '#15803d'];
function colorFor(id: string): string {
  let hash = 0;
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return COLORS[hash % COLORS.length];
}
function initialsFor(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || 'U';
}

function redirectUrl(): string {
  const invite = new URLSearchParams(window.location.search).get('friendInvite');
  const base = `${window.location.origin}${window.location.pathname}`;
  return invite ? `${base}?friendInvite=${encodeURIComponent(invite)}` : base;
}

// Auth: Google, email magic link, email/username + password.
// Username+password goes through the `username-login` Edge Function so the
// account email is never exposed to the browser (see supabase/functions/).

export async function signInWithGoogle(): Promise<void> {
  const { error } = await requireClient().auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: redirectUrl() },
  });
  if (error) throw error;
}

export async function sendMagicLink(email: string): Promise<void> {
  const { error } = await requireClient().auth.signInWithOtp({
    email: email.trim(),
    options: { emailRedirectTo: redirectUrl(), shouldCreateUser: true },
  });
  if (error) throw error;
}

export async function signUpWithPassword(input: {
  email: string;
  password: string;
  username: string;
  displayName: string;
  homeCity: string;
}): Promise<'confirm_email' | 'signed_in'> {
  const { data, error } = await requireClient().auth.signUp({
    email: input.email.trim(),
    password: input.password,
    options: {
      emailRedirectTo: redirectUrl(),
      data: {
        username: input.username.trim().toLowerCase().replace(/^@/, ''),
        display_name: input.displayName.trim(),
        home_city: input.homeCity.trim(),
      },
    },
  });
  if (error) throw error;
  return data.session ? 'signed_in' : 'confirm_email';
}

async function invokeUsernameLogin(body: Record<string, unknown>) {
  const { data, error } = await requireClient().functions.invoke('username-login', { body });
  if (!error) return data;

  if (error instanceof FunctionsHttpError) {
    let payload: { error?: string } | null = null;
    try {
      payload = await error.context.clone().json();
    } catch {
      // Fall through to the status-based message below.
    }
    if (payload?.error) throw new Error(payload.error);
    if (error.context.status === 404) {
      throw new Error('Username login is not deployed yet. Log in with your email instead.');
    }
    throw new Error(`Username login failed (${error.context.status}). Try email login instead.`);
  }
  throw new Error('Could not reach username login. Check your connection or log in with your email.');
}

export async function signInWithPassword(identifier: string, password: string): Promise<void> {
  const client = requireClient();
  const id = identifier.trim();
  if (id.includes('@') && !id.startsWith('@')) {
    const { error } = await client.auth.signInWithPassword({ email: id, password });
    if (error) throw error;
    return;
  }
  const username = id.replace(/^@/, '').toLowerCase();
  const data = await invokeUsernameLogin({ action: 'login', username, password });
  const session = (data as { session?: { access_token: string; refresh_token: string } })?.session;
  if (!session) throw new Error('Invalid username or password.');
  const { error: sessionError } = await client.auth.setSession(session);
  if (sessionError) throw sessionError;
}

export async function requestPasswordReset(identifier: string): Promise<void> {
  const client = requireClient();
  const id = identifier.trim();
  if (id.includes('@') && !id.startsWith('@')) {
    const { error } = await client.auth.resetPasswordForEmail(id, { redirectTo: redirectUrl() });
    if (error) throw error;
    return;
  }
  await invokeUsernameLogin({
    action: 'reset',
    username: id.replace(/^@/, '').toLowerCase(),
    redirectTo: redirectUrl(),
  });
}

export async function updatePassword(password: string): Promise<void> {
  const { error } = await requireClient().auth.updateUser({ password });
  if (error) throw error;
}

export async function signOut(): Promise<void> {
  const { error } = await requireClient().auth.signOut();
  if (error) throw error;
}

// Live state load (RLS decides what is visible; client also filters).

interface ProfileRow {
  id: string;
  username: string;
  display_name: string;
  home_city: string;
  onboarded_at: string | null;
}

function toAppUser(row: ProfileRow): AppUser {
  return {
    id: row.id,
    username: row.username,
    name: row.display_name,
    initials: initialsFor(row.display_name),
    color: colorFor(row.id),
    homeCity: row.home_city,
    onboarded: Boolean(row.onboarded_at),
  };
}

export async function loadLiveState(userId: string): Promise<CollectionState> {
  const client = requireClient();
  let profile: ProfileRow | null = null;
  for (let attempt = 0; attempt < 4 && !profile; attempt += 1) {
    const { data } = await client.from('profiles').select('*').eq('id', userId).maybeSingle();
    profile = (data as ProfileRow | null) ?? null;
    if (!profile) await new Promise((resolve) => setTimeout(resolve, 400));
  }
  if (!profile) {
    const fallback = `foodie.${userId.slice(0, 6)}`;
    const { data, error } = await client
      .from('profiles')
      .insert({ id: userId, username: fallback, display_name: 'Food explorer' })
      .select('*')
      .single();
    if (error) throw error;
    profile = data as ProfileRow;
  }

  const [friendshipsRes, placesRes, entriesRes] = await Promise.all([
    client.from('friendships').select('*').order('created_at', { ascending: false }),
    client.from('places').select('*').order('created_at', { ascending: false }).limit(1000),
    client.from('place_entries').select('*').order('updated_at', { ascending: false }).limit(2000),
  ]);
  if (friendshipsRes.error) throw friendshipsRes.error;
  if (placesRes.error) throw placesRes.error;
  if (entriesRes.error) throw entriesRes.error;

  const friendships: Friendship[] = (friendshipsRes.data ?? []).map((row: Record<string, unknown>) => ({
    id: String(row.id),
    requesterId: String(row.requester_id),
    addresseeId: String(row.addressee_id),
    status: row.status as Friendship['status'],
    blockedBy: (row.blocked_by as string | null) ?? null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }));

  const places: Place[] = (placesRes.data ?? []).map((row: Record<string, unknown>) => ({
    id: String(row.id),
    name: String(row.name),
    city: String(row.city),
    state: String(row.state ?? ''),
    country: String(row.country ?? ''),
    area: String(row.area ?? ''),
    cuisine: (row.cuisine as string[]) ?? [],
    tags: (row.tags as string[]) ?? [],
    priceLevel: (Number(row.price_level) || 2) as Place['priceLevel'],
    lat: Number(row.lat),
    lng: Number(row.lng),
    sourceUrl: String(row.source_url ?? ''),
    addedBy: String(row.added_by),
    createdAt: String(row.created_at),
  }));

  const entries: PlaceEntry[] = (entriesRes.data ?? []).map((row: Record<string, unknown>) => ({
    id: String(row.id),
    placeId: String(row.place_id),
    userId: String(row.user_id),
    status: row.status as PlaceEntry['status'],
    rating: row.rating == null ? null : Number(row.rating),
    mustOrder: String(row.must_order ?? ''),
    notes: String(row.notes ?? ''),
    visibility: row.visibility === 'private' ? 'private' : 'friends',
    updatedAt: String(row.updated_at),
  }));

  const profileIds = new Set<string>([userId]);
  friendships.forEach((f) => { profileIds.add(f.requesterId); profileIds.add(f.addresseeId); });
  entries.forEach((e) => profileIds.add(e.userId));
  places.forEach((p) => profileIds.add(p.addedBy));

  const { data: profileRows, error: profilesError } = await client
    .from('profiles')
    .select('*')
    .in('id', [...profileIds]);
  if (profilesError) throw profilesError;
  const users = ((profileRows ?? []) as ProfileRow[]).map(toAppUser);
  if (!users.some((user) => user.id === userId)) users.unshift(toAppUser(profile));

  return {
    version: 2,
    currentUserId: userId,
    friendInviteCode: '',
    users,
    friendships,
    places,
    entries,
  };
}

export async function updateLiveProfile(input: {
  username: string;
  displayName: string;
  homeCity: string;
}): Promise<void> {
  const client = requireClient();
  const { data: auth } = await client.auth.getUser();
  if (!auth.user) throw new Error('Not signed in.');
  const { error } = await client
    .from('profiles')
    .update({
      username: input.username.trim().toLowerCase().replace(/^@/, ''),
      display_name: input.displayName.trim(),
      home_city: input.homeCity.trim(),
      onboarded_at: new Date().toISOString(),
    })
    .eq('id', auth.user.id);
  if (error) {
    if (/duplicate|unique/i.test(error.message)) throw new Error('That username is already taken.');
    throw error;
  }
}

// Places / entries

function inferCity(values: PlaceFormValues): string {
  const city = values.city.trim();
  if (city && !/^(south east|north|north west|west|east|central|new) delhi$/i.test(city)) return city;
  if (/delhi/i.test(`${city} ${values.area} ${values.state}`)) return 'Delhi';
  if (values.lat > 28.45 && values.lat < 28.75 && values.lng > 77.3) return 'Noida';
  if (values.lat > 28.35 && values.lat < 28.55 && values.lng < 77.15) return 'Gurgaon';
  return city || 'Delhi';
}

export async function saveLivePlace(input: {
  placeId?: string;
  isPlaceOwner: boolean;
  userId: string;
  values: PlaceFormValues;
}): Promise<void> {
  const client = requireClient();
  const { values } = input;
  const name = values.name.trim();
  if (!name) throw new Error('Give the place a name.');
  if (
    !Number.isFinite(values.lat) || !Number.isFinite(values.lng) ||
    values.lat < -90 || values.lat > 90 || values.lng < -180 || values.lng > 180
  ) {
    throw new Error('That pin location looks invalid. Search again or drop the pin on the map.');
  }

  let placeId = input.placeId;
  let createdPlaceId: string | null = null;

  try {
    if (!placeId || input.isPlaceOwner) {
      const placeRow = {
        name,
        city: inferCity(values),
        state: values.state.trim() || (/delhi/i.test(`${values.city} ${values.area}`) ? 'Delhi' : ''),
        country: values.country.trim() || 'India',
        area: values.area.trim(),
        cuisine: splitList(values.cuisine),
        tags: splitList(values.tags),
        price_level: values.priceLevel,
        lat: values.lat,
        lng: values.lng,
        source_url: values.sourceUrl.trim(),
        added_by: input.userId,
      };
      if (placeId) {
        const { error } = await client.from('places').update(placeRow).eq('id', placeId);
        if (error) throw error;
      } else {
        // Client-generated id + no RETURNING select: avoids RLS/read-back
        // edge cases and lets us clean up if the entry insert fails.
        placeId = crypto.randomUUID();
        createdPlaceId = placeId;
        const { error } = await client.from('places').insert({ id: placeId, ...placeRow });
        if (error) throw error;
      }
    }

    if (!placeId) throw new Error('Missing place id.');

    const entryRow = {
      place_id: placeId,
      user_id: input.userId,
      status: values.status,
      rating: values.status === 'visited' ? values.rating : null,
      must_order: values.mustOrder.trim(),
      notes: values.notes.trim(),
      visibility: values.visibility,
    };

    const { data: existing, error: existingError } = await client
      .from('place_entries')
      .select('id')
      .eq('place_id', placeId)
      .eq('user_id', input.userId)
      .maybeSingle();
    if (existingError) throw existingError;

    if (existing) {
      const { error } = await client
        .from('place_entries')
        .update(entryRow)
        .eq('place_id', placeId)
        .eq('user_id', input.userId);
      if (error) throw error;
    } else {
      const { error } = await client.from('place_entries').insert(entryRow);
      if (error) throw error;
    }
  } catch (error) {
    if (createdPlaceId) {
      // Best-effort cleanup so a failed save does not leave an orphan pin.
      await client.from('places').delete().eq('id', createdPlaceId).then(
        () => undefined,
        () => undefined,
      );
    }
    throw error;
  }
}

export async function deleteLiveEntry(placeId: string, userId: string): Promise<void> {
  const { error } = await requireClient()
    .from('place_entries')
    .delete()
    .eq('place_id', placeId)
    .eq('user_id', userId);
  if (error) throw error;
}

export async function deleteLivePlace(placeId: string): Promise<void> {
  const { error } = await requireClient().from('places').delete().eq('id', placeId);
  if (error) throw error;
}

// Friends

export async function searchLiveProfiles(query: string): Promise<ProfileSearchResult[]> {
  const { data, error } = await requireClient().rpc('search_profiles', { search_query: query });
  if (error) throw error;
  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    id: String(row.id),
    username: String(row.username),
    name: String(row.display_name),
    initials: initialsFor(String(row.display_name)),
    color: colorFor(String(row.id)),
    relationship: row.relationship as ProfileSearchResult['relationship'],
  }));
}

export async function sendLiveFriendRequest(username: string): Promise<string> {
  const { data, error } = await requireClient().rpc('send_friend_request', { target_username: username });
  if (error) throw error;
  return String(data);
}

export async function respondLiveFriendRequest(friendshipId: string, accept: boolean): Promise<string> {
  const { data, error } = await requireClient().rpc('respond_friend_request', {
    target_friendship_id: friendshipId,
    accept,
  });
  if (error) throw error;
  return String(data);
}

export async function removeLiveFriendship(friendshipId: string): Promise<string> {
  const { data, error } = await requireClient().rpc('remove_friendship', {
    target_friendship_id: friendshipId,
  });
  if (error) throw error;
  return String(data);
}

export async function blockLiveUser(userId: string): Promise<string> {
  const { data, error } = await requireClient().rpc('block_user', { target_user_id: userId });
  if (error) throw error;
  return String(data);
}

export async function unblockLiveUser(userId: string): Promise<string> {
  const { data, error } = await requireClient().rpc('unblock_user', { target_user_id: userId });
  if (error) throw error;
  return String(data);
}

export async function createLiveFriendInvite(): Promise<string> {
  const { data, error } = await requireClient().rpc('create_friend_invite');
  if (error) throw error;
  return String(data);
}

export async function redeemLiveFriendInvite(code: string): Promise<string> {
  const { data, error } = await requireClient().rpc('redeem_friend_invite', { invite_code: code });
  if (error) throw error;
  return String(data);
}
