import { formatError } from './errors';
import { useRef, useState } from 'react';
import { migrateState } from './stateMigration';
import { sampleState } from './sampleData';
import { relationshipWith } from './visibility';
import {
  blockLiveUser,
  createLiveFriendInvite,
  removeLiveFriendship,
  respondLiveFriendRequest,
  searchLiveProfiles,
  sendLiveFriendRequest,
  signOut,
  unblockLiveUser,
  updateLiveProfile,
} from './supabaseService';
import type {
  AppUser,
  CollectionState,
  Place,
  PlaceEntry,
  PlaceStatus,
  ProfileSearchResult,
} from './types';

export function priceLabel(level: number): string {
  return '₹'.repeat(Math.max(1, Math.min(4, level)));
}

export function ratingLabel(rating: number | null): string {
  return rating == null ? 'Not rated' : `${rating}/10`;
}

function Avatar({ user }: { user?: AppUser }) {
  return (
    <span className="avatar" style={{ background: user?.color ?? '#78716c' }} aria-hidden="true">
      {user?.initials ?? '?'}
    </span>
  );
}

interface PlacesPanelProps {
  mode: 'demo' | 'live';
  places: Place[];
  totalVisible: number;
  entriesByPlace: Map<string, PlaceEntry[]>;
  userById: Map<string, AppUser>;
  currentUserId: string;
  friendCount: number;
  search: string;
  setSearch: (value: string) => void;
  cityFilter: string;
  setCityFilter: (value: string) => void;
  cityOptions: string[];
  statusFilter: 'all' | PlaceStatus;
  setStatusFilter: (value: 'all' | PlaceStatus) => void;
  cuisineFilter: string;
  setCuisineFilter: (value: string) => void;
  cuisineOptions: string[];
  personFilter: string;
  setPersonFilter: (value: string) => void;
  personOptions: AppUser[];
  priceFilter: string;
  setPriceFilter: (value: string) => void;
  sortMode: 'recent' | 'rating' | 'distance';
  setSortMode: (value: 'recent' | 'rating' | 'distance') => void;
  hasLocation: boolean;
  selectedPlaceId: string | null;
  onSelect: (place: Place) => void;
  showList: boolean;
}

