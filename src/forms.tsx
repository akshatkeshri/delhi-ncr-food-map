import { useEffect, useRef, useState } from 'react';
import {
  isValidRating,
  normaliseRating,
  parseGoogleMapsText,
  photonReverse,
  photonSearch,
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
        country: place.country,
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
    return { ...EMPTY_FORM, ...props.initial };
  });
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [suggestions, setSuggestions] = useState<GeoSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteMessage, setPasteMessage] = useState('');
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
        city: prev.city || props.initial.city || '',
        state: prev.state || props.initial.state || '',
        country: prev.country || props.initial.country || 'India',
      }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.initial.lat, props.initial.lng, props.initial.city, props.initial.area]);

  // Photon search-as-you-type: debounce, min 3 chars, bias to map centre.
  useEffect(() => {
    const query = searchQuery.trim();
    if (query.length < 3) {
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
          query,
          props.mapCenter ? { lat: props.mapCenter.lat, lng: props.mapCenter.lng } : undefined,
          controller.signal,
        );
        setSuggestions(results);
      } catch (err) {
        if (!(err instanceof DOMException && err.name === 'AbortError')) {
          setPasteMessage('Place search is unavailable right now. Paste a Google Maps link or drop a pin on the map.');
        }
      } finally {
        setSearching(false);
      }
    }, 350);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery]);

  function update<K extends keyof PlaceFormValues>(key: K, value: PlaceFormValues[K]) {
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  function applySuggestion(suggestion: GeoSuggestion) {
    setValues((prev) => ({
      ...prev,
      name: prev.name || suggestion.name,
      area: suggestion.area || prev.area,
      city: suggestion.city || prev.city,
      state: suggestion.state || prev.state,
      country: suggestion.country || prev.country,
      lat: suggestion.lat,
      lng: suggestion.lng,
    }));
    setSuggestions([]);
    setSearchQuery(suggestion.label);
    props.onDraftPin(suggestion.lat, suggestion.lng);
    setPasteMessage('Pin placed from search. Drag it on the map if it needs adjusting, then save.');
  }

  async function applyPaste() {
    const parsed = parseGoogleMapsText(pasteText);
    if (parsed.lat != null && parsed.lng != null) {
      setValues((prev) => ({
        ...prev,
        name: prev.name || parsed.query || '',
        lat: parsed.lat!,
        lng: parsed.lng!,
        sourceUrl: parsed.sourceUrl || prev.sourceUrl,
      }));
      props.onDraftPin(parsed.lat, parsed.lng);
      setPasteMessage('Pin extracted from the link. Confirm it on the map, then save.');
      try {
        const reverse = await photonReverse(parsed.lat, parsed.lng);
        if (reverse) {
          setValues((prev) => ({
            ...prev,
            area: prev.area || reverse.area,
            city: prev.city || reverse.city,
            state: prev.state || reverse.state,
            country: prev.country || reverse.country || 'India',
          }));
        }
      } catch {
        // editable fields remain
      }
      return;
    }
    if (parsed.query) {
      setSearchQuery(parsed.query);
      setValues((prev) => ({
        ...prev,
        name: prev.name || parsed.query!,
        sourceUrl: parsed.sourceUrl || prev.sourceUrl,
      }));
      setPasteMessage('That link only had a place name, so I searched it for you. Pick the right result.');
      return;
    }
    setPasteMessage(
      parsed.isShortLink
        ? 'That is a short Google Maps link, so the location cannot be read here. Open it, copy the full link, or search/drop a pin instead.'
        : 'Could not read a location from that. Search by name/address or drop a pin on the map.',
    );
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    if (values.rating != null && !isValidRating(values.rating)) {
      setError('Rating must be a whole number from 1 to 10.');
      return;
    }
    try {
      await props.onSave(values);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
    }
  }

  return (
    <Modal
      title={editing ? (myEntry ? 'Edit my take' : 'Add my take') : 'Add a food place'}
      onClose={props.onClose}
      wide
    >
      {!editing && (
        <div className="stack">
          <label>
            Search place, area or address
            <input
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="e.g. Karim’s Jama Masjid, Sector 18 Noida"
              autoComplete="off"
            />
          </label>
          {searching && <p className="hint">Searching OpenStreetMap…</p>}
          {suggestions.length > 0 && (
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
            </div>
          )}
          <label>
            Or paste a Google Maps link / shared location
            <textarea
              value={pasteText}
              onChange={(event) => setPasteText(event.target.value)}
              placeholder="Paste the link here — no coordinates needed"
              rows={2}
            />
          </label>
          <button type="button" onClick={() => void applyPaste()} disabled={!pasteText.trim()}>
            Use this location
          </button>
          {pasteMessage && <p className="hint" role="status">{pasteMessage}</p>}
          <p className="hint">
            You can also close this, tap the map to drop a pin, and drag it to the exact spot.
            Search uses OpenStreetMap, so tiny stalls may not appear — pin-drop always works.
          </p>
        </div>
      )}

      <form onSubmit={submit}>
        <div className="form-grid">
          <label className="span-2">
            Place name *
            <input
              required
              disabled={placeLocked}
              value={values.name}
              onChange={(event) => update('name', event.target.value)}
              placeholder="Restaurant, café, stall…"
            />
          </label>
          <label>
            City *
            <input
              required
              disabled={placeLocked}
              value={values.city}
              onChange={(event) => update('city', event.target.value)}
              placeholder="Delhi / Noida / Gurgaon / anywhere"
            />
          </label>
          <label>
            Area
            <input
              disabled={placeLocked}
              value={values.area}
              onChange={(event) => update('area', event.target.value)}
              placeholder="Khan Market, Sector 29…"
            />
          </label>
          <label>
            State
            <input disabled={placeLocked} value={values.state} onChange={(e) => update('state', e.target.value)} />
          </label>
          <label>
            Country
            <input disabled={placeLocked} value={values.country} onChange={(e) => update('country', e.target.value)} />
          </label>
          <label>
            Cuisine (comma separated)
            <input
              disabled={placeLocked}
              value={values.cuisine}
              onChange={(e) => update('cuisine', e.target.value)}
              placeholder="Mughlai, Kebab"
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
            Price level
            <select
              disabled={placeLocked}
              value={values.priceLevel}
              onChange={(e) => update('priceLevel', Number(e.target.value) as PlaceFormValues['priceLevel'])}
            >
              <option value={1}>₹ — cheap</option>
              <option value={2}>₹₹ — moderate</option>
              <option value={3}>₹₹₹ — pricey</option>
              <option value={4}>₹₹₹₹ — splurge</option>
            </select>
          </label>
          <label>
            Source link (optional)
            <input
              disabled={placeLocked}
              value={values.sourceUrl}
              onChange={(e) => update('sourceUrl', e.target.value)}
              placeholder="Instagram / Google Maps / Zomato link"
              inputMode="url"
            />
          </label>
        </div>

        <fieldset className="status-fieldset">
          <legend>Your take</legend>
          <label>
            <input
              type="radio"
              name="status"
              checked={values.status === 'want_to_visit'}
              onChange={() => update('status', 'want_to_visit')}
            />
            Want to visit
          </label>
          <label>
            <input
              type="radio"
              name="status"
              checked={values.status === 'visited'}
              onChange={() => update('status', 'visited')}
            />
            Visited
          </label>
          <label>
            Rating (1–10, whole number)
            <select
              value={values.rating ?? ''}
              disabled={values.status !== 'visited'}
              onChange={(e) => update('rating', normaliseRating(e.target.value))}
            >
              <option value="">No rating</option>
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((rating) => (
                <option key={rating} value={rating}>{rating}/10</option>
              ))}
            </select>
          </label>
          <label>
            Visibility
            <select
              value={values.visibility}
              onChange={(e) => update('visibility', e.target.value as PlaceFormValues['visibility'])}
            >
              <option value="friends">Friends can see</option>
              <option value="private">Private — only me</option>
            </select>
          </label>
        </fieldset>

        <label>
          Must order
          <input
            value={values.mustOrder}
            onChange={(e) => update('mustOrder', e.target.value)}
            placeholder="The dish worth going for"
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
        {placeLocked && (
          <p className="hint">Place details belong to whoever added it. You are editing only your take.</p>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="form-actions">
          <button type="button" onClick={props.onClose}>Cancel</button>
          <button type="submit" className="primary" disabled={props.busy}>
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
      props.onError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Sign in to Food Map" onClose={props.onClose}>
      <p className="hint">
        Your map is personal: your recs plus only your accepted friends’ recs.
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
              placeholder="@akshat0428"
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
            setError(err instanceof Error ? err.message : 'Could not save profile.');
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
            props.onError(err instanceof Error ? err.message : 'Could not update password.');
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
