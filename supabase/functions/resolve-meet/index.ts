// Edge Function: resolve due meets, then snap each confirmed destination to
// the nearest safe public venue (cached per ~1km grid cell).
// Called by pg_cron (service role) or directly by authenticated users.

import { createClient } from "npm:@supabase/supabase-js@2";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

const VENUE_TYPES = ["parking", "rest_area"];

function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number) {
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
      Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function findVenue(lat: number, lng: number) {
  const cell = `${lat.toFixed(1)}:${lng.toFixed(1)}`;
  const { data: cached } = await supabase
    .from("venues")
    .select("*")
    .eq("cache_cell", cell)
    .gte("cached_at", new Date(Date.now() - 6 * 3600_000).toISOString());

  if (cached && cached.length > 0) {
    return cached.sort(
      (a, b) =>
        distanceKm(lat, lng, a.lat, a.lng) - distanceKm(lat, lng, b.lat, b.lng)
    )[0];
  }

  // Google Places API (New) Nearby Search (whitelisted types only).
  const key = Deno.env.get("GOOGLE_PLACES_API_KEY");
  const candidates: Array<{ id: string; name: string; type: string; lat: number; lng: number }> = [];

  for (const type of VENUE_TYPES) {
    if (!key) break;
    const res = await fetch("https://places.googleapis.com/v1/places:searchNearby", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask": "places.id,places.displayName,places.location",
      },
      body: JSON.stringify({
        includedTypes: [type],
        maxResultCount: 20,
        locationRestriction: {
          circle: { center: { latitude: lat, longitude: lng }, radius: 5000 },
        },
      }),
    });
    const json = await res.json();
    for (const p of json.places ?? []) {
      candidates.push({
        id: p.id,
        name: p.displayName?.text ?? "Venue",
        type,
        lat: p.location.latitude,
        lng: p.location.longitude,
      });
    }
  }

  if (candidates.length === 0) return null;

  const nearest = candidates.sort(
    (a, b) => distanceKm(lat, lng, a.lat, a.lng) - distanceKm(lat, lng, b.lat, b.lng)
  )[0];

  await supabase.from("venues").upsert({
    provider_place_id: nearest.id,
    name: nearest.name,
    type: nearest.type,
    lat: nearest.lat,
    lng: nearest.lng,
    cache_cell: cell,
  });

  return nearest;
}

async function snapMeet(meetId: string) {
  const { data: meet } = await supabase
    .from("meets")
    .select("id, status, destination_lat, destination_lng")
    .eq("id", meetId)
    .single();

  if (!meet || meet.status !== "confirmed" || !meet.destination_lat) return;
  if (meet.venue_id) return; // already snapped

  const venue = await findVenue(meet.destination_lat, meet.destination_lng);
  if (venue) {
    await supabase.from("meets").update({ venue_id: venue.id }).eq("id", meetId);
  } else {
    await supabase
      .from("meets")
      .update({
        status: "cancelled",
        cancel_reason: "no_venue",
        resolved_at: new Date().toISOString(),
      })
      .eq("id", meetId);
  }
}

Deno.serve(async (req) => {
  try {
    const { meet_id } = await req.json().catch(() => ({}));

    if (!meet_id) {
      // Cron mode: resolve every due meet, then snap each confirmed one.
      const { error: sweepErr } = await supabase.rpc("resolve_due_meets");
      if (sweepErr) throw sweepErr;

      const { data: due } = await supabase
        .from("meets")
        .select("id")
        .eq("status", "awaiting_accept");

      // resolve_due_meets already flipped anything it could resolve; anything
      // still awaiting_accept past its deadline gets a final pass below.
      for (const m of due ?? []) {
        await snapMeet(m.id);
      }
      return Response.json({ ok: true });
    }

    await supabase.rpc("resolve_meet", { p_meet_id: meet_id, p_actor: null });
    await snapMeet(meet_id);
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ error: String(e) }, { status: 500 });
  }
});