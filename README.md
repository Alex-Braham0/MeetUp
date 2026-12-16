# MeetUp

Legal "street race" social meetup app. Friends in a group; anyone can start a
"meet" with an N-minute accept window; the app picks a safe public venue at the
centroid of accepted users; route variants (fastest / fewest lights / fewest
turns); first to arrive wins. Speed is displayed (red gauge above limit +10%),
never penalized. Dark neon "underground" visual vibe.

## Layout

```
mobile/            Expo + React Native app (TypeScript, expo-router)
  app/             Routes: login, map (home), groups, group/[id], meet/[id]
  src/lib/         supabase client, theme, geo, speed, stats, venue, push
  src/features/    auth, groups, meet (sync, telemetry, actions, map, gauge)
supabase/
  migrations/      0001_init.sql — schema, RLS, triggers, resolve logic, cron
  functions/       resolve-meet, route-variants, arrival, push-meet
```

## Setup

1. **Supabase**: create a project, run `supabase/migrations/0001_init.sql`
   (or `supabase db push`), enable `pg_cron` and `pg_net` if prompted.
2. **Secrets**: `supabase secrets set MAPBOX_TOKEN=... GOOGLE_PLACES_API_KEY=...`
3. **Mobile**: copy `mobile/.env.example` to `mobile/.env` and fill in
   `EXPO_PUBLIC_SUPABASE_URL` / `EXPO_PUBLIC_SUPABASE_ANON_KEY`.
4. `cd mobile && npm install && npx expo start`

> Expo Go won't include `react-native-maps` / `expo-location` native modules —
> use a development build (`npx expo run:ios|android` or `eas build --profile
> development`).

## How a meet flows

1. Member starts a meet → row inserted → trigger pre-creates attendees →
   `resolve-meet` + `push-meet` fire in background.
2. Everyone gets a push; accept window counts down (default 3 min).
3. Cron (`resolve-due-meets`) resolves when deadline passes or all answered:
   centroid of accepted users → snapped to nearest whitelisted venue
   (`parking`, `rest_area`) via Google Places (cached per ~1 km cell).
4. Confirmed → live map with route variants from Mapbox Directions
   (`alternatives=true`; signals/turns counted server-side).
5. Geofence (~200 m) triggers arrival → `arrival` Edge Function records
   `arrived_at` (first arrival wins; meet completes when all arrived or a
   5-minute grace passes). Client posts trip stats (avg/max speed, stops
   <5 mph, elevation gain, distance) computed from telemetry samples.

## Safety guardrails

- Venues are hard-whitelisted public types only; no street/residential meetups.
- Speed is display-only: gauge turns red above limit × 1.10, no penalties,
  no leaderboards, nothing persisted for scoring.
- Location sharing is opt-in per user; RLS confines data to group members.
- Out of scope: open discovery, chat, payments, background geofencing.