export function PlacesPanel(props: PlacesPanelProps) {
  const {
    mode, places, totalVisible, entriesByPlace, userById, currentUserId, friendCount,
    search, setSearch, cityFilter, setCityFilter, cityOptions,
    statusFilter, setStatusFilter, cuisineFilter, setCuisineFilter, cuisineOptions,
    personFilter, setPersonFilter, personOptions, priceFilter, setPriceFilter, sortMode, setSortMode, hasLocation,
    selectedPlaceId, onSelect, showList,
  } = props;
  const myCount = places.filter((place) =>
    (entriesByPlace.get(place.id) ?? []).some((entry) => entry.userId === currentUserId),
  ).length;

  return (
    <div>
      {!showList && <div className="stats-row">
        <div><strong>{totalVisible}</strong><span>on your map</span></div>
        <div><strong>{myCount}</strong><span>your recs</span></div>
        <div><strong>{friendCount}</strong><span>friends</span></div>
        <div><strong>{places.length}</strong><span>shown</span></div>
      </div>}
      {mode === 'demo' && (
        <p className="demo-note">
          Demo mode: sample friends and pins, saved only in this browser. Pending/stranger recs are
          hidden — accept Aarav in Friends to see his pins appear. Connect Supabase for real sharing.
        </p>
      )}
      {!showList && friendCount === 0 && (
        <p className="demo-note">No friends yet — your map only shows your own recs. Add friends to see theirs.</p>
      )}
      <div className="search-box">
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search place, area, cuisine, must-order…"
          aria-label="Search visible places"
        />
      </div>
      {showList && (
        <div className="list-toolbar">
          <span>{places.length} {places.length === 1 ? 'place' : 'places'}</span>
          <label>
            Sort
            <select value={sortMode} onChange={(event) => setSortMode(event.target.value as PlacesPanelProps['sortMode'])}>
              <option value="recent">Recently added</option>
              <option value="rating">Highest rated</option>
              <option value="distance" disabled={!hasLocation}>Nearest</option>
            </select>
          </label>
        </div>
      )}
      {showList ? (
        <details className="list-filters">
          <summary>Filters</summary>
          <div className="filters">
        <label>
          City
          <select value={cityFilter} onChange={(event) => setCityFilter(event.target.value)}>
            <option value="All">All cities</option>
            {cityOptions.map((city) => <option key={city} value={city}>{city}</option>)}
          </select>
        </label>
        <label>
          Status
          <select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as 'all' | PlaceStatus)}
          >
            <option value="all">Want + visited</option>
            <option value="want_to_visit">Want to visit</option>
            <option value="visited">Visited</option>
          </select>
        </label>
        <label>
          Cuisine / tag
          <select value={cuisineFilter} onChange={(event) => setCuisineFilter(event.target.value)}>
            <option value="all">All cuisines</option>
            {cuisineOptions.map((cuisine) => <option key={cuisine} value={cuisine}>{cuisine}</option>)}
          </select>
        </label>
        <label>
          Recommended by
          <select value={personFilter} onChange={(event) => setPersonFilter(event.target.value)}>
            <option value="all">Me + friends</option>
            {personOptions.map((user) => (
              <option key={user.id} value={user.id}>
                {user.id === currentUserId ? 'Me' : user.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Price
          <select value={priceFilter} onChange={(event) => setPriceFilter(event.target.value)}>
            <option value="all">Any price</option>
            <option value="1">₹ cheap</option>
            <option value="2">₹₹ moderate</option>
            <option value="3">₹₹₹ pricey</option>
            <option value="4">₹₹₹₹ splurge</option>
          </select>
        </label>
        <label>
          Sort
          <select
            value={sortMode}
            onChange={(event) => setSortMode(event.target.value as PlacesPanelProps['sortMode'])}
          >
            <option value="recent">Recently added</option>
            <option value="rating">Highest rated</option>
            <option value="distance" disabled={!hasLocation}>Nearest (tap Near me first)</option>
          </select>
        </label>
          </div>
        </details>
      ) : (
        <div className="filters">
          <label>City<select value={cityFilter} onChange={(event) => setCityFilter(event.target.value)}><option value="All">All cities</option>{cityOptions.map((city) => <option key={city} value={city}>{city}</option>)}</select></label>
          <label>Status<select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as 'all' | PlaceStatus)}><option value="all">Want + visited</option><option value="want_to_visit">Want to visit</option><option value="visited">Visited</option></select></label>
          <label>Cuisine / tag<select value={cuisineFilter} onChange={(event) => setCuisineFilter(event.target.value)}><option value="all">All cuisines</option>{cuisineOptions.map((cuisine) => <option key={cuisine} value={cuisine}>{cuisine}</option>)}</select></label>
          <label>Recommended by<select value={personFilter} onChange={(event) => setPersonFilter(event.target.value)}><option value="all">Me + friends</option>{personOptions.map((user) => <option key={user.id} value={user.id}>{user.id === currentUserId ? 'Me' : user.name}</option>)}</select></label>
          <label>Price<select value={priceFilter} onChange={(event) => setPriceFilter(event.target.value)}><option value="all">Any price</option><option value="1">₹ cheap</option><option value="2">₹₹ moderate</option><option value="3">₹₹₹ pricey</option><option value="4">₹₹₹₹ splurge</option></select></label>
          <label>Sort<select value={sortMode} onChange={(event) => setSortMode(event.target.value as PlacesPanelProps['sortMode'])}><option value="recent">Recently added</option><option value="rating">Highest rated</option><option value="distance" disabled={!hasLocation}>Nearest (tap Near me first)</option></select></label>
        </div>
      )}

      <div className={showList ? 'rec-list' : 'place-list'}>
        {places.length === 0 && (
          <div className="empty-state">
            <strong>No pins match.</strong>
            <span>Try clearing filters, adding a friend, or dropping the first pin here.</span>
          </div>
        )}
        {(showList ? places : places.slice(0, 30)).map((place) => {
          const entries = entriesByPlace.get(place.id) ?? [];
          const ratings = entries
            .map((entry) => entry.rating)
            .filter((rating): rating is number => rating != null);
          const avg = ratings.length
            ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10
            : null;
          const adder = userById.get(place.addedBy);
          if (showList) {
            const takes = entries.filter((entry) => entry.mustOrder || entry.rating != null);
            return (
              <button
                key={place.id}
                type="button"
                className={`rec-row${place.id === selectedPlaceId ? ' selected' : ''}`}
                onClick={() => onSelect(place)}
              >
                <span className="rec-main">
                  <strong>{place.name}</strong>
                  <span className="rec-area">{place.area ? `${place.area} · ` : ''}{place.city} · {priceLabel(place.priceLevel)}</span>
                  {takes.length > 0 ? takes.map((entry) => (
                    <span className="rec-take" key={entry.id}>
                      {entry.mustOrder ? <>🍽️ {entry.mustOrder}</> : 'No must-order yet'}
                      <small>@{userById.get(entry.userId)?.username ?? 'unknown'}{entry.rating != null ? ` · ${entry.rating}/10` : ''}</small>
                    </span>
                  )) : (
                    <span className="rec-take">No must-order yet<small>@{adder?.username ?? 'unknown'}</small></span>
                  )}
                </span>
                <span className="rec-rating">{avg != null ? <>{avg}<small>/10</small></> : '—'}</span>
              </button>
            );
          }
          return (
            <button
              key={place.id}
              type="button"
              className={`place-card${place.id === selectedPlaceId ? ' selected' : ''}`}
              onClick={() => onSelect(place)}
            >
              <span className="place-card-top">
                <strong>{place.name}</strong>
                <span>{avg != null ? `${avg}/10` : priceLabel(place.priceLevel)}</span>
              </span>
              <span className="muted">{place.area ? `${place.area} · ` : ''}{place.city}</span>
              {entries.find((entry) => entry.mustOrder) && (
                <span className="must-order">
                  🍽️ Must order: {entries.find((entry) => entry.mustOrder)?.mustOrder}
                </span>
              )}
              <span className="muted">
                {entries.some((entry) => entry.status === 'visited') ? 'Visited · ' : 'Want to visit · '}
                {entries.length} {entries.length === 1 ? 'take' : 'takes'} · added by{' '}
                {place.addedBy === currentUserId ? 'you' : adder?.name ?? 'a friend'}
              </span>
              <span className="chips">
                {[...place.cuisine, ...place.tags].slice(0, 4).map((chip) => <em key={chip}>{chip}</em>)}
              </span>
            </button>
          );
        })}
      </div>
      {!showList && <div className="legend" aria-label="Pin legend">
        <span><i className="dot want" /> Your want-to-visit</span>
        <span><i className="dot visited" /> Your visited</span>
        <span><i className="dot friend" /> Friend’s rec</span>
      </div>}
    </div>
  );
}

