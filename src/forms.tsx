import { FoodMark } from './foodMark';
import { formatError } from './errors';
import { useEffect, useRef, useState } from 'react';
import {
  isGoogleMapsUrl,
  isValidRating,
  normaliseRating,
  parseGoogleMapsText,
  photonReverse,
  photonSearch,
  resolveGoogleMapsLink,
  searchGooglePlace,
  type GeoSuggestion,
} from './geo';
import {
  requestPasswordReset,
  sendMagicLink,
  signInWithGoogle,
  signInWithPassword,
  signUpWithPassword,
  updateLiveProfile,
  updatePassword,
} from './supabaseService';
import type { AppUser, Place, PlaceEntry, PlaceFormValues } from './types';

function Modal(props: {
  title: string;
  onClose?: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="modal-backdrop" role="presentation">
      <div className={`modal${props.wide ? ' form-modal' : ''}`} role="dialog" aria-modal="true" aria-label={props.title}>
        {props.onClose && (
          <button type="button" className="icon-button close" aria-label="Close" onClick={props.onClose}>×</button>
        )}
        <h2>{props.title}</h2>
        {props.children}
      </div>
    </div>
  );
}

const EMPTY_FORM: PlaceFormValues = {
  name: '',
  city: '',
  state: '',
  country: 'India',
  area: '',
  cuisine: '',
  tags: '',
  priceLevel: 2,
  lat: 28.58,
  lng: 77.22,
  sourceUrl: '',
  status: 'want_to_visit',
  rating: null,
  mustOrder: '',
  notes: '',
  visibility: 'friends',
};

