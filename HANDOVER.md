# MeetUp — Handover / Session Context

Read this first when continuing work. Updated 2026-12-16.

## What MeetUp is

Legal "street race" social meetup app. Friends in a group → anyone starts a
"meet" → N-minute accept countdown → app picks a safe public venue (parking
lot / rest area) at the centroid of accepted users → route variants
(fastest / fewest lights / fewest turns) → first to arrive wins → trip stats
(avg/max speed, stops <5 mph, elevation gain, distance). Speed is displayed
only (red gauge > limit +10%), never penalized. Dark neon NFS-style visuals.

## Repo & infrastructure (all live)

- **GitHub:** https://github.com/Alex-Braham0/MeetUp (branch `master`, everything pushed; credential manager works; occasional transient `SEC_E_UNTRUSTED_ROOT` push errors — just retry).
- **Supabase project:** `xpdjxlqonwghewqcqbxj` (https://supabase.com/dashboard/project/xpdjxlqonwghewqcqbxj). MCP server `supabase` is configured in `.mcp.json` and authenticated — use its tools for DB/functions/logs.
- **Database:** migrations `0001_init` (schema, RLS, triggers, resolve logic) + `0002_cron` (pg_cron) + `0003_revoke_function_executes` applied. Verified: 9 tables, RLS on all, 19 policies, realtime on 3 tables, cron jobs live, security advisor clean (0 issues).
- **Edge Functions (all deployed, ACTIVE):** `resolve-meet` (v2, verify_jwt=false, uses Places API **New** at `places.googleapis.com/v1/places:searchNearby`), `route-variants` (JWT + group check), `arrival` (JWT + 500 m tolerance + stats upsert), `push-meet` (JWT + group check, Expo Push API).
- **Secrets:** `MAPBOX_TOKEN` and `GOOGLE_PLACES_API_KEY` set by the user via dashboard → both verified working (Mapbox directions OK; Google key works with Places API New, NOT legacy Nearby Search).
- **EAS:** project `@alexbraham0/meetup` (id f7be5cca-8f2f-496c-b51e-c84639481903), Android package `com.alexbraham0.meetup`, cloud keystore. Development build completed and installed on user's phone.

## Local files

- `mobile/.env` — gitignored, holds `EXPO_PUBLIC_SUPABASE_URL` + publishable key (`sb_publishable_...`). Do not commit keys.
- `mobile/` — Expo SDK 58, RN 0.88, expo-router, react pinned **19.3.1** (matches react-dom 19.3.1; lockfile regenerated cleanly, `npm ci` verified — EAS build passed this point).
- Routes: `app/login.tsx`, `app/map.tsx` (home), `app/groups.tsx`, `app/group/[id].tsx`, `app/meet/[id].tsx`. Features in `mobile/src/features/{auth,groups,meet}`, libs in `mobile/src/lib`.
- `.agents/`, `.claude/`, `skills-lock.json` are gitignored agent tooling — never add to builds.

## Current state / what was in progress

**Testing on the real phone — IN PROGRESS, blocked on connection:**
- User installed the dev-build APK on their phone. Scanned the LAN QR; app shows a **gray screen**; "fetch development servers" returns nothing → phone can't reach the dev server (firewall/LAN, or server not running).
- Next step: user runs `npx expo start --tunnel` in `mobile/` and scans the tunnel QR. If gray screen persists after a successful connect, it's a boot-time JS error — check `expo start` terminal output and fix.
- Full test plan: two phones (second device/tablet, separate account) → create group → share invite code → join → start meet → accept within countdown → venue snap + routes → arrival geofence (200 m) → winner + stats.
- Mock GPS for testing: Android emulator mock locations, or dev settings "Mock location" — real drive test later for geofence.

**Known gaps / follow-ups (not started):**
1. Speed gauge shows `limitMph={0}` — never turns red. Wire posted limits from Mapbox (`mapbox/driving` response per-leg `max_speed`) into route-variants response and the client gauge. (User asked for red-above-+10% display.)
2. `meet/[id].tsx` has leftover unused `over` variable removed already; `attendees` usernames show as user-id slices — join `profiles` for display names (cosmetic).
3. `push-meet` sends to all members including the starter — fine, but iOS time-sensitive interruption level not set in Expo payload (`_contentAvailable` is there; consider `interruptionLevel: "time-sensitive"` via `推送` headers or `priority`).
4. Name "MeetUp" collides with existing brands — user aware, renaming optional.
5. Open discovery, chat, payments — explicitly out of scope v1.

**User preferences:**
- Speed = display only, no game mechanics (explicit instruction).
- Safety-first: venues hard-whitelisted (`parking`, `rest_area` only).
- Wants no charges: advised user to set Mapbox token monthly cap + Google Places daily quota cap (user hasn't confirmed doing this).
- Communicates via pasting terminal output; comfortable running commands themselves with `!` prefix or own terminal.

## Verification commands

- `cd mobile && npx tsc --noEmit` (passes), `npx expo lint` (passes), `npx expo-doctor` (20/20).
- Supabase: use MCP tools (`execute_sql`, `list_edge_functions`, `get_issues`, `query_logs`).
- Functions smoke: `curl -X POST https://xpdjxlqonwghewqcqbxj.supabase.co/functions/v1/resolve-meet -d '{}'` → `{"ok":true}`.
- Plan file: `C:\Users\might\.claude-local\plans\i-have-an-idea-wild-catmull.md` (original approved plan).

## First actions for the new session

1. Ask the user whether the tunnel QR connected and whether the app shows the login screen.
2. If gray screen persists → get `expo start --tunnel` terminal output, debug boot error.
3. Once app boots: walk the two-phone meet test; fix whatever breaks (expect issues in realtime sync, push delivery, venue snap).
4. Then optionally: wire speed limits into the gauge (gap #1 above).