export function PlaceDetail(props: {
  place: Place;
  entries: PlaceEntry[];
  userById: Map<string, AppUser>;
  currentUserId: string;
  onClose: () => void;
  onEdit: (entryOnly: boolean) => void;
  onDeleteEntry: () => void;
  onDeletePlace: () => void;
}) {
  const { place, entries, userById, currentUserId, onClose, onEdit, onDeleteEntry, onDeletePlace } = props;
  const mine = entries.find((entry) => entry.userId === currentUserId);
  const isOwner = place.addedBy === currentUserId;
  const adder = userById.get(place.addedBy);
  const query = encodeURIComponent(`${place.name}, ${place.area}, ${place.city}`);
  return (
    <article className="detail-card" aria-label={`${place.name} details`}>
      <button type="button" className="icon-button close" aria-label="Close details" onClick={onClose}>×</button>
      <p className="eyebrow">{place.city} · {priceLabel(place.priceLevel)}</p>
      <h2>{place.name}</h2>
      <p className="muted">
        {[place.area, place.city, place.state, place.country].filter(Boolean).join(', ')}
      </p>
      <p className="muted">
        Added by {isOwner ? 'you' : `${adder?.name ?? 'a friend'}${adder ? ` (@${adder.username})` : ''}`}
      </p>
      <div className="chips">
        {[...place.cuisine, ...place.tags].map((chip) => <em key={chip}>{chip}</em>)}
      </div>
      <div className="entry-list">
        {entries.length === 0 && <p className="muted">No visible takes yet. Add yours.</p>}
        {entries.map((entry) => {
          const user = userById.get(entry.userId);
          return (
            <div key={entry.id} className="entry-card">
              <Avatar user={user} />
              <div>
                <strong>
                  {entry.userId === currentUserId ? 'You' : user?.name ?? 'Friend'}
                  <span className={`status-pill${entry.status === 'visited' ? ' visited' : ''}`}>
                    {entry.status === 'visited' ? 'Visited' : 'Want to visit'}
                  </span>
                  {entry.visibility === 'private' && <span className="status-pill">Private</span>}
                </strong>
                <p><strong>{ratingLabel(entry.rating)}</strong>{entry.mustOrder ? <> · 🍽️ <strong>Must order:</strong> {entry.mustOrder}</> : ''}</p>
                {entry.notes && <p>{entry.notes}</p>}
              </div>
            </div>
          );
        })}
      </div>
      <div className="detail-actions">
        <a
          href={`https://www.openstreetmap.org/directions?to=${place.lat}%2C${place.lng}`}
          target="_blank"
          rel="noreferrer"
        >
          Directions (OSM)
        </a>
        <a href={`https://www.google.com/maps/search/?api=1&query=${query}`} target="_blank" rel="noreferrer">
          Open in Google Maps
        </a>
        {place.sourceUrl && (
          <a href={place.sourceUrl} target="_blank" rel="noreferrer">Source link</a>
        )}
        <button type="button" className="primary" onClick={() => onEdit(!isOwner)}>
          {mine ? 'Edit my take' : 'Add my take'}
        </button>
        {mine && <button type="button" className="danger" onClick={onDeleteEntry}>Remove my take</button>}
        {isOwner && <button type="button" className="danger" onClick={onDeletePlace}>Delete place</button>}
      </div>
      {!isOwner && (
        <p className="hint">Place details are edited by whoever added it; your take is always yours.</p>
      )}
    </article>
  );
}

