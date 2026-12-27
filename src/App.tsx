import { formatError } from './errors';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { sampleState } from './sampleData';
import { migrateState } from './stateMigration';
import { acceptedFriendIds, relationshipWith, visibleEntries, visiblePlaces } from './visibility';
import {
  DELHI_NCR_BOUNDS,
  isInDelhiNcr,
  isValidRating,
  photonReverse,
  photonSearch,
} from './geo';
import { isSupabaseConfigured, supabase } from './supabaseClient';
import {
  blockLiveUser,
  createLiveFriendInvite,
  deleteLiveEntry,
  deleteLivePlace,
  loadLiveState,
  redeemLiveFriendInvite,
  removeLiveFriendship,
  requestPasswordReset,
  respondLiveFriendRequest,
  saveLivePlace,
  searchLiveProfiles,
  sendLiveFriendRequest,
  sendMagicLink,
  signInWithGoogle,
  signInWithPassword,
  signOut,
  signUpWithPassword,
  unblockLiveUser,
  updateLiveProfile,
  updatePassword,
} from './supabaseService';
import { FriendsPanel, PlaceDetail, PlacesPanel, ProfilePanel } from './panels';
import { AuthScreen, InstallHelp, OnboardingModal, PasswordRecoveryModal, PlaceForm } from './forms';
import type {
  AppUser,
  CollectionState,
  Friendship,
  Place,
  PlaceEntry,
  PlaceFormValues,
  PlaceStatus,
  ProfileSearchResult,
} from './types';

const STORAGE_KEY = 'food-map-demo-v2';
const OLD_STORAGE_KEY = 'delhi-ncr-food-map-demo-v1';
const CITY_SHORTCUTS = [
  { name: 'All NCR', center: [28.58, 77.22] as [number, number], zoom: 11 },
  { name: 'Delhi', center: [28.63, 77.22] as [number, number], zoom: 12 },
  { name: 'Noida', center: [28.58, 77.33] as [number, number], zoom: 12 },
  { name: 'Gurgaon', center: [28.47, 77.07] as [number, number], zoom: 12 },
];

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

type Tab = 'map' | 'list' | 'friends' | 'profile';
type SortMode = 'recent' | 'rating' | 'distance';

function loadDemoState(): CollectionState {
  try {
    for (const key of [STORAGE_KEY, OLD_STORAGE_KEY]) {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const migrated = migrateState(JSON.parse(raw));
      if (migrated) return migrated;
    }
  } catch {
    // fall through to sample data
  }
  return structuredClone(sampleState);
}

function splitList(value: string): string[] {
  return value.split(',').map((item) => item.trim()).filter(Boolean);
}

function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

function pinIcon(
  kind: 'want' | 'visited' | 'friend' | 'draft',
  selected = false,
  rating?: number | null,
): L.DivIcon {
  const label = kind === 'draft' ? '📍' : rating != null ? String(rating) : '🍴';
  return L.divIcon({
    className: 'food-pin-wrap',
    html: `<div class="food-pin ${kind}${selected ? ' selected' : ''}"><span>${label}</span></div>`,
    iconSize: [42, 42],
    iconAnchor: [21, 38],
  });
}

export default function App() {
  const [state, setState] = useState<CollectionState>(() => loadDemoState());
  const [mode, setMode] = useState<'demo' | 'live'>('demo');
  const [authReady, setAuthReady] = useState(!isSupabaseConfigured);
  const [sessionUserId, setSessionUserId] = useState<string | null>(null);
  const [demoOverride, setDemoOverride] = useState(false);
  const [passwordRecovery, setPasswordRecovery] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>('map');
  const [panelOpen, setPanelOpen] = useState(false);

  const [search, setSearch] = useState('');
  const [cityFilter, setCityFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState<'all' | PlaceStatus>('all');
  const [vegFilter, setVegFilter] = useState<'all' | 'veg' | 'nonveg'>('all');
  const [personFilter, setPersonFilter] = useState('all');
  const [priceFilter, setPriceFilter] = useState('all');
  const [sortMode, setSortMode] = useState<SortMode>('recent');
  const [myLocation, setMyLocation] = useState<{ lat: number; lng: number } | null>(null);

  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ lat: number; lng: number } | null>(null);
  const [formInitial, setFormInitial] = useState<Partial<PlaceFormValues> | null>(null);
  const [editing, setEditing] = useState<{ place: Place; entryOnly: boolean } | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installHelpOpen, setInstallHelpOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);

  const mapRef = useRef<L.Map | null>(null);
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const markersRef = useRef<L.LayerGroup | null>(null);
  const draftMarkerRef = useRef<L.Marker | null>(null);
  const locationMarkerRef = useRef<L.CircleMarker | null>(null);
  const mapClickRef = useRef<(lat: number, lng: number) => void>(() => undefined);
  const inviteHandledRef = useRef(false);

  const currentUser = state.users.find((user) => user.id === state.currentUserId) ?? state.users[0];
  const userById = useMemo(() => new Map(state.users.map((user) => [user.id, user])), [state.users]);
  const friendIds = useMemo(() => acceptedFriendIds(state), [state]);
  const myVisibleEntries = useMemo(() => visibleEntries(state), [state]);
  const myVisiblePlaces = useMemo(() => visiblePlaces(state), [state]);
  const entriesByPlace = useMemo(() => {
    const map = new Map<string, PlaceEntry[]>();
    for (const entry of myVisibleEntries) {
      const list = map.get(entry.placeId) ?? [];
      list.push(entry);
      map.set(entry.placeId, list);
    }
    return map;
  }, [myVisibleEntries]);

  const personOptions = useMemo(
    () => state.users.filter((user) => user.id === state.currentUserId || friendIds.has(user.id)),
    [state.users, state.currentUserId, friendIds],
  );

  const filteredPlaces = useMemo(() => {
    const query = search.trim().toLowerCase();
    const list = myVisiblePlaces.filter((place) => {
      const entries = entriesByPlace.get(place.id) ?? [];
      if (cityFilter !== 'All' && place.city !== cityFilter) return false;
      if (statusFilter !== 'all' && !entries.some((entry) => entry.status === statusFilter)) return false;
      if (vegFilter !== 'all') {
        const foodTags = [...place.cuisine, ...place.tags].join(' ').toLowerCase();
        const isNonVeg = /non[-\s]?veg/.test(foodTags);
        const isPureVeg = /pure[-\s]?veg|vegetarian|(^|[ ,])veg([ ,]|$)/.test(foodTags);
        if (vegFilter === 'veg' && !isPureVeg) return false;
        if (vegFilter === 'nonveg' && !isNonVeg) return false;
      }
      if (personFilter !== 'all' && !entries.some((entry) => entry.userId === personFilter)) return false;
      if (priceFilter !== 'all' && place.priceLevel !== Number(priceFilter)) return false;
      if (!query) return true;
      const haystack = [
        place.name, place.city, place.state, place.area,
        ...place.cuisine, ...place.tags,
        ...entries.flatMap((entry) => [
          entry.mustOrder, entry.notes,
          userById.get(entry.userId)?.name ?? '',
          userById.get(entry.userId)?.username ?? '',
        ]),
      ].join(' ').toLowerCase();
      return haystack.includes(query);
    });
    const avgRating = (place: Place) => {
      const ratings = (entriesByPlace.get(place.id) ?? [])
        .map((entry) => entry.rating)
        .filter((rating): rating is number => rating != null);
      return ratings.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length : -1;
    };
    return [...list].sort((a, b) => {
      if (sortMode === 'rating') return avgRating(b) - avgRating(a);
      if (sortMode === 'distance' && myLocation) return distanceKm(myLocation, a) - distanceKm(myLocation, b);
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [myVisiblePlaces, entriesByPlace, cityFilter, statusFilter, vegFilter, personFilter, priceFilter, search, userById, sortMode, myLocation]);

  const selectedPlace = myVisiblePlaces.find((place) => place.id === selectedPlaceId) ?? null;
  const incomingRequests = state.friendships.filter(
    (f) => f.status === 'pending' && f.addresseeId === state.currentUserId,
  );

  const refreshLive = useCallback(async (userId: string) => {
    setBusy(true);
    try {
      const live = await loadLiveState(userId);
      setState(live);
      setMode('live');
      setDemoOverride(false);
      setError('');
      const invite = new URLSearchParams(window.location.search).get('friendInvite');
      if (invite && !inviteHandledRef.current) {
        inviteHandledRef.current = true;
        try {
          const result = await redeemLiveFriendInvite(invite);
          setNotice(
            result === 'already_friends'
              ? 'You are already friends with your inviter.'
              : result === 'accepted'
                ? 'Friend request accepted — their picks are now on your map.'
                : 'Invite received. Accept the friend request in the Friends tab to see their picks.',
          );
          setTab('friends');
          setState(await loadLiveState(userId));
        } catch (err) {
          setError(formatError(err, 'Could not redeem that invite.'));
        }
        window.history.replaceState({}, '', window.location.pathname);
      }
    } catch (err) {
      setError(formatError(err, 'Could not load your food map.'));
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (mode === 'demo') localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [state, mode]);

  useEffect(() => {
    const handler = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  useEffect(() => {
    if (!supabase) return;
    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      const user = data.session?.user;
      setAuthReady(true);
      if (user) {
        setSessionUserId(user.id);
        void refreshLive(user.id);
      }
    });
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      if (event === 'PASSWORD_RECOVERY') setPasswordRecovery(true);
      const user = session?.user;
      setAuthReady(true);
      if (user) {
        setSessionUserId(user.id);
        setAuthOpen(false);
        void refreshLive(user.id);
      } else {
        setSessionUserId(null);
        setMode('demo');
        setState(loadDemoState());
      }
    });
    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [refreshLive]);

  // Map setup
  useEffect(() => {
    if (!mapElRef.current || mapRef.current) return;
    const ncrBounds = L.latLngBounds(
      [DELHI_NCR_BOUNDS.south, DELHI_NCR_BOUNDS.west],
      [DELHI_NCR_BOUNDS.north, DELHI_NCR_BOUNDS.east],
    );
    const map = L.map(mapElRef.current, {
      zoomControl: true,
      minZoom: 10,
      maxBounds: ncrBounds,
      maxBoundsViscosity: 1,
    }).setView([28.58, 77.22], 11);
    // CARTO Voyager: cleaner, more colourful basemap than default OSM raster,
    // still free with attribution and no API key.
    L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
      minZoom: 10,
      maxZoom: 20,
      bounds: ncrBounds,
      subdomains: 'abcd',
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
    }).addTo(map);
    markersRef.current = L.layerGroup().addTo(map);
    map.on('click', (event: L.LeafletMouseEvent) => {
      mapClickRef.current(event.latlng.lat, event.latlng.lng);
    });
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // If location permission was already granted, pick it up silently so list
  // distances and Nearest sort work without tapping Near me first.
  useEffect(() => {
    let cancelled = false;
    navigator.permissions
      ?.query({ name: 'geolocation' })
      .then((status) => {
        if (!cancelled && status.state === 'granted') nearMe({ fly: false, quiet: true });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  mapClickRef.current = (lat, lng) => {
    setDraft({ lat, lng });
    setSelectedPlaceId(null);
  };

  // Markers for filtered visible places
  useEffect(() => {
    const layer = markersRef.current;
    if (!layer) return;
    layer.clearLayers();
    for (const place of filteredPlaces) {
      const entries = entriesByPlace.get(place.id) ?? [];
      const mine = entries.find((entry) => entry.userId === state.currentUserId);
      const kind = mine ? (mine.status === 'visited' ? 'visited' : 'want') : 'friend';
      const ratings = entries.map((entry) => entry.rating).filter((r): r is number => r != null);
      const avg = ratings.length
        ? Math.round((ratings.reduce((x, y) => x + y, 0) / ratings.length) * 10) / 10
        : null;
      const marker = L.marker([place.lat, place.lng], {
        icon: pinIcon(kind, place.id === selectedPlaceId, avg),
        title: place.name,
      });
      marker.bindTooltip(`${place.name} · ${place.area}, ${place.city}`, { direction: 'top', offset: [0, -34] });
      marker.on('click', () => {
        setSelectedPlaceId(place.id);
        setDraft(null);
      });
      marker.addTo(layer);
    }
  }, [filteredPlaces, entriesByPlace, state.currentUserId, selectedPlaceId]);

  // Draft pin
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!draft) {
      draftMarkerRef.current?.remove();
      draftMarkerRef.current = null;
      return;
    }
    if (!draftMarkerRef.current) {
      const marker = L.marker([draft.lat, draft.lng], { icon: pinIcon('draft'), draggable: true });
      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        setDraft({ lat: pos.lat, lng: pos.lng });
      });
      marker.addTo(map);
      draftMarkerRef.current = marker;
    } else {
      draftMarkerRef.current.setLatLng([draft.lat, draft.lng]);
    }
  }, [draft]);

  function jumpToCity(shortcut: (typeof CITY_SHORTCUTS)[number]) {
    mapRef.current?.flyTo(shortcut.center, shortcut.zoom, { duration: 0.8 });
    setCityFilter(shortcut.name === 'All NCR' ? 'All' : shortcut.name);
    setTab('map');
  }

  function nearMe(options: { fly?: boolean; quiet?: boolean } = {}) {
    if (!navigator.geolocation) {
      if (!options.quiet) setError('Geolocation is not available in this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const loc = { lat: position.coords.latitude, lng: position.coords.longitude };
        if (!isInDelhiNcr(loc.lat, loc.lng)) {
          if (!options.quiet) {
            setError('You are outside Delhi NCR. This map only covers Delhi, Noida, Gurgaon and nearby NCR areas.');
          }
          return;
        }
        setMyLocation(loc);
        if (options.fly !== false) mapRef.current?.flyTo([loc.lat, loc.lng], 14, { duration: 0.8 });
        if (mapRef.current) {
          locationMarkerRef.current?.remove();
          locationMarkerRef.current = L.circleMarker([loc.lat, loc.lng], {
            radius: 9, color: '#0369a1', weight: 3, fillColor: '#38bdf8', fillOpacity: 0.9,
          }).addTo(mapRef.current);
        }
        if (!options.quiet) setNotice('Showing places near you. Tap the map to drop a pin here.');
      },
      () => { if (!options.quiet) setError('Could not get your location. Check browser location permission.'); },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  function focusPlace(place: Place) {
    setSelectedPlaceId(place.id);
    setDraft(null);
    setTab('map');
    setPanelOpen(false);
    mapRef.current?.flyTo([place.lat, place.lng], Math.max(mapRef.current.getZoom(), 14), { duration: 0.7 });
  }

  async function openAddForm(initial: Partial<PlaceFormValues>) {
    setEditing(null);
    setFormInitial(initial);
    setAddOpen(true);
    if (initial.lat != null && initial.lng != null && !initial.city) {
      try {
        const reverse = await photonReverse(initial.lat, initial.lng);
        if (reverse) {
          setFormInitial((prev) => ({
            ...prev,
            area: prev?.area || reverse.area,
            city: prev?.city || reverse.city,
            state: prev?.state || reverse.state,
            country: prev?.country || reverse.country || 'India',
          }));
        }
      } catch {
        // Prefill is best-effort; fields stay editable.
      }
    }
  }

  async function savePlace(values: PlaceFormValues) {
    if (!values.name.trim()) throw new Error('Give the place a name.');
    if (values.rating != null && !isValidRating(values.rating)) {
      throw new Error('Rating must be a whole number from 1 to 10.');
    }
    setBusy(true);
    try {
      if (mode === 'live') {
        await saveLivePlace({
          placeId: editing?.place.id,
          isPlaceOwner: editing ? editing.place.addedBy === state.currentUserId : true,
          userId: state.currentUserId,
          values,
        });
        await refreshLive(state.currentUserId);
      } else {
        const now = new Date().toISOString();
        setState((prev) => {
          let places = prev.places;
          let placeId = editing?.place.id;
          if (!editing || editing.place.addedBy === prev.currentUserId) {
            const place: Place = {
              id: placeId ?? `p-${Date.now()}`,
              name: values.name.trim(),
              city: values.city.trim() || 'Delhi',
              state: values.state.trim(),
              country: values.country.trim() || 'India',
              area: values.area.trim(),
              cuisine: splitList(values.cuisine),
              tags: splitList(values.tags),
              priceLevel: values.priceLevel,
              lat: values.lat,
              lng: values.lng,
              sourceUrl: values.sourceUrl.trim(),
              addedBy: editing?.place.addedBy ?? prev.currentUserId,
              createdAt: editing?.place.createdAt ?? now,
            };
            placeId = place.id;
            places = editing
              ? prev.places.map((item) => (item.id === place.id ? place : item))
              : [place, ...prev.places];
          }
          const entry: PlaceEntry = {
            id: prev.entries.find((e) => e.placeId === placeId && e.userId === prev.currentUserId)?.id ?? `e-${Date.now()}`,
            placeId: placeId!,
            userId: prev.currentUserId,
            status: values.status,
            rating: values.status === 'visited' ? values.rating : null,
            mustOrder: values.mustOrder.trim(),
            notes: values.notes.trim(),
            visibility: values.visibility,
            updatedAt: now,
          };
          const entries = [
            entry,
            ...prev.entries.filter((e) => !(e.placeId === placeId && e.userId === prev.currentUserId)),
          ];
          return { ...prev, places, entries };
        });
        if (editing) setSelectedPlaceId(editing.place.id);
      }
      setAddOpen(false);
      setEditing(null);
      setDraft(null);
      setNotice(mode === 'live' ? 'Saved to your map.' : 'Saved in demo mode on this device.');
    } finally {
      setBusy(false);
    }
  }

  async function deleteMyEntry(place: Place) {
    if (!window.confirm(`Remove your recommendation for ${place.name}?`)) return;
    setBusy(true);
    try {
      if (mode === 'live') {
        await deleteLiveEntry(place.id, state.currentUserId);
        await refreshLive(state.currentUserId);
      } else {
        setState((prev) => ({
          ...prev,
          entries: prev.entries.filter(
            (e) => !(e.placeId === place.id && e.userId === prev.currentUserId),
          ),
        }));
      }
      setSelectedPlaceId(null);
      setNotice('Your recommendation was removed.');
    } catch (err) {
      setError(formatError(err, 'Could not delete.'));
    } finally {
      setBusy(false);
    }
  }

  async function deletePlace(place: Place) {
    if (!window.confirm(`Delete ${place.name} and everyone's picks on it? This cannot be undone.`)) return;
    setBusy(true);
    try {
      if (mode === 'live') {
        await deleteLivePlace(place.id);
        await refreshLive(state.currentUserId);
      } else {
        setState((prev) => ({
          ...prev,
          places: prev.places.filter((p) => p.id !== place.id),
          entries: prev.entries.filter((e) => e.placeId !== place.id),
        }));
      }
      setSelectedPlaceId(null);
      setNotice('Place deleted.');
    } catch (err) {
      setError(formatError(err, 'Could not delete.'));
    } finally {
      setBusy(false);
    }
  }

  const showAuthGate = isSupabaseConfigured && authReady && !sessionUserId && !demoOverride;

  return (
    <div className="app-shell">
      <div ref={mapElRef} className="map" aria-label="Interactive food map" />

      <header className="topbar">
        <div className="brand-card">
          <div className="brand-icon" aria-hidden="true">🍴</div>
          <div>
            <h1>Food Map</h1>
            <p>Your picks + your friends’ picks · starting in Delhi NCR</p>
          </div>
          <span className={`mode-badge${mode === 'live' ? ' live' : ''}`}>{mode}</span>
        </div>
        <div className="top-actions">
          <button type="button" onClick={() => nearMe()}>◎ Near me</button>
          <button
            type="button"
            className="primary"
            onClick={() => {
              const center = mapRef.current?.getCenter();
              void openAddForm({
                lat: draft?.lat ?? center?.lat ?? 28.58,
                lng: draft?.lng ?? center?.lng ?? 77.22,
                country: 'India',
              });
            }}
          >
            + Add place
          </button>
          {mode === 'demo' && (
            <button type="button" onClick={() => setAuthOpen(true)}>
              {isSupabaseConfigured ? 'Sign in' : 'Sign in (setup needed)'}
            </button>
          )}
          <button type="button" onClick={() => setInstallHelpOpen(true)}>Install</button>
        </div>
      </header>

      <nav className="city-chips" aria-label="Jump to city">
        {CITY_SHORTCUTS.map((shortcut) => (
          <button
            key={shortcut.name}
            type="button"
            className={
              (shortcut.name === 'All NCR' && cityFilter === 'All') || cityFilter === shortcut.name
                ? 'active'
                : ''
            }
            onClick={() => jumpToCity(shortcut)}
          >
            {shortcut.name}
          </button>
        ))}
      </nav>

      {draft && !addOpen && (
        <div className="draft-bar" role="status">
          <span>📍 Pin dropped — drag it to the exact spot.</span>
          <button
            type="button"
            className="primary"
            onClick={() => void openAddForm({ lat: draft.lat, lng: draft.lng, country: 'India' })}
          >
            Add place here
          </button>
          <button type="button" onClick={() => setDraft(null)}>Cancel</button>
        </div>
      )}

      <section className={`panel${panelOpen ? '' : ' closed'}`} aria-label={`${tab} panel`}>
        <button
          type="button"
          className="panel-handle"
          onClick={() => setPanelOpen((open) => !open)}
          aria-expanded={panelOpen}
        >
          <strong>
            {tab === 'map' && 'Your personalised map'}
            {tab === 'list' && 'Places list'}
            {tab === 'friends' && `Friends${incomingRequests.length ? ` · ${incomingRequests.length} request${incomingRequests.length > 1 ? 's' : ''}` : ''}`}
            {tab === 'profile' && 'Profile'}
          </strong>
          <span>{panelOpen ? '▾' : '▴'}</span>
        </button>
        {panelOpen && (
          <div className="panel-body">
            {(tab === 'map' || tab === 'list') && (
              <PlacesPanel
                mode={mode}
                places={filteredPlaces}
                totalVisible={myVisiblePlaces.length}
                entriesByPlace={entriesByPlace}
                userById={userById}
                currentUserId={state.currentUserId}
                friendCount={friendIds.size}
                search={search}
                setSearch={setSearch}
                statusFilter={statusFilter}
                setStatusFilter={setStatusFilter}
                vegFilter={vegFilter}
                setVegFilter={setVegFilter}
                personFilter={personFilter}
                setPersonFilter={setPersonFilter}
                personOptions={personOptions}
                priceFilter={priceFilter}
                setPriceFilter={setPriceFilter}
                sortMode={sortMode}
                setSortMode={setSortMode}
                hasLocation={Boolean(myLocation)}
                myLocation={myLocation}
                onRequestLocation={() => { nearMe({ fly: false }); setSortMode('distance'); }}
                selectedPlaceId={selectedPlaceId}
                onSelect={focusPlace}
                onAddPlace={() => {
                  const center = mapRef.current?.getCenter();
                  void openAddForm({
                    lat: draft?.lat ?? center?.lat ?? 28.58,
                    lng: draft?.lng ?? center?.lng ?? 77.22,
                    country: 'India',
                  });
                }}
                showList={tab === 'list'}
              />
            )}
            {tab === 'friends' && (
              <FriendsPanel
                mode={mode}
                state={state}
                busy={busy}
                setBusy={setBusy}
                setState={setState}
                refreshLive={refreshLive}
                onNotice={setNotice}
                onError={setError}
              />
            )}
            {tab === 'profile' && (
              <ProfilePanel
                mode={mode}
                state={state}
                currentUser={currentUser}
                friendCount={friendIds.size}
                busy={busy}
                setBusy={setBusy}
                setState={setState}
                refreshLive={refreshLive}
                onNotice={setNotice}
                onError={setError}
                onInstall={() => setInstallHelpOpen(true)}
                onSignIn={() => setAuthOpen(true)}
              />
            )}
          </div>
        )}
      </section>

      {selectedPlace && (
        <PlaceDetail
          place={selectedPlace}
          entries={entriesByPlace.get(selectedPlace.id) ?? []}
          userById={userById}
          currentUserId={state.currentUserId}
          onClose={() => setSelectedPlaceId(null)}
          onEdit={(entryOnly) => {
            setEditing({ place: selectedPlace, entryOnly });
            setFormInitial(null);
            setAddOpen(true);
          }}
          onDeleteEntry={() => void deleteMyEntry(selectedPlace)}
          onDeletePlace={() => void deletePlace(selectedPlace)}
        />
      )}

      <nav className="tab-bar" aria-label="Main">
        {(
          [
            ['map', '🗺️', 'Map'],
            ['list', '☰', 'List'],
            ['friends', '👥', incomingRequests.length ? `Friends (${incomingRequests.length})` : 'Friends'],
            ['profile', '👤', 'Profile'],
          ] as Array<[Tab, string, string]>
        ).map(([value, icon, label]) => (
          <button
            key={value}
            type="button"
            className={tab === value ? 'active' : ''}
            onClick={() => {
              setTab(value);
              setPanelOpen(value !== 'map');
            }}
            aria-current={tab === value ? 'page' : undefined}
          >
            <span aria-hidden="true">{icon}</span>
            {label}
          </button>
        ))}
      </nav>

      {addOpen && (
        <PlaceForm
          key={editing ? `edit-${editing.place.id}` : `add-${formInitial?.lat}-${formInitial?.lng}-${formInitial?.name ?? ''}`}
          initial={formInitial ?? {}}
          editing={editing}
          myEntry={
            editing
              ? myVisibleEntries.find(
                  (entry) => entry.placeId === editing.place.id && entry.userId === state.currentUserId,
                )
              : undefined
          }
          mapCenter={mapRef.current?.getCenter()}
          existingPlaces={myVisiblePlaces}
          entriesByPlace={entriesByPlace}
          currentUserId={state.currentUserId}
          onOpenExisting={(place) => {
            setAddOpen(false);
            setEditing(null);
            focusPlace(place);
          }}
          busy={busy}
          onClose={() => {
            setAddOpen(false);
            setEditing(null);
          }}
          onSave={savePlace}
          onDraftPin={(lat, lng) => {
            setDraft({ lat, lng });
            mapRef.current?.flyTo([lat, lng], Math.max(mapRef.current.getZoom(), 15), { duration: 0.7 });
          }}
        />
      )}

      {(showAuthGate || authOpen) && (
        <AuthScreen
          configured={isSupabaseConfigured}
          onClose={showAuthGate ? undefined : () => setAuthOpen(false)}
          onExploreDemo={() => {
            setDemoOverride(true);
            setAuthOpen(false);
          }}
          onNotice={setNotice}
          onError={setError}
        />
      )}

      {mode === 'live' && currentUser && !currentUser.onboarded && !passwordRecovery && (
        <OnboardingModal
          currentUser={currentUser}
          busy={busy}
          setBusy={setBusy}
          refreshLive={refreshLive}
          onError={setError}
          onNotice={setNotice}
        />
      )}

      {passwordRecovery && (
        <PasswordRecoveryModal
          onDone={() => {
            setPasswordRecovery(false);
            setNotice('Password updated. You are signed in.');
          }}
          onError={setError}
        />
      )}

      {installHelpOpen && (
        <InstallHelp
          canPrompt={Boolean(installPrompt)}
          onPrompt={async () => {
            if (!installPrompt) return;
            await installPrompt.prompt();
            await installPrompt.userChoice;
            setInstallPrompt(null);
            setInstallHelpOpen(false);
          }}
          onClose={() => setInstallHelpOpen(false)}
        />
      )}

      {busy && <div className="busy-pill" role="status">Working…</div>}
      {notice && (
        <div className="toast" role="status">
          <span>{notice}</span>
          <button type="button" aria-label="Dismiss" onClick={() => setNotice('')}>×</button>
        </div>
      )}
      {error && (
        <div className="toast error" role="alert">
          <span>{error}</span>
          <button type="button" aria-label="Dismiss" onClick={() => setError('')}>×</button>
        </div>
      )}
    </div>
  );
}