export function PlaceForm(props: {
  initial: Partial<PlaceFormValues>;
  editing: { place: Place; entryOnly: boolean } | null;
  myEntry?: PlaceEntry;
  mapCenter?: { lat: number; lng: number };
  existingPlaces?: Place[];
  entriesByPlace?: Map<string, PlaceEntry[]>;
  currentUserId?: string;
  onOpenExisting?: (place: Place) => void;
  busy: boolean;
  onClose: () => void;
  onSave: (values: PlaceFormValues) => Promise<void>;
  onDraftPin: (lat: number, lng: number) => void;
}) {
  const { editing, myEntry } = props;
  const [values, setValues] = useState<PlaceFormValues>(() => {
    if (editing) {
      const place = editing.place;
      return {
        name: place.name,
        city: place.city,
        state: place.state,
        country: place.country || 'India',
        area: place.area,
        cuisine: place.cuisine.join(', '),
        tags: place.tags.join(', '),
        priceLevel: place.priceLevel,
        lat: place.lat,
        lng: place.lng,
        sourceUrl: place.sourceUrl,
        status: myEntry?.status ?? 'want_to_visit',
        rating: myEntry?.rating ?? null,
        mustOrder: myEntry?.mustOrder ?? '',
        notes: myEntry?.notes ?? '',
        visibility: myEntry?.visibility ?? 'friends',
      };
    }
    return { ...EMPTY_FORM, city: 'Delhi', ...props.initial };
  });
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<GeoSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [message, setMessage] = useState('');
  const [pinPlaced, setPinPlaced] = useState(Boolean(editing || props.initial.name));
  const abortRef = useRef<AbortController | null>(null);
  const placeLocked = Boolean(editing?.entryOnly);

  // Keep pin in sync when parent reverse-geocodes / draft moves.
  useEffect(() => {
    if (!editing && props.initial.lat != null && props.initial.lng != null) {
      setValues((prev) => ({
        ...prev,
        lat: props.initial.lat!,
        lng: props.initial.lng!,
        area: prev.area || props.initial.area || '',
        city: prev.city || props.initial.city || 'Delhi',
        state: prev.state || props.initial.state || '',
        country: prev.country || props.initial.country || 'India',
      }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.initial.lat, props.initial.lng, props.initial.city, props.initial.area]);

  // Search-as-you-type for plain text; links resolve on paste/Enter/button.
  useEffect(() => {
    const text = query.trim();
    if (editing || text.length < 3 || isGoogleMapsUrl(text) || /^https?:\/\//i.test(text)) {
      setSuggestions([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setSearching(true);
      try {
        const results = await photonSearch(
          text,
          props.mapCenter ? { lat: props.mapCenter.lat, lng: props.mapCenter.lng } : undefined,
          controller.signal,
        );
        setSuggestions(results);
        if (!results.length) {
          setMessage('Not in OpenStreetMap — tap “Search Google” below and I will pin the exact place.');
        }
      } catch (err) {
        if (!(err instanceof DOMException && err.name === 'AbortError')) {
          setMessage('Place search is unavailable right now. Paste a Google Maps link or drop a pin on the map.');
        }
      } finally {
        setSearching(false);
      }
    }, 350);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, editing]);

  function update<K extends keyof PlaceFormValues>(key: K, value: PlaceFormValues[K]) {
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  async function fillArea(lat: number, lng: number) {
    try {
      const reverse = await photonReverse(lat, lng);
      if (reverse) {
        setValues((prev) => ({
          ...prev,
          area: prev.area || reverse.area,
          city: reverse.city || prev.city || 'Delhi',
          state: reverse.state || prev.state,
          country: reverse.country || prev.country || 'India',
        }));
      }
    } catch {
      // Area/city are auto-filled metadata; defaults cover failures.
    }
  }

  function placePin(lat: number, lng: number, patch: Partial<PlaceFormValues>, note: string) {
    setValues((prev) => ({ ...prev, ...patch, lat, lng, country: patch.country || prev.country || 'India' }));
    setSuggestions([]);
    setPinPlaced(true);
    props.onDraftPin(lat, lng);
    setMessage(note);
    void fillArea(lat, lng);
  }

  function applySuggestion(suggestion: GeoSuggestion) {
    placePin(
      suggestion.lat,
      suggestion.lng,
      {
        name: suggestion.name,
        area: suggestion.area,
        city: suggestion.city || 'Delhi',
        state: suggestion.state,
        country: suggestion.country || 'India',
      },
      'Pin placed. Add your pick and save.',
    );
    setQuery(suggestion.label);
  }

  async function resolveInput(raw: string) {
    const text = raw.trim();
    if (!text) return;
    setError('');
    const parsed = parseGoogleMapsText(text);

    if (parsed.lat != null && parsed.lng != null) {
      placePin(
        parsed.lat,
        parsed.lng,
        { name: parsed.query || values.name, sourceUrl: parsed.sourceUrl || values.sourceUrl },
        'Pin placed from the link. Add your pick and save.',
      );
      return;
    }

    if (isGoogleMapsUrl(text)) {
      setResolving(true);
      setMessage('Reading that Google Maps link…');
      try {
        const resolved = await resolveGoogleMapsLink(text);
        if (resolved) {
          placePin(
            resolved.lat,
            resolved.lng,
            {
              name: resolved.name || parsed.query || values.name,
              area: resolved.address || values.area,
              sourceUrl: resolved.sourceUrl,
            },
            'Pin placed from the link. Add your pick and save.',
          );
          setQuery(resolved.name || parsed.query || text);
          return;
        }
      } finally {
        setResolving(false);
      }
      if (parsed.query) {
        setValues((prev) => ({
          ...prev,
          name: parsed.query!,
          sourceUrl: parsed.sourceUrl || prev.sourceUrl,
        }));
        setQuery(parsed.query);
        setMessage('I found the place name but not its exact pin. Pick a search result below, or tap the map to drop the pin.');
        return;
      }
      setMessage('Could not read that link. Search the restaurant name or drop a pin on the map.');
      return;
    }

    // Plain text: Google best-match search (OSM misses many Indian outlets).
    // Photon suggestions above remain tappable for area/address picks.
    setResolving(true);
    setMessage(`Searching Google for “${text}”…`);
    try {
      const found = await searchGooglePlace(text);
      if (found) {
        placePin(found.lat, found.lng, { name: found.name || text, area: found.address || '' }, 'Pin placed from Google search. Drag it if needed, add your pick and save.');
        setQuery(found.name || text);
        return;
      }
      if (suggestions[0]) {
        applySuggestion(suggestions[0]);
        return;
      }
      setMessage('Could not find that in Delhi NCR. Try adding the area (e.g. “Karim Hotel Jama Masjid”), paste its Google Maps link, or drop a pin on the map.');
    } finally {
      setResolving(false);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    if (!values.name.trim()) {
      setError('Search for the restaurant or paste its Google Maps link first.');
      return;
    }
    const tagList = values.tags.split(',').map((item) => item.trim().toLowerCase());
    if (!placeLocked && !tagList.includes('pure-veg') && !tagList.includes('non-veg')) {
      setError('Pick Pure veg or Non-veg — food type is required.');
      return;
    }
    if (values.rating != null && !isValidRating(values.rating)) {
      setError('Rating must be a whole number from 1 to 10.');
      return;
    }
    try {
      await props.onSave({
        ...values,
        city: values.city.trim() || 'Delhi',
        country: values.country.trim() || 'India',
      });
    } catch (err) {
      setError(formatError(err, 'Could not save.'));
    }
  }

  const duplicate = (() => {
    if (editing || !pinPlaced || !props.existingPlaces?.length) return null;
    const norm = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
    const target = norm(values.name);
    return (
      props.existingPlaces.find((place) => {
        const dLat = (place.lat - values.lat) * 111;
        const dLng = (place.lng - values.lng) * 98;
        const metres = Math.sqrt(dLat * dLat + dLng * dLng) * 1000;
        const sameName = target.length >= 4 && norm(place.name) === target;
        return metres < 120 || (sameName && metres < 1500);
      }) ?? null
    );
  })();
  const duplicateMine = duplicate
    ? (props.entriesByPlace?.get(duplicate.id) ?? []).some(
        (entry) => entry.userId === props.currentUserId,
      )
    : false;

  const locationLine = values.area && values.city && values.area.toLowerCase().includes(values.city.toLowerCase()) ? values.area : [values.area, values.city].filter(Boolean).join(', ');

  return (
    <Modal
      title={editing ? (myEntry ? 'Edit my pick' : 'Add my pick') : 'Add a food place'}
      onClose={props.onClose}
      wide
    >
      <form onSubmit={submit} className="stack">
        {!editing && (
          <>
            <label>
              Search restaurant or paste Google Maps link
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onPaste={(event) => {
                  const pasted = event.clipboardData.getData('text');
                  if (isGoogleMapsUrl(pasted) || /^https?:\/\//i.test(pasted.trim())) {
                    event.preventDefault();
                    setQuery(pasted.trim());
                    void resolveInput(pasted);
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void resolveInput(query);
                  }
                }}
                placeholder="Search a restaurant — or paste a Google Maps link"
                autoComplete="off"
                autoFocus
              />
            </label>
            {(searching || resolving) && (
              <p className="hint">{resolving ? 'Finding the exact pin…' : 'Searching…'}</p>
            )}
            {query.trim().length >= 3 && !isGoogleMapsUrl(query) && !/^https?:\/\//i.test(query.trim()) && (
              <div className="suggestion-list" role="listbox" aria-label="Place suggestions">
                {suggestions.map((suggestion, index) => (
                  <button
                    key={`${suggestion.lat}-${suggestion.lng}-${index}`}
                    type="button"
                    onClick={() => applySuggestion(suggestion)}
                  >
                    📍 {suggestion.label}
                  </button>
                ))}
                <button type="button" onClick={() => void resolveInput(query)} disabled={resolving}>
                  🔎 Search Google for “{query.trim()}” — exact pin
                </button>
              </div>
            )}
            {(isGoogleMapsUrl(query) || query.trim().length >= 3) && !resolving && (
              <button type="button" onClick={() => void resolveInput(query)}>
                Pin this place
              </button>
            )}
            {message && <p className="hint" role="status">{message}</p>}
          </>
        )}

        {(pinPlaced || editing) && values.name && (
          <div className="selected-place" role="status">
            <span aria-hidden="true">📍</span>
            <div>
              <strong>{values.name}</strong>
              {locationLine && <span>{locationLine}</span>}
              <span>{editing ? 'Pin already on your map' : 'Pin placed — drag it on the map if needed'}</span>
            </div>
          </div>
        )}

        {duplicate && (
          <div className="duplicate-note" role="status">
            <span>
              {duplicateMine
                ? `You already have a pick at ${duplicate.name} — adding again will update it.`
                : `${duplicate.name} is already on your map here. Add your pick to it instead of a duplicate pin.`}
            </span>
            {props.onOpenExisting && (
              <button type="button" onClick={() => props.onOpenExisting?.(duplicate)}>
                Open existing
              </button>
            )}
          </div>
        )}

        <label>
          Place name
          <input
            required
            disabled={placeLocked}
            value={values.name}
            onChange={(event) => update('name', event.target.value)}
            placeholder="Restaurant, café, stall…"
          />
        </label>

        <fieldset className="status-fieldset compact-take">
          <legend>Your pick</legend>
          <div className="segmented" role="group" aria-label="Visited or want to visit">
            <button
              type="button"
              className={values.status === 'want_to_visit' ? 'active' : ''}
              onClick={() => update('status', 'want_to_visit')}
            >
              Want to visit
            </button>
            <button
              type="button"
              className={values.status === 'visited' ? 'active' : ''}
              onClick={() => update('status', 'visited')}
            >
              Visited
            </button>
          </div>
          <div>
            <span className="field-label">
              Rating{values.rating != null ? ` · ${values.rating}/10` : ''}
              {values.status !== 'visited' ? ' (mark Visited to rate)' : ''}
            </span>
            <div className="rating-row" role="group" aria-label="Rating out of 10">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((rating) => (
                <button
                  key={rating}
                  type="button"
                  disabled={values.status !== 'visited'}
                  aria-pressed={values.rating === rating}
                  aria-label={`${rating} out of 10`}
                  className={values.rating != null && rating <= values.rating ? 'active' : ''}
                  onClick={() => update('rating', values.rating === rating ? null : rating)}
                >
                  {rating}
                </button>
              ))}
            </div>
          </div>
          <div>
            <span className="field-label">Price</span>
            <div className="segmented price-row" role="group" aria-label="Price level">
              {([1, 2, 3, 4] as const).map((level) => (
                <button
                  key={level}
                  type="button"
                  disabled={placeLocked}
                  aria-pressed={values.priceLevel === level}
                  className={values.priceLevel === level ? 'active' : ''}
                  onClick={() => update('priceLevel', level)}
                >
                  {'₹'.repeat(level)}
                </button>
              ))}
            </div>
          </div>
          <div>
            <span className="field-label">Who sees it</span>
            <div className="segmented" role="group" aria-label="Who sees it">
              <button
                type="button"
                aria-pressed={values.visibility === 'friends'}
                className={values.visibility === 'friends' ? 'active' : ''}
                onClick={() => update('visibility', 'friends')}
              >
                Friends
              </button>
              <button
                type="button"
                aria-pressed={values.visibility === 'private'}
                className={values.visibility === 'private' ? 'active' : ''}
                onClick={() => update('visibility', 'private')}
              >
                Only me
              </button>
            </div>
          </div>
        </fieldset>

        <label>
          Must order
          <input
            value={values.mustOrder}
            onChange={(e) => update('mustOrder', e.target.value)}
            placeholder="Mutton burger, butter chicken, cold coffee…"
          />
        </label>

          <div>
            <span className="field-label">Food type</span>
            <div className="segmented" role="group" aria-label="Pure veg or non-veg">
              {(['pure-veg', 'non-veg'] as const).map((tag) => {
                const tags = values.tags.split(',').map((item) => item.trim().toLowerCase()).filter(Boolean);
                const active = tags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    disabled={placeLocked}
                    aria-pressed={active}
                    className={active ? 'active' : ''}
                    onClick={() => {
                      const rest = tags.filter((item) => item !== 'pure-veg' && item !== 'non-veg');
                      update('tags', [...rest, tag].join(', '));
                    }}
                  >
                    <FoodMark type={tag === 'pure-veg' ? 'veg' : 'nonveg'} />{tag === 'pure-veg' ? 'Pure veg' : 'Non-veg'}
                  </button>
                );
              })}
            </div>
          </div>
        <details className="optional-details">
          <summary>Optional details</summary>
          <div className="stack">
            <label>
              Cuisine
              <input
                disabled={placeLocked}
                value={values.cuisine}
                onChange={(e) => update('cuisine', e.target.value)}
                placeholder="Continental, Mughlai…"
              />
            </label>
            <label>
              Tags
              <input
                disabled={placeLocked}
                value={values.tags}
                onChange={(e) => update('tags', e.target.value)}
                placeholder="date-night, late-night"
              />
            </label>
            <label>
              Notes
              <textarea
                value={values.notes}
                onChange={(e) => update('notes', e.target.value)}
                placeholder="Queue, parking, best time, who to take…"
                rows={3}
              />
            </label>
            {editing && !placeLocked && (
              <>
                <label>
                  Area
                  <input value={values.area} onChange={(e) => update('area', e.target.value)} />
                </label>
                <label>
                  City
                  <input value={values.city} onChange={(e) => update('city', e.target.value)} />
                </label>
                <label>
                  Source link
                  <input
                    value={values.sourceUrl}
                    onChange={(e) => update('sourceUrl', e.target.value)}
                    inputMode="url"
                  />
                </label>
              </>
            )}
          </div>
        </details>

        {placeLocked && (
          <p className="hint">Place details belong to whoever added it. You are editing only your pick.</p>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="form-actions">
          <button type="button" onClick={props.onClose}>Cancel</button>
          <button type="submit" className="primary" disabled={props.busy || resolving}>
            {props.busy ? 'Saving…' : 'Save place'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function AuthScreen(props: {
  configured: boolean;
  onClose?: () => void;
  onExploreDemo: () => void;
  onNotice: (value: string) => void;
  onError: (value: string) => void;
}) {
  const [tab, setTab] = useState<'login' | 'signup' | 'magic' | 'reset'>('login');
  const [identifier, setIdentifier] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [homeCity, setHomeCity] = useState('Delhi');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function run(action: () => Promise<void>) {
    if (!props.configured) {
      setMessage('Live sign-in needs the free Supabase project connected first (see README). Demo mode works now.');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      await action();
    } catch (err) {
      props.onError(formatError(err, 'Sign-in failed.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Sign in to Food Map" onClose={props.onClose}>
      <p className="hint">
        Your map is personal: your picks plus only your accepted friends’ picks.
        {!props.configured && ' Live accounts are not connected yet, so explore the demo meanwhile.'}
      </p>
      <button
        type="button"
        className="primary wide"
        disabled={busy}
        onClick={() => void run(signInWithGoogle)}
      >
        Continue with Google
      </button>
      <div className="auth-tabs" role="tablist" aria-label="Sign in methods">
        {(
          [
            ['login', 'Password'],
            ['signup', 'Sign up'],
            ['magic', 'Magic link'],
            ['reset', 'Forgot password'],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            className={tab === value ? 'active' : ''}
            onClick={() => setTab(value)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'login' && (
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              await signInWithPassword(identifier, password);
              props.onNotice('Signed in.');
            });
          }}
        >
          <label>
            Email or username
            <input value={identifier} onChange={(e) => setIdentifier(e.target.value)} autoComplete="username" required />
          </label>
          <label>
            Password
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
          </label>
          <button type="submit" className="primary wide" disabled={busy}>Log in</button>
        </form>
      )}

      {tab === 'signup' && (
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              const result = await signUpWithPassword({ email, password, username, displayName, homeCity });
              setMessage(
                result === 'confirm_email'
                  ? 'Check your email to confirm your account, then sign in.'
                  : 'Account created — welcome!',
              );
            });
          }}
        >
          <label>
            Email
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
          </label>
          <label>
            Username
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="@yourusername"
              autoComplete="username"
              required
            />
          </label>
          <label>
            Display name
            <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} autoComplete="name" required />
          </label>
          <label>
            Home city
            <input value={homeCity} onChange={(e) => setHomeCity(e.target.value)} />
          </label>
          <label>
            Password
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              minLength={8}
              required
            />
          </label>
          <button type="submit" className="primary wide" disabled={busy}>Create account</button>
        </form>
      )}

      {tab === 'magic' && (
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              await sendMagicLink(email);
              setMessage('Magic link sent. Open it on this device to sign in — no password needed.');
            });
          }}
        >
          <label>
            Email
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
          </label>
          <button type="submit" className="primary wide" disabled={busy}>Email me a magic link</button>
        </form>
      )}

      {tab === 'reset' && (
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              await requestPasswordReset(identifier);
              setMessage('If that account exists, a password reset email is on its way.');
            });
          }}
        >
          <label>
            Email or username
            <input value={identifier} onChange={(e) => setIdentifier(e.target.value)} autoComplete="username" required />
          </label>
          <button type="submit" className="primary wide" disabled={busy}>Send reset email</button>
        </form>
      )}

      {message && <p className="hint" role="status">{message}</p>}
      <button type="button" className="wide" onClick={props.onExploreDemo}>
        Explore demo instead
      </button>
    </Modal>
  );
}