interface PanelSharedProps {
  mode: 'demo' | 'live';
  state: CollectionState;
  busy: boolean;
  setBusy: (value: boolean) => void;
  setState: React.Dispatch<React.SetStateAction<CollectionState>>;
  refreshLive: (userId: string) => Promise<void>;
  onNotice: (value: string) => void;
  onError: (value: string) => void;
}

export function FriendsPanel(props: PanelSharedProps) {
  const { mode, state, busy, setBusy, setState, refreshLive, onNotice, onError } = props;
  const [usernameQuery, setUsernameQuery] = useState('');
  const [results, setResults] = useState<ProfileSearchResult[]>([]);
  const [inviteLink, setInviteLink] = useState(
    mode === 'demo'
      ? `${window.location.origin}${window.location.pathname}?friendInvite=${state.friendInviteCode}`
      : '',
  );
  const userById = new Map(state.users.map((user) => [user.id, user]));
  const me = state.currentUserId;
  const friends = state.friendships.filter((f) => f.status === 'accepted');
  const incoming = state.friendships.filter((f) => f.status === 'pending' && f.addresseeId === me);
  const outgoing = state.friendships.filter((f) => f.status === 'pending' && f.requesterId === me);
  const blocked = state.friendships.filter((f) => f.status === 'blocked' && f.blockedBy === me);
  const otherId = (f: (typeof state.friendships)[number]) =>
    f.requesterId === me ? f.addresseeId : f.requesterId;

  async function run(action: () => Promise<string>, demo: () => void) {
    setBusy(true);
    try {
      if (mode === 'live') {
        const result = await action();
        await refreshLive(me);
        onNotice(
          result === 'accepted'
            ? 'Friend added — their recs are now on your map.'
            : result === 'requested'
              ? 'Friend request sent.'
              : result === 'already_friends'
                ? 'Already friends.'
                : result === 'already_requested'
                  ? 'Request already pending.'
                  : 'Done.',
        );
      } else {
        demo();
      }
    } catch (err) {
      onError(formatError(err, 'Something went wrong.'));
    } finally {
      setBusy(false);
    }
  }

  function demoUpdate(friendshipId: string, change: 'accept' | 'remove' | 'block', targetId?: string) {
    setState((prev) => {
      if (change === 'accept') {
        return {
          ...prev,
          friendships: prev.friendships.map((f) =>
            f.id === friendshipId ? { ...f, status: 'accepted' as const, updatedAt: new Date().toISOString() } : f,
          ),
        };
      }
      if (change === 'remove') {
        return { ...prev, friendships: prev.friendships.filter((f) => f.id !== friendshipId) };
      }
      const existing = prev.friendships.find((f) => f.id === friendshipId);
      if (existing) {
        return {
          ...prev,
          friendships: prev.friendships.map((f) =>
            f.id === friendshipId
              ? { ...f, status: 'blocked' as const, blockedBy: me, updatedAt: new Date().toISOString() }
              : f,
          ),
        };
      }
      return {
        ...prev,
        friendships: [
          ...prev.friendships,
          {
            id: `f-${Date.now()}`,
            requesterId: me,
            addresseeId: targetId!,
            status: 'blocked' as const,
            blockedBy: me,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        ],
      };
    });
    onNotice(
      change === 'accept'
        ? 'Friend added — their recs are now on your map.'
        : change === 'block'
          ? 'Blocked. Their recs are hidden from your map.'
          : 'Removed. Their recs are hidden from your map.',
    );
  }

  async function searchUsers(event: React.FormEvent) {
    event.preventDefault();
    const q = usernameQuery.trim().toLowerCase().replace(/^@/, '');
    if (q.length < 3) {
      onError('Type at least 3 characters of a username.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'live') {
        setResults(await searchLiveProfiles(q));
      } else {
        setResults(
          state.users
            .filter((user) => user.id !== me && user.username.toLowerCase().startsWith(q))
            .map((user) => ({
              id: user.id,
              username: user.username,
              name: user.name,
              initials: user.initials,
              color: user.color,
              relationship: relationshipWith(state, user.id).kind as ProfileSearchResult['relationship'],
            })),
        );
      }
    } catch (err) {
      onError(formatError(err, 'Search failed.'));
    } finally {
      setBusy(false);
    }
  }

  async function copyInvite() {
    setBusy(true);
    try {
      let link = inviteLink;
      if (mode === 'live') {
        const code = await createLiveFriendInvite();
        link = `${window.location.origin}${window.location.pathname}?friendInvite=${code}`;
        setInviteLink(link);
      }
      await navigator.clipboard.writeText(link);
      onNotice(
        mode === 'live'
          ? 'Invite link copied. Your friend signs in, then accepts your request in Friends.'
          : 'Demo invite link copied. Connect Supabase to make invites real.',
      );
    } catch (err) {
      onError(formatError(err, 'Could not create or copy the invite link.'));
    } finally {
      setBusy(false);
    }
  }

  const personRow = (
    user: AppUser | undefined,
    actions: React.ReactNode,
    subtitle?: string,
  ) => (
    <div key={user?.id ?? Math.random()} className="person-row">
      <Avatar user={user} />
      <div className="person-main">
        <strong>{user?.name ?? 'Food explorer'}</strong>
        <span className="muted">@{user?.username ?? 'unknown'}{subtitle ? ` · ${subtitle}` : ''}</span>
      </div>
      <div className="person-actions">{actions}</div>
    </div>
  );

  return (
    <div className="stack">
      <p className="hint">
        Your map shows your recs plus accepted friends’ recs only. No followers, no public feed.
      </p>

      <form onSubmit={searchUsers} className="stack">
        <label>
          Add by username
          <input
            value={usernameQuery}
            onChange={(event) => setUsernameQuery(event.target.value)}
            placeholder="@username"
            autoComplete="off"
          />
        </label>
        <button type="submit" className="primary" disabled={busy}>Search</button>
      </form>
      {results.map((result) =>
        personRow(
          { id: result.id, username: result.username, name: result.name, initials: result.initials, color: result.color },
          result.relationship === 'none' ? (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void run(
                  () => sendLiveFriendRequest(result.username),
                  () => {
                    setState((prev) => ({
                      ...prev,
                      friendships: [
                        ...prev.friendships,
                        {
                          id: `f-${Date.now()}`,
                          requesterId: me,
                          addresseeId: result.id,
                          status: 'pending' as const,
                          createdAt: new Date().toISOString(),
                          updatedAt: new Date().toISOString(),
                        },
                      ],
                    }));
                    onNotice('Friend request sent (demo).');
                  },
                )
              }
            >
              Add friend
            </button>
          ) : (
            <span className="muted">{result.relationship}</span>
          ),
        ),
      )}

      <div className="stack">
        <label>
          Your invite link
          <input
            readOnly
            value={inviteLink || 'Create a fresh invite link below'}
            onFocus={(event) => event.target.select()}
          />
        </label>
        <button type="button" disabled={busy} onClick={() => void copyInvite()}>
          {mode === 'live' ? 'Create + copy invite link' : 'Copy demo invite link'}
        </button>
      </div>

      <h3>Requests for you ({incoming.length})</h3>
      {incoming.length === 0 && <p className="muted">No incoming requests.</p>}
      {incoming.map((f) =>
        personRow(
          userById.get(otherId(f)),
          <>
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={() => void run(() => respondLiveFriendRequest(f.id, true), () => demoUpdate(f.id, 'accept'))}
            >
              Accept
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => respondLiveFriendRequest(f.id, false), () => demoUpdate(f.id, 'remove'))}
            >
              Decline
            </button>
          </>,
        ),
      )}

      <h3>Friends ({friends.length})</h3>
      {friends.length === 0 && <p className="muted">No friends yet. Search a username or share your invite link.</p>}
      {friends.map((f) =>
        personRow(
          userById.get(otherId(f)),
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => removeLiveFriendship(f.id), () => demoUpdate(f.id, 'remove'))}
            >
              Remove
            </button>
            <button
              type="button"
              className="danger"
              disabled={busy}
              onClick={() =>
                void run(() => blockLiveUser(otherId(f)), () => demoUpdate(f.id, 'block', otherId(f)))
              }
            >
              Block
            </button>
          </>,
        ),
      )}

      <h3>Sent requests ({outgoing.length})</h3>
      {outgoing.length === 0 && <p className="muted">No outgoing requests.</p>}
      {outgoing.map((f) =>
        personRow(
          userById.get(otherId(f)),
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(() => removeLiveFriendship(f.id), () => demoUpdate(f.id, 'remove'))}
          >
            Cancel
          </button>,
          'pending',
        ),
      )}

      {blocked.length > 0 && (
        <>
          <h3>Blocked ({blocked.length})</h3>
          {blocked.map((f) =>
            personRow(
              userById.get(otherId(f)),
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(
                    () => unblockLiveUser(otherId(f)),
                    () => {
                      setState((prev) => ({
                        ...prev,
                        friendships: prev.friendships.filter((item) => item.id !== f.id),
                      }));
                      onNotice('Unblocked.');
                    },
                  )
                }
              >
                Unblock
              </button>,
            ),
          )}
        </>
      )}
    </div>
  );
}

