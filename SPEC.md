# Food Map — MVP Spec

Status: defaults locked by Akshat on 2026-12-22; building authorised by Akshat on 2026-12-22.

## 1. Product in one line

A personalised, food-only map where each user sees their own recommendations plus only the recommendations of friends they have added and accepted.

Launch geography: Delhi, Noida and Gurgaon. The data model must support other cities and more users without a rebuild.

## 2. Constraints

- All MVP resources must be free: hosting, database, auth, maps and domain/subdomain.
- Browser-first on PC and mobile; installable PWA/add-to-home-screen.
- Extendable to Android/iOS later, preferably by wrapping the same web app with Capacitor.
- No Google Maps/Places API, paid AI API, paid domain or phone-OTP SMS in the MVP.
- Optimise Muse credits: lock this spec, then build in phases with one test/fix pass per phase.
- Portfolio quality: this is a passion project and a genuine tech project for Akshat's CV/GitHub. Keep code structure explainable, README/architecture documentation strong, tests for pure logic, CI workflow, honest demo-vs-live status, and no fake users/metrics.

## 3. Recommended free stack

- Frontend: React + TypeScript PWA (reuse existing MVP code where sensible).
- Hosting: Cloudflare Pages Free, free `pages.dev` subdomain.
- Backend: Supabase Free — Postgres, Auth, Row Level Security, optional Storage later.
- Map: Leaflet + OpenStreetMap tiles with visible attribution and modest use.
- Place search/geocoding: Photon (OpenStreetMap data) for search-as-you-type suggestions within its public fair-use limits; Nominatim only on submit if needed, never autocomplete. Cache chosen coordinates in the database. Manual pin-drop/drag remains available always. Coordinates are stored internally and are not something users must type.
- Code: GitHub.
- Mobile later: Capacitor wrapper around the same app; app-store fees are outside the free MVP.

Known free-tier caveats: Supabase Free projects can pause after inactivity and have no automatic backups, so export/backup is required. OpenStreetMap/Nominatim public services have fair-use limits and no SLA.

## 4. Accounts and login

Offer all three login methods:

1. Continue with Google.
2. Email magic link.
3. Email/username + password, with forgot-password.

Rules:

- Email is the account identifier and recovery channel.
- Username is a unique public handle used for friend search, e.g. `@akshat0428`.
- The same verified email should map to one account across login methods, not duplicate accounts.
- After first login, onboarding asks for username, display name and home city. Avatar is optional.
- No phone OTP in the MVP.
- Passwords are handled by Supabase Auth; the app never stores raw passwords.

## 5. Friends model

- Friendship is mutual: request → accept → both users see each other's friend-visible recommendations.
- Add friends by exact username search or personal invite link/QR.
- Screens/states: friends list, incoming requests, outgoing requests, add friend, remove friend, block user.
- No followers, following, public profiles, public feed or public discovery in the MVP.
- Removing or blocking a friend immediately removes their recommendations from the personalised map.
- Friend search must not expose email addresses or phone numbers.
- Invite links identify the inviter and create a friend request after sign-in; they do not join a shared group.

Example: Akshat is friends with Meera; Meera is friends with Kabir; Akshat is not friends with Kabir. Akshat sees Meera's recs, not Kabir's. Meera sees both Akshat's and Kabir's.

## 6. Personalised map and privacy

- A user's map contains:
  - their own places/recommendations, including private ones;
  - friend-visible recommendations from accepted friends only.
- Strangers, pending requests, removed friends and blocked users contribute nothing to the map.
- Each recommendation/entry has visibility: `friends` by default, or `private`.
- No `public` visibility in the MVP.
- Privacy must be enforced server-side with Supabase Row Level Security, not only by hiding pins in the UI.
- If multiple visible friends recommend the same place, show one pin with each visible friend's take. Hidden users' takes must not leak through counts, averages or place details.

## 7. Places and recommendations

Separate the place from each person's take on it.

Place fields:

- name
- latitude/longitude pin
- city, state/region, country, area/locality
- cuisine/tags
- price level
- source link (optional, e.g. Instagram/Google Maps/Zomato link pasted by the user)
- created by, created/updated timestamps

Per-user recommendation/entry fields:

- status: `want_to_visit` or `visited`
- rating: integer 1–10 in the MVP, no decimals
- must-order / what to try
- notes
- visibility: `friends` or `private`
- created/updated timestamps

