// Realtime sync for a meet: one Supabase channel per group.
// - postgres_changes on meets/meet_attendees (authoritative state)
// - broadcast for ephemeral location pings (2-5 s throttle)
// Clients reconcile optimistically against DB state.

import { useEffect, useRef, useState } from "react";
import { supabase } from "../../lib/supabase";
import type { RealtimeChannel } from "@supabase/supabase-js";

export type MeetRow = {
  id: string;
  group_id: string;
  started_by: string;
  status: "awaiting_accept" | "confirmed" | "cancelled" | "active" | "completed";
  deadline_at: string;
  destination_lat: number | null;
  destination_lng: number | null;
  venue_id: string | null;
  winner_id: string | null;
  accepted_count: number;
  cancel_reason: string | null;
  route_variants: unknown;
};

export type AttendeeRow = {
  meet_id: string;
  user_id: string;
  response: "pending" | "yes" | "no";
  accepted_at: string | null;
  arrived_at: string | null;
  route_choice: string | null;
  is_winner: boolean;
};

export type LocationPing = {
  user_id: string;
  lat: number;
  lng: number;
  speed_mph: number;
  ts: number;
};

export function useMeetSync(groupId: string | null, meetId: string | null) {
  const [meet, setMeet] = useState<MeetRow | null>(null);
  const [attendees, setAttendees] = useState<AttendeeRow[]>([]);
  const [pings, setPings] = useState<Map<string, LocationPing>>(new Map());
  const channelRef = useRef<RealtimeChannel | null>(null);

  useEffect(() => {
    if (!groupId || !meetId) return;

    const channel = supabase.channel(`group:${groupId}`);

    channel
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "meets", filter: `id=eq.${meetId}` },
        (payload) => {
          if (payload.new) setMeet(payload.new as MeetRow);
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "meet_attendees", filter: `meet_id=eq.${meetId}` },
        (payload) => {
          if (payload.new) {
            const row = payload.new as AttendeeRow;
            setAttendees((prev) => {
              const next = prev.filter((a) => a.user_id !== row.user_id);
              next.push(row);
              return next;
            });
          }
        }
      )
      .on("broadcast", { event: "location" }, (payload) => {
        const ping = payload.payload as LocationPing;
        setPings((prev) => {
          const next = new Map(prev);
          next.set(ping.user_id, ping);
          return next;
        });
      })
      .subscribe();

    channelRef.current = channel;

    return () => {
      channelRef.current = null;
      supabase.removeChannel(channel);
    };
  }, [groupId, meetId]);

  const broadcastLocation = (ping: LocationPing) => {
    channelRef.current?.send({
      type: "broadcast",
      event: "location",
      payload: ping,
    });
  };

  return { meet, attendees, pings, broadcastLocation };
}