export function ProfilePanel(
  props: PanelSharedProps & {
    currentUser: AppUser;
    friendCount: number;
    onInstall: () => void;
    onSignIn: () => void;
  },
) {
  const {
    mode, state, currentUser, friendCount, busy, setBusy, setState,
    refreshLive, onNotice, onError, onInstall, onSignIn,
  } = props;
  const [username, setUsername] = useState(currentUser.username);
  const [displayName, setDisplayName] = useState(currentUser.name.replace(/ \(you\)$/, ''));
  const [homeCity, setHomeCity] = useState(currentUser.homeCity ?? '');
  const importRef = useRef<HTMLInputElement | null>(null);
  const myEntries = state.entries.filter((entry) => entry.userId === state.currentUserId);

  async function saveProfile(event: React.FormEvent) {
    event.preventDefault();
    const cleanUsername = username.trim().toLowerCase().replace(/^@/, '');
    if (!/^[a-z0-9][a-z0-9._]{2,29}$/.test(cleanUsername)) {
      onError('Username must be 3–30 characters: lowercase letters, numbers, dot or underscore.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'live') {
        await updateLiveProfile({ username: cleanUsername, displayName, homeCity });
        await refreshLive(state.currentUserId);
      } else {
        if (state.users.some((u) => u.id !== state.currentUserId && u.username === cleanUsername)) {
          throw new Error('That username is already taken in demo data.');
        }
        setState((prev) => ({
          ...prev,
          users: prev.users.map((user) =>
            user.id === prev.currentUserId
              ? { ...user, username: cleanUsername, name: displayName.trim() || user.name, homeCity, onboarded: true }
              : user,
          ),
        }));
      }
      onNotice('Profile saved.');
    } catch (err) {
      onError(formatError(err, 'Could not save profile.'));
    } finally {
      setBusy(false);
    }
  }

  function exportJson() {
    const payload = {
      app: 'food-map',
      formatVersion: 2,
      exportedAt: new Date().toISOString(),
      mode,
      state,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `food-map-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    onNotice('Backup exported. Keep it somewhere safe — free Supabase has no automatic backups.');
  }

  async function importJson(file: File) {
    try {
      const parsed = JSON.parse(await file.text()) as { state?: unknown };
      const migrated = migrateState(parsed.state ?? parsed);
      if (!migrated) throw new Error('That file is not a Food Map backup.');
      if (mode === 'live') {
        throw new Error('Import is demo-only for now. Live import needs a server-side merge to respect friend privacy.');
      }
      setState(migrated);
      onNotice('Backup imported into demo mode.');
    } catch (err) {
      onError(formatError(err, 'Import failed.'));
    }
  }

  return (
    <div className="stack">
      <div className="person-row">
        <Avatar user={currentUser} />
        <div className="person-main">
          <strong>{currentUser.name}</strong>
          <span className="muted">@{currentUser.username} · {mode} mode</span>
        </div>
      </div>
      <div className="stats-row">
        <div><strong>{myEntries.length}</strong><span>my recs</span></div>
        <div><strong>{myEntries.filter((e) => e.status === 'visited').length}</strong><span>visited</span></div>
        <div><strong>{myEntries.filter((e) => e.status === 'want_to_visit').length}</strong><span>want</span></div>
        <div><strong>{friendCount}</strong><span>friends</span></div>
      </div>
      <form onSubmit={saveProfile} className="stack">
        <label>
          Username
          <input value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" />
        </label>
        <label>
          Display name
          <input value={displayName} onChange={(event) => setDisplayName(event.target.value)} autoComplete="name" />
        </label>
        <label>
          Home city
          <input value={homeCity} onChange={(event) => setHomeCity(event.target.value)} placeholder="Delhi" />
        </label>
        <button type="submit" className="primary" disabled={busy}>Save profile</button>
      </form>
      <div className="detail-actions">
        <button type="button" onClick={exportJson}>Export backup</button>
        <button type="button" onClick={() => importRef.current?.click()}>Import backup</button>
        <input
          ref={importRef}
          type="file"
          accept="application/json"
          className="sr-only"
          aria-label="Import backup file"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void importJson(file);
            event.target.value = '';
          }}
        />
        <button type="button" onClick={onInstall}>Install / add to home screen</button>
        {mode === 'demo' && <button type="button" onClick={onSignIn}>Sign in</button>}
        {mode === 'demo' && (
          <button
            type="button"
            className="danger"
            onClick={() => {
              if (window.confirm('Reset demo data to the sample friends and pins?')) {
                setState(structuredClone(sampleState));
                onNotice('Demo data reset.');
              }
            }}
          >
            Reset demo
          </button>
        )}
        {mode === 'live' && (
          <button
            type="button"
            className="danger"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await signOut();
                onNotice('Signed out.');
              } catch (err) {
                onError(formatError(err, 'Sign out failed.'));
              } finally {
                setBusy(false);
              }
            }}
          >
            Sign out
          </button>
        )}
      </div>
      <p className="hint">
        Privacy: friends see your friends-visible recs only. Private recs stay yours. Removing or
        blocking a friend hides their recs from your map immediately.
      </p>
    </div>
  );
}
