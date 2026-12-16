// Client-side meet actions: create, respond, start, arrive.
import { supabase } from "../../lib/supabase";

export async function createMeet(groupId: string, startedBy: string, windowMinutes: number) {
  const deadline = new Date(Date.now() + windowMinutes * 60_000).toISOString();
  const { data, error } = await supabase
    .from("meets")
    .insert({ group_id: groupId, started_by: startedBy, deadline_at: deadline })
    .select()
    .single();
  if (error) throw error;

  // Kick off resolution + push in the background.
  void supabase.functions.invoke("resolve-meet", { body: { meet_id: data.id } });
  void supabase.functions.invoke("push-meet", { body: { meet_id: data.id } });
  return data;
}

export async function respond(meetId: string, userId: string, response: "yes" | "no") {
  const { error } = await supabase
    .from("meet_attendees")
    .update({
      response,
      accepted_at: response === "yes" ? new Date().toISOString() : null,
    })
    .eq("meet_id", meetId)
    .eq("user_id", userId);
  if (error) throw error;
}

export async function startMeet(meetId: string) {
  const { error } = await supabase
    .from("meets")
    .update({ status: "active" })
    .eq("id", meetId)
    .eq("status", "confirmed");
  if (error) throw error;
}

export async function reportArrival(
  meetId: string,
  lat: number,
  lng: number,
  stats?: {
    avg_speed_mph: number;
    max_speed_mph: number;
    stop_count: number;
    elevation_gain_m: number;
    distance_m: number;
    duration_s: number;
  }
) {
  const { data, error } = await supabase.functions.invoke("arrival", {
    body: { meet_id: meetId, lat, lng, stats },
  });
  if (error) throw error;
  return data;
}

export async function fetchRouteVariants(meetId: string, originLat: number, originLng: number) {
  const { data, error } = await supabase.functions.invoke("route-variants", {
    body: { meet_id: meetId, origin_lat: originLat, origin_lng: originLng },
  });
  if (error) throw error;
  return data?.variants ?? [];
}