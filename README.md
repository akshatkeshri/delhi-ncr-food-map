# Food Map — Delhi NCR first

A personalised, food-only recommendation map. Each user sees **their own recs plus only their accepted friends' recs** — no public feed, no strangers, no algorithm. Launch cities are Delhi, Noida and Gurgaon; the data model supports any city.

Built to run at ₹0 on free tiers. Product spec: [`SPEC.md`](SPEC.md). Architecture notes: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Status: demo vs live

- **Demo mode (works now, no accounts):** sample friends/pins in `localStorage`. Pending and stranger recs are hidden; accept Aarav in the Friends tab to watch his pins appear.
- **Live mode (code ready, not yet deployed/tested with real accounts):** Supabase Auth + Postgres RLS + friend graph. Needs a free Supabase project, Google OAuth setup, the `username-login` Edge Function, and Cloudflare Pages deployment — steps below.

## Features

- Interactive Leaflet/OpenStreetMap map: pan/zoom, Delhi/Noida/Gurgaon shortcuts, near-me, tap-to-drop draggable pins.
- Fast add-place: Photon search-as-you-type, paste a Google Maps link/shared location, tap the map, or near-me. No raw coordinates needed.
- Places vs per-person takes: status (want/visited), integer rating 1–10, must-order, notes, visibility (friends/private), cuisine/tags, price level, source link.
- Mutual friends only: username search, invite links, requests, remove/block. Removing/blocking hides recs immediately.
- Filters by city, status, cuisine/tag, price and person; sort by recent/rating/distance.
- Login: Google, email magic link, email/username + password with forgot-password; onboarding for username/display name/home city.
- PWA: installable/add-to-home-screen; service worker caches the app shell only, never bulk map tiles.
- Export/import JSON backup (v2 format; v1 group backups migrate automatically).

## Run locally

```bash
npm install
npm run dev        # demo mode, http://localhost:5173
npm test           # parser, rating, visibility, migration tests
npm run build      # typecheck + production build
npm run preview    # preview production build
```

## Free stack

| Layer | Choice | Why |
|---|---|---|
| Frontend | React + TypeScript + Vite PWA | Fast, installable, Capacitor-ready later |
| Hosting | Cloudflare Pages Free | Free `pages.dev` subdomain, generous static hosting |
| DB/Auth | Supabase Free | Postgres, Auth, Row Level Security |
| Map | Leaflet + OpenStreetMap | No maps API key or billing |
| Place search | Photon (OSM) + Google-link parsing | Search-as-you-type within fair use; manual pin always works |

Free-tier caveats: Supabase Free projects can pause after inactivity and have no automatic backups (use Export). OSM tiles/Photon are fair-use community services with no SLA; heavy traffic would need a dedicated provider or self-hosting. Nominatim public server is not used for autocomplete.

## Go live (free accounts Akshat must create/authorise)

1. **Supabase:** create a free project → SQL Editor → run [`supabase/schema.sql`](supabase/schema.sql) once on a fresh project.
2. **Auth URLs:** Authentication → URL Configuration → set Site URL and redirect URLs for `http://localhost:5173` and your future `https://<project>.pages.dev`.
3. **Google login:** Authentication → Providers → Google → enable, following Supabase's Google OAuth guide (create Google Cloud OAuth client; paste client ID/secret into Supabase; add Supabase's callback URL in Google Cloud).
4. **Email:** magic link + password work with Supabase's built-in email for low volume; check Authentication → Providers → Email is enabled. Custom SMTP can come later.
5. **Username login:** deploy the Edge Function so emails are never exposed to browsers:
   ```bash
   supabase functions deploy username-login --no-verify-jwt
   ```
   Without it, email + password still works; username + password shows a clear fallback message.
6. **Env vars:** copy `.env.example` to `.env` with the public Supabase URL + anon/publishable key. Never put the service-role key in the browser app.
7. **Cloudflare Pages:** connect the GitHub repo (when created), build command `npm run build`, output `dist`, add the two `VITE_SUPABASE_*` env vars, deploy, then add the `pages.dev` URL to Supabase redirect URLs.

## Testing checklist (live, once accounts exist)

- Sign up via Google, magic link, and email/password; confirm one account per email and onboarding appears once.
- Username + password login and forgot-password (email and username).
- Two users: search, request, accept; verify each sees the other's friends-visible recs and not private ones.
- Third user (non-friend): verify their recs/places/counts are invisible, including by direct API query.
- Remove/block a friend: recs disappear immediately.
- Invite link: signed-out open → sign in → request appears → accept → recs appear.
- Add place via search, Google link paste, map tap and near-me on phone + desktop; install PWA.

## Project structure

```text
src/
  App.tsx            Map shell, tabs, filters, draft pin, auth gate
  panels.tsx         Places list, place detail, Friends, Profile
  forms.tsx          Add-place, auth, onboarding, install help
  geo.ts             Google-link parser, Photon search/reverse, rating rules
  visibility.ts      Personalised-map rules (mirrored by RLS)
  stateMigration.ts  v1 group backup -> v2 friend graph
  sampleData.ts      Labelled demo friends/pins
  supabaseService.ts Auth, live load/save, friend RPC calls
  types.ts           Shared data model
supabase/
  schema.sql                       Tables, indexes, RLS, RPCs
  functions/username-login/        Server-side username login/reset
tests/                             Node tests for pure logic
docs/ARCHITECTURE.md               Design and privacy notes
```

## Roadmap

Photos, lists/collections, activity feed, taste-match, more cities, Capacitor Android/iOS wrapper. App name is a working title for now.