MVP behaviours:

- Add a place in whichever way is easiest:
  1. Search by place name/address/area and pick a suggestion; the map flies there and drops a draft pin.
  2. Paste a Google Maps link or shared location text; the app extracts the place/coords when present in the link and drops a draft pin for confirmation.
  3. Tap/click the interactive map to drop a pin.
  4. Use “Near me” when physically at/near the place.
  5. Type an address/area and search on submit as a fallback.
- The draft pin is always draggable, and the user confirms the exact spot before saving. Reverse-geocoded area/city is prefilled when available and remains editable.
- Users never need to enter raw coordinates. Coordinates are an internal storage detail; an optional advanced paste-coords field may exist but is not part of the normal flow.
- Search quality caveat: free OpenStreetMap search will not match Google Maps for every small stall/new outlet in India, so manual pin-drop and Google-link paste are essential fallbacks, not extras.
- Add, edit and delete your own recommendation. Editing shared place facts needs a simple ownership/moderation rule; do not let one user silently rewrite another user's take.
- Search/filter visible places by text, city, status, cuisine/tag and friend.
- City shortcuts for Delhi, Noida and Gurgaon at launch; city filters derive from data so new cities appear naturally.
- Near-me/geolocation button with permission.
- Directions link out to a maps app; no paid directions API.
- Export/import JSON backup.

Later, not MVP: photos, comments, likes, DMs, lists/collections, Beli-style ranking, taste-match score, activity feed, creators, reservations, delivery, ads, public discovery.

## 8. Screens

Bottom/top navigation: Map, List, Friends, Profile.

- Map: full-screen map, city shortcuts, search/filters, pins, add-place flow, place detail sheet.
- List: visible places as cards/list, same filters, sort by recent/rating/distance where feasible.
- Friends: friends, requests, add by username, invite link/QR, remove/block.
- Profile: username/display name/home city, my counts, export/import, logout, account settings.
- Auth: login/signup with Google, magic link and email/username + password; forgot password; onboarding.

Design: mobile-first, works well on desktop, installable PWA, clear empty states for “no friends yet” and “no pins in this area yet”.

## 9. Data model outline

- `profiles`: id, username (unique), display_name, avatar_url, home_city, created_at.
- `friendships`: requester_id, addressee_id, status (`pending`, `accepted`, `blocked`), created_at, updated_at; prevent self-friendship and duplicate/reverse duplicates.
- `friend_invites`: inviter_id, code/token, expiry, created_at.
- `places`: id, name, lat, lng, city, state, country, area, cuisine/tags, price_level, source_url, created_by, timestamps.
- `place_entries`: id, place_id, user_id, status, rating, must_order, notes, visibility, timestamps; unique per user+place.

Indexes: username, friendship user/status pairs, place city/state/country, lat/lng bounding-box queries, entry user/place/visibility, created_at.

Scale path: viewport/bounding-box loading, marker clustering, pagination for lists, canonical-place deduplication, rate limits and moderation/reporting before public growth.

## 10. Build phases after Akshat says go

1. Accounts setup: GitHub repo, Supabase project, Cloudflare Pages project, Google OAuth configuration. Akshat personally creates/authorises accounts; Muse provides exact steps.
2. Phase A: auth (all three methods), onboarding/profile, friends/requests/invites, RLS tests.
3. Phase B: places/entries, personalised map/list, filters, add/edit/delete, export/import.
4. Phase C: PWA polish, deploy to Cloudflare Pages, private beta with 5–10 friends and ~20 real Delhi NCR places.
5. Phase D only if beta works: more cities, lists/feed/ranking, photos, Capacitor mobile apps.

## 11. MVP success test

The MVP works if Akshat and a few friends can, without help:

- sign up using any of the three login methods;
- add each other as friends;
- add real food pins in Delhi/Noida/Gurgaon;
- see only their own + accepted friends' recommendations;
- use it on phone and PC;
- answer “where should we eat near here?” faster than scrolling WhatsApp/Instagram saves.

## 12. Decisions deferred by Akshat

- Final app name: later; use a working name until then.
- Photos: later, not MVP.
- Beta friends: Akshat will invite them himself from the invite link after v1 is done; no need to choose the beta group now.

## 13. Open decision before building

- Whether a place added by one friend can be edited by another friend. Recommendation: users edit only their own take; place-fact edits are owner-only in MVP.