export function OnboardingModal(props: {
  currentUser: AppUser;
  busy: boolean;
  setBusy: (value: boolean) => void;
  refreshLive: (userId: string) => Promise<void>;
  onError: (value: string) => void;
  onNotice: (value: string) => void;
}) {
  const [username, setUsername] = useState(props.currentUser.username);
  const [displayName, setDisplayName] = useState(props.currentUser.name);
  const [homeCity, setHomeCity] = useState(props.currentUser.homeCity || 'Delhi');
  const [error, setError] = useState('');
  return (
    <Modal title="Set up your profile">
      <p className="hint">Friends will find you by username. Your email stays private.</p>
      <form
        className="stack"
        onSubmit={async (event) => {
          event.preventDefault();
          const clean = username.trim().toLowerCase().replace(/^@/, '');
          if (!/^[a-z0-9][a-z0-9._]{2,29}$/.test(clean)) {
            setError('Username must be 3–30 characters: lowercase letters, numbers, dot or underscore.');
            return;
          }
          props.setBusy(true);
          try {
            await updateLiveProfile({ username: clean, displayName, homeCity });
            await props.refreshLive(props.currentUser.id);
            props.onNotice('Profile ready. Add your first friends and pins.');
          } catch (err) {
            setError(formatError(err, 'Could not save profile.'));
          } finally {
            props.setBusy(false);
          }
        }}
      >
        <label>
          Username
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required />
        </label>
        <label>
          Display name
          <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} autoComplete="name" required />
        </label>
        <label>
          Home city
          <input value={homeCity} onChange={(e) => setHomeCity(e.target.value)} placeholder="Delhi" />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button type="submit" className="primary wide" disabled={props.busy}>Save and continue</button>
      </form>
    </Modal>
  );
}

