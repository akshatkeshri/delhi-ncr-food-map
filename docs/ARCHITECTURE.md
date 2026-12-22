# Architecture

These are the main technical decisions I made while building the first version, especially around privacy, the friend graph and free map data.

```mermaid
flowchart LR
  User[Browser / PWA] -->|React + Leaflet| App[Food Map SPA]
  App -->|OSM tiles| Tiles[OpenStreetMap]
  App -->|search-as-you-type| Photon[Photon geocoder]
  App -->|anon key + RLS| Supabase[(Supabase Postgres + Auth)]
  App -->|username login only| Edge[username-login Edge Function]
  Edge --> Supabase
  App -.->|demo mode| Local[localStorage sample data]
```

## Privacy model

- `places` are shared facts; `place_entries` are per-user takes (status, 1–10 rating, must-order, notes, visibility).
- A viewer sees an entry iff it is theirs, or it is `friends`-visible and the author is an accepted friend (and not blocked).
- A place is visible iff the viewer created it or has a visible entry on it, so non-friends' places do not leak by ID, count or average.
- Enforcement is server-side: Postgres Row Level Security policies call `can_view_entry` / `can_view_place`; the client mirrors the same rules in `src/visibility.ts` for demo mode and filtering.
- Friendship writes go through RPCs (`send_friend_request`, `respond_friend_request`, `remove_friendship`, `block_user`, invites) so duplicate/reverse/blocked cases are handled once. One friendship row per unordered pair prevents reverse duplicates.
- Emails live only in Supabase Auth, never in `profiles`. Username search returns username/display name/relationship only. Username+password login runs in an Edge Function so the email lookup never reaches the browser.

## Map and geocoding

- Leaflet + OSM tiles with attribution; no bulk tile caching in the service worker.
- Add-place paths: one combined search/link box. Photon search-as-you-type (debounced, min 3 chars, Delhi NCR-biased, deduped), Google Maps links resolved by my Cloudflare Worker at `/api/resolve-place` (strict Google-domain allowlist, manual redirect following, coordinate/name extraction), map tap/drag, near-me. Only must-order, rating, price, status and visibility are asked up front; cuisine/tags/notes are collapsed optional details.
- Chosen coordinates are stored on the place; users never type coordinates. Reverse geocoding only prefills editable area/city.
- Trade-off I accepted: free OSM search is weaker than Google for small/new Indian outlets, so I made pin-drop and link-paste first-class flows.

## Scaling notes

Indexes cover username, friendship pairs/status, city/state/country, lat/lng bounding boxes and entry visibility. If usage grows, my next steps are: viewport-based loading, marker clustering, canonical place deduplication, rate limits/moderation, dedicated tiles/geocoding.
