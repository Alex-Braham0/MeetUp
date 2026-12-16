// Edge Function: Mapbox Directions with alternatives; count traffic signals
// and turns per route, label them fastest / fewest lights / fewest turns.

import { createClient } from "npm:@supabase/supabase-js@2";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

type RouteVariant = {
  label: "fastest" | "fewest_lights" | "fewest_turns";
  distance_m: number;
  duration_s: number;
  lights: number;
  turns: number;
  geometry: string;
};

function countSignals(route: any): number {
  let n = 0;
  for (const leg of route.legs ?? []) {
    for (const step of leg.steps ?? []) {
      for (const inter of step.intersections ?? []) {
        if (inter.traffic_signal) n++;
      }
    }
  }
  return n;
}

function countTurns(route: any): number {
  let n = 0;
  for (const leg of route.legs ?? []) {
    for (const step of leg.steps ?? []) {
      const t = step.maneuver?.type;
      if (t && t !== "straight" && t !== "depart" && t !== "arrive") n++;
    }
  }
  return n;
}

Deno.serve(async (req) => {
  try {
    // Authenticate the caller with their JWT.
    const authHeader = req.headers.get("Authorization") ?? "";
    const { data: userData, error: userErr } = await supabase.auth.getUser(
      authHeader.replace("Bearer ", "")
    );
    if (userErr || !userData.user) {
      return Response.json({ error: "unauthorized" }, { status: 401 });
    }
    const userId = userData.user.id;

    const body = await req.json().catch(() => ({}));
    const { meet_id } = body;

    const { data: meet } = await supabase
      .from("meets")
      .select("id, group_id, destination_lat, destination_lng, status")
      .eq("id", meet_id)
      .single();

    if (!meet || !meet.destination_lat) {
      return Response.json({ error: "meet not found or not resolved" }, { status: 404 });
    }

    // Caller must be a member of the meet's group.
    const { data: membership } = await supabase
      .from("group_members")
      .select("user_id")
      .eq("group_id", meet.group_id)
      .eq("user_id", userId)
      .maybeSingle();
    if (!membership) {
      return Response.json({ error: "forbidden" }, { status: 403 });
    }

    const token = Deno.env.get("MAPBOX_TOKEN");
    if (!token) {
      return Response.json({ error: "MAPBOX_TOKEN not configured" }, { status: 500 });
    }

    // Origin = caller's current location (passed in request).
    const originLat = body.origin_lat;
    const originLng = body.origin_lng;

    if (!originLat || !originLng) {
      return Response.json({ error: "origin_lat/origin_lng required" }, { status: 400 });
    }

    const url = new URL(
      `https://api.mapbox.com/directions/v5/mapbox/driving/${originLng},${originLat};${meet.destination_lng},${meet.destination_lat}`
    );
    url.searchParams.set("alternatives", "true");
    url.searchParams.set("geometries", "polyline6");
    url.searchParams.set("overview", "full");
    url.searchParams.set("access_token", token);

    const res = await fetch(url);
    const json = await res.json();

    const routes: Array<any> = json.routes ?? [];
    if (routes.length === 0) {
      return Response.json({ error: "no routes returned" }, { status: 404 });
    }

    const variants: RouteVariant[] = routes.map((r) => ({
      label: "fastest",
      distance_m: r.distance,
      duration_s: r.duration,
      lights: countSignals(r),
      turns: countTurns(r),
      geometry: r.geometry,
    }));

    // Label: index 0 is fastest (Mapbox orders by recommendation rank).
    // Then label the alternative with fewest lights and fewest turns.
    if (variants.length >= 2) {
      const others = variants.slice(1);
      const fewestLights = others.reduce((a, b) => (a.lights <= b.lights ? a : b));
      const fewestTurns = others.reduce((a, b) => (a.turns <= b.turns ? a : b));
      fewestLights.label = "fewest_lights";
      fewestTurns.label = "fewest_turns";
    }

    // Attach each variant to the calling user so realtime clients can pick
    // "their" route without exposing everyone's to each other.
    await supabase
      .from("meet_attendees")
      .update({ route_choice: JSON.stringify(variants) })
      .eq("meet_id", meet_id)
      .eq("user_id", userId);

    return Response.json({ variants });
  } catch (e) {
    return Response.json({ error: String(e) }, { status: 500 });
  }
});