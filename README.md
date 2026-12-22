# Delhi NCR Food Map

I built this because my best food recommendations were scattered across Instagram saves, Google Maps lists, screenshots and WhatsApp chats — and the recommendations I actually trust usually come from my friends, not from a public rating.

Delhi NCR Food Map is a personalised, food-only map. I see my own recommendations plus recommendations from friends I have added and accepted. There is no public feed, no stranger reviews and no algorithm deciding what I should eat.

I am starting with Delhi, Noida and Gurgaon, but I designed the data model so I can expand to other cities without rebuilding the app.

> **Current status:** v1 is built and my Supabase database is set up. I am finishing deployment and live testing before inviting friends.

## Why I built it

When I am deciding where to eat, I usually want to know:

- Which of my friends has actually been here?
- What did they order?
- How would they rate it out of 10?
- Is it worth travelling across the city for?
- What nearby places have I saved but not visited yet?

That is the problem I am trying to solve. The most useful field in the app is not just the rating — it is **must-order**.

## What it does

- Interactive map with Delhi, Noida and Gurgaon shortcuts
- My recommendations plus accepted friends’ recommendations only
- Private recommendations that only I can see
- Want-to-visit and visited states
- Integer ratings from **1 to 10**
- Must-order dishes, notes, cuisine/tags, price level and source links
- Filters by city, cuisine/tag, price, status and friend
- Sort by recent, rating or distance
- Add a place from one box: search the restaurant or paste a Google Maps link and I pin it for you
- Draggable pins so I can place small stalls and new outlets accurately
- Mutual friends through username search or invite links
- Friend requests, remove and block controls
- Google login, email magic link and email/username + password
- Installable PWA for phone and desktop
- JSON export/import backup

## How the friend map works

Friendship is mutual. If I am friends with Meera and Meera is friends with Kabir, but Kabir and I are not friends, I see Meera’s recommendations and not Kabir’s. Meera sees both of ours.

Removing or blocking someone immediately removes their recommendations from my map.

I enforced this in the database with Supabase Row Level Security instead of only hiding pins in the frontend. That matters because privacy should still hold if someone queries the API directly.

## Tech stack

| Layer | What I used | Why |
|---|---|---|
| Frontend | React, TypeScript and Vite | Fast development and a clean component structure |
| App format | PWA | Works in the browser and can be added to a phone home screen |
| Map | Leaflet and OpenStreetMap | Interactive maps without a paid maps API |
| Place search | Photon | Search-as-you-type using OpenStreetMap data |
| Database and auth | Supabase Postgres and Auth | Relational data, authentication and Row Level Security |
| Hosting | Cloudflare Workers + static assets | Free hosting, plus my Google-link resolver endpoint |
| Code | GitHub | Version control and deployment source |

I deliberately kept the MVP on free resources. That forced some useful trade-offs: no Google Places API, no paid domain, no phone OTP and no paid AI recommendations.

## Design decisions

### Places and recommendations are separate

A restaurant is one `place`, but each person has their own `place_entry` for it. That lets my friends and I rate the same place differently, recommend different dishes and keep our own notes without overwriting each other.

### I do not want users typing coordinates

Coordinates are stored internally, but adding a place should feel natural. I use one box to search for the restaurant or paste a Google Maps link; a small Cloudflare Worker resolves Google links that do not carry coordinates in the URL itself, then drops the pin for me. After that I only fill in the essentials — visited/want-to-visit, rating, price, who sees it and must-order. Cuisine, tags and notes are optional and collapsed, and city/area are filled in automatically.

Free OpenStreetMap search is not as complete as Google for every small or newly opened outlet in India, so manual pin-drop and Google-link paste are core flows, not fallbacks I added at the end.

### No public discovery in v1

I am not trying to build another Zomato. The value is trust: recommendations from people whose taste I know. Comments, likes, creators, ads, delivery and reservations would distract from that, so I left them out.

## Run it locally

```bash
npm install
npm run dev
```

Without Supabase environment variables, the app runs in demo mode with clearly labelled sample friends and places stored in `localStorage`.

```bash
npm test
npm run build
npm run preview
```

## Connect Supabase

1. Create a free Supabase project.
2. Run [`supabase/schema.sql`](supabase/schema.sql) in the SQL Editor.
3. Configure the site and redirect URLs under **Authentication → URL Configuration**.
4. Enable the Email provider.
5. Configure Google OAuth if I want Google login enabled.
6. Deploy the username-login Edge Function:

```bash
supabase functions deploy username-login --no-verify-jwt
```

7. Copy `.env.example` to `.env` and add my public Supabase URL and publishable/anon key.

```env
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
```

I never put the Supabase service-role or secret key in the browser app.

## Deploy

I deploy on Cloudflare with Wrangler (`wrangler.jsonc` serves the built app and routes `/api/*` to my Worker):

- Build command: `npm run build`
- Output directory: `dist`
- Environment variables: `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`

After deployment, I add the production `workers.dev` URL to Supabase Auth redirect URLs.

## Project structure

```text
src/
  App.tsx              Map shell, tabs, filters and auth state
  panels.tsx           Place list, place detail, Friends and Profile
  forms.tsx            Add-place, auth, onboarding and install help
  geo.ts               Google-link parsing, Photon search and rating rules
  visibility.ts        Personalised-map visibility rules
  stateMigration.ts    Older backup migration
  sampleData.ts        Labelled demo friends and places
  supabaseService.ts   Auth, live data and friend actions
  types.ts             Shared data model

supabase/
  schema.sql                       Tables, indexes, RLS policies and RPCs
  functions/username-login/        Server-side username login and reset

docs/
  ARCHITECTURE.md      Architecture and privacy notes

tests/                 Tests for parsing, ratings, visibility and migration
```

More detail:

- [Product spec](SPEC.md)
- [Architecture notes](docs/ARCHITECTURE.md)

## What I still need to finish

- Deploy the production build
- Finish Google OAuth configuration
- Test all three login methods with real accounts
- Test friend visibility with at least three users
- Invite my first group of friends
- Add real places and see where the add-place flow feels slow

## Roadmap

After the first version works for my friends, I want to explore:

- Photos
- Lists and collections
- More cities
- Better place deduplication
- Taste-match between friends
- Activity from friends
- Android/iOS wrapper with Capacitor

The name is still a working title. For now, I care more about whether the map helps us decide where to eat.
