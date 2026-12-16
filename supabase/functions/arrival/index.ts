// Edge Function: record arrival + write trip stats for a completed meet.
// Body: { meet_id, lat, lng, speed_mph?, elevation_m?, ts? }

import { createClient } from "npm:@supabase/supabase-js@2";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

Deno.serve(async (req) => {
  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const { data: userData, error: userErr } = await supabase.auth.getUser(
      authHeader.replace("Bearer ", "")
    );
    if (userErr || !userData.user) {
      return Response.json({ error: "unauthorized" }, { status: 401 });
    }
    const userId = userData.user.id;

    const { meet_id, lat, lng, stats } = await req.json().catch(() => ({}));
    if (!meet_id || lat == null || lng == null) {
      return Response.json({ error: "meet_id, lat, lng required" }, { status: 400 });
    }

    // Anti-cheat: arrival must be within 500 m of the user's last known ping.
    const { data: loc } = await supabase
      .from("member_locations")
      .select("lat, lng")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (loc) {
      const d = Math.hypot((lat - loc.lat) * 111320, (lng - loc.lng) * 111320 * Math.cos(lat * Math.PI / 180));
      if (d > 500) {
        return Response.json({ error: "arrival outside tolerance" }, { status: 400 });
      }
    }

    const { data: result, error: rpcErr } = await supabase.rpc("record_arrival", {
      p_meet_id: meet_id,
      p_user_id: userId,
    });
    if (rpcErr) throw rpcErr;

    // Store client-computed trip stats (cosmetic, never affects win/loss).
    if (stats && typeof stats === "object") {
      await supabase.from("meet_stats").upsert({
        meet_id,
        user_id: userId,
        avg_speed_mph: stats.avg_speed_mph ?? null,
        max_speed_mph: stats.max_speed_mph ?? null,
        stop_count: stats.stop_count ?? null,
        elevation_gain_m: stats.elevation_gain_m ?? null,
        distance_m: stats.distance_m ?? null,
        duration_s: stats.duration_s ?? null,
      });
    }

    return Response.json(result);
  } catch (e) {
    return Response.json({ error: String(e) }, { status: 500 });
  }
});