export function PasswordRecoveryModal(props: {
  onDone: () => void;
  onError: (value: string) => void;
}) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="Choose a new password">
      <form
        className="stack"
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          try {
            await updatePassword(password);
            props.onDone();
          } catch (err) {
            props.onError(formatError(err, 'Could not update password.'));
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          New password
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            minLength={8}
            required
          />
        </label>
        <button type="submit" className="primary wide" disabled={busy}>Update password</button>
      </form>
    </Modal>
  );
}

export function InstallHelp(props: {
  canPrompt: boolean;
  onPrompt: () => Promise<void>;
  onClose: () => void;
}) {
  return (
    <Modal title="Add Food Map to your home screen" onClose={props.onClose}>
      <p>Food Map is a PWA: it runs in the browser and can live on your home screen like an app.</p>
      <ul className="install-list">
        <li><strong>iPhone/iPad:</strong> open in Safari → Share → Add to Home Screen.</li>
        <li><strong>Android:</strong> open in Chrome → menu → Install app / Add to Home screen.</li>
        <li><strong>Desktop:</strong> use the install icon in the address bar, if shown.</li>
      </ul>
      {props.canPrompt && (
        <button type="button" className="primary wide" onClick={() => void props.onPrompt()}>
          Install now
        </button>
      )}
    </Modal>
  );
}
