import { useEffect, useRef, useState } from "react";
import { View, Text, Pressable, Alert } from "react-native";
import { useLocalSearchParams } from "expo-router";
import * as Location from "expo-location";
import { supabase } from "../../src/lib/supabase";
import { useMeetSync, type LocationPing } from "../../src/features/meet/useMeetSync";
import { respond, startMeet, reportArrival, fetchRouteVariants } from "../../src/features/meet/actions";
import { createTelemetryRecorder, type TelemetryRecorder } from "../../src/features/meet/telemetry";
import { SpeedGauge } from "../../src/features/meet/SpeedGauge";
import { MapViewLive, type RouteVariant } from "../../src/features/meet/MapView";
import { distanceMeters } from "../../src/lib/geo";
import { msToMph } from "../../src/lib/speed";
import { colors, spacing, radius } from "../../src/lib/theme";

const GEOFENCE_M = 200;

export default function MeetScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [userId, setUserId] = useState<string | null>(null);
  const [myLoc, setMyLoc] = useState<{ lat: number; lng: number; speed: number; ts: number } | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [variants, setVariants] = useState<RouteVariant[]>([]);
  const [selectedVariant, setSelectedVariant] = useState(0);
  const recorderRef = useRef<TelemetryRecorder | null>(null);
  const arrivedRef = useRef(false);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setUserId(data.user?.id ?? null));
  }, []);

  // Fetch the meet row directly (realtime only delivers changes, not initial state).
  const [meet, setMeet] = useState<any>(null);
  useEffect(() => {
    if (!id) return;
    const load = async () => {
      const { data } = await supabase.from("meets").select("*").eq("id", id).single();
      setMeet(data);
    };
    void load();
  }, [id]);

  const { attendees, pings, broadcastLocation } = useMeetSync(meet?.group_id ?? null, id);

  // Accept countdown.
  useEffect(() => {
    if (!meet?.deadline_at) return;
    const tick = () => {
      const left = Math.max(0, Math.round((new Date(meet.deadline_at).getTime() - Date.now()) / 1000));
      setSecondsLeft(left);
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [meet?.deadline_at]);

  // Location tracking while on this screen; broadcast pings + geofence check.
  useEffect(() => {
    if (!id || !userId) return;
    let sub: Location.LocationSubscription | null = null;
    (async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") return;

      const onLoc = async (loc: Location.LocationObject) => {
        const point = {
          lat: loc.coords.latitude,
          lng: loc.coords.longitude,
          speed: loc.coords.speed ?? 0,
          ts: Date.now(),
        };
        setMyLoc(point);

        broadcastLocation({
          user_id: userId,
          lat: point.lat,
          lng: point.lng,
          speed_mph: msToMph(point.speed),
          ts: point.ts,
        } as LocationPing);

        // Geofence: within 200 m of destination while meet is confirmed/active.
        if (meet?.destination_lat && (meet.status === "confirmed" || meet.status === "active")) {
          const d = distanceMeters(point.lat, point.lng, meet.destination_lat, meet.destination_lng);
          if (d <= GEOFENCE_M && !arrivedRef.current) {
            arrivedRef.current = true;
            recorderRef.current?.stop();
            try {
              const stats = recorderRef.current?.computeStats();
              await reportArrival(id, point.lat, point.lng, stats);
              Alert.alert("You're here!", "Arrival recorded. Waiting for the rest…");
            } catch (e: any) {
              arrivedRef.current = false;
              Alert.alert("Arrival failed", e.message ?? "Try again");
            }
          }
        }
      };

      sub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, timeInterval: 3000, distanceInterval: 5 },
        (loc) => void onLoc(loc)
      );
    })();
    return () => sub?.remove();
  }, [id, userId, meet?.status, meet?.destination_lat, meet?.destination_lng, broadcastLocation]);

  // Route variants once the meet is confirmed and we have a location.
  useEffect(() => {
    if (!id || !meet?.destination_lat || !myLoc) return;
    if (variants.length > 0) return;
    void fetchRouteVariants(id, myLoc.lat, myLoc.lng)
      .then((v) => setVariants(v as RouteVariant[]))
      .catch(() => {});
  }, [id, meet?.destination_lat, myLoc, variants.length]);

  // Telemetry during active meet.
  useEffect(() => {
    if (!id || !userId) return;
    if (meet?.status === "active" && !recorderRef.current) {
      recorderRef.current = createTelemetryRecorder(id, userId);
      recorderRef.current.start();
    }
    if (meet?.status === "completed" && recorderRef.current) {
      recorderRef.current.stop();
      recorderRef.current = null;
    }
  }, [id, userId, meet?.status]);

  const myAttendee = attendees.find((a) => a.user_id === userId);
  const allPings: LocationPing[] = [
    ...Array.from(pings.values()),
    ...(myLoc && userId
      ? [{ user_id: userId, lat: myLoc.lat, lng: myLoc.lng, speed_mph: msToMph(myLoc.speed), ts: myLoc.ts }]
      : []),
  ];

  const onRespond = async (r: "yes" | "no") => {
    if (!userId) return;
    try {
      await respond(id, userId, r);
    } catch (e: any) {
      Alert.alert("Error", e.message ?? "Could not respond");
    }
  };

  const onStart = async () => {
    try {
      await startMeet(id);
    } catch (e: any) {
      Alert.alert("Error", e.message ?? "Could not start");
    }
  };

  if (!meet) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, justifyContent: "center", alignItems: "center" }}>
        <Text style={{ color: colors.textDim }}>Loading meet…</Text>
      </View>
    );
  }

  if (meet.status === "completed") {
    return <CompletedView meet={meet} attendees={attendees} userId={userId} />;
  }

  if (meet.status === "cancelled") {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, justifyContent: "center", alignItems: "center", padding: spacing.lg }}>
        <Text style={{ color: colors.danger, fontSize: 20, fontWeight: "800", marginBottom: spacing.sm }}>Meet cancelled</Text>
        <Text style={{ color: colors.textDim }}>{meet.cancel_reason ?? "No reason given"}</Text>
      </View>
    );
  }

  if (meet.status === "awaiting_accept") {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, padding: spacing.lg, justifyContent: "center" }}>
        <Text style={{ color: colors.neon, fontSize: 28, fontWeight: "900", textAlign: "center" }}>
          {secondsLeft !== null ? `${secondsLeft}s` : "…"}
        </Text>
        <Text style={{ color: colors.textDim, textAlign: "center", marginBottom: spacing.lg }}>
          {attendees.filter((a) => a.response === "yes").length} accepted · waiting for everyone
        </Text>

        {myAttendee?.response === "pending" ? (
          <View style={{ flexDirection: "row", gap: spacing.sm }}>
            <Pressable onPress={() => onRespond("yes")} style={{ flex: 1, backgroundColor: colors.success, borderRadius: radius.md, padding: spacing.md, alignItems: "center" }}>
              <Text style={{ color: colors.bg, fontWeight: "900" }}>{"I'm in"}</Text>
            </Pressable>
            <Pressable onPress={() => onRespond("no")} style={{ flex: 1, backgroundColor: colors.surfaceAlt, borderRadius: radius.md, padding: spacing.md, alignItems: "center" }}>
              <Text style={{ color: colors.text, fontWeight: "700" }}>{"Can't"}</Text>
            </Pressable>
          </View>
        ) : (
          <Text style={{ color: colors.textDim, textAlign: "center" }}>
            You answered: {myAttendee?.response === "yes" ? "yes" : "no"}
          </Text>
        )}
      </View>
    );
  }

  // confirmed | active → live view
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, padding: spacing.lg }}>
      <Text style={{ color: colors.neon, fontSize: 20, fontWeight: "900" }}>
        {meet.status === "active" ? "Meet is live!" : "Meet confirmed"}
      </Text>
      <Text style={{ color: colors.textDim, marginBottom: spacing.md }}>
        Destination set · {attendees.filter((a) => a.response === "yes").length} racers · first to arrive wins
      </Text>

      <View style={{ backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.md, alignItems: "center" }}>
        {myLoc ? (
          <SpeedGauge speedMph={msToMph(myLoc.speed)} limitMph={0} />
        ) : (
          <Text style={{ color: colors.textDim }}>Locating…</Text>
        )}
      </View>

      <View style={{ height: 280, borderRadius: radius.md, overflow: "hidden", marginBottom: spacing.md }}>
        <MapViewLive
          destination={meet.destination_lat ? { lat: meet.destination_lat, lng: meet.destination_lng } : null}
          pings={allPings}
          variants={variants}
          selected={selectedVariant}
          onSelect={setSelectedVariant}
        />
      </View>

      {meet.status === "confirmed" && (
        <Pressable onPress={onStart} style={{ backgroundColor: colors.neonAlt, borderRadius: radius.md, padding: spacing.md, alignItems: "center" }}>
          <Text style={{ color: "#fff", fontWeight: "900" }}>Start the meet</Text>
        </Pressable>
      )}

      <Text style={{ color: colors.textDim, marginTop: spacing.lg, marginBottom: spacing.sm }}>Racers</Text>
      {attendees
        .filter((a) => a.response === "yes")
        .map((a) => {
          const ping = allPings.find((p) => p.user_id === a.user_id);
          const dist =
            ping && meet.destination_lat
              ? Math.round(distanceMeters(ping.lat, ping.lng, meet.destination_lat, meet.destination_lng))
              : null;
          return (
            <View key={a.user_id} style={{ backgroundColor: colors.surface, borderRadius: radius.sm, padding: spacing.md, marginBottom: spacing.sm, flexDirection: "row", justifyContent: "space-between" }}>
              <Text style={{ color: colors.text }}>{a.user_id === userId ? "You" : a.user_id.slice(0, 8)}</Text>
              <Text style={{ color: a.arrived_at ? colors.success : colors.textDim, fontSize: 13 }}>
                {a.arrived_at ? "arrived" : dist !== null ? `${dist} m away` : "…"}
              </Text>
            </View>
          );
        })}
    </View>
  );
}

function CompletedView({ meet, attendees, userId }: { meet: any; attendees: any[]; userId: string | null }) {
  const [stats, setStats] = useState<Record<string, any>>({});

  useEffect(() => {
    if (!meet?.id) return;
    void supabase
      .from("meet_stats")
      .select("user_id, avg_speed_mph, max_speed_mph, stop_count, elevation_gain_m, distance_m, duration_s")
      .eq("meet_id", meet.id)
      .then(({ data }) => {
        const map: Record<string, any> = {};
        for (const row of data ?? []) map[row.user_id] = row;
        setStats(map);
      });
  }, [meet?.id]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, padding: spacing.lg, justifyContent: "center", alignItems: "center" }}>
      <Text style={{ color: colors.gold, fontSize: 26, fontWeight: "900", marginBottom: spacing.sm }}>
        {meet.winner_id === userId ? "You won! 🏆" : `${(meet.winner_id ?? "").slice(0, 8)} wins`}
      </Text>
      <Text style={{ color: colors.textDim, marginBottom: spacing.lg }}>
        {attendees.filter((a) => a.arrived_at).length} of {attendees.filter((a) => a.response === "yes").length} arrived
      </Text>
      {attendees
        .filter((a) => a.response === "yes")
        .map((a) => {
          const s = stats[a.user_id];
          return (
            <View key={a.user_id} style={{ width: "100%", backgroundColor: colors.surface, borderRadius: radius.sm, padding: spacing.md, marginBottom: spacing.sm }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: spacing.xs }}>
                <Text style={{ color: a.is_winner ? colors.gold : colors.text, fontWeight: "700" }}>
                  {a.user_id === userId ? "You" : a.user_id.slice(0, 8)}
                </Text>
                <Text style={{ color: colors.textDim, fontSize: 13 }}>
                  {a.arrived_at ? new Date(a.arrived_at).toLocaleTimeString() : "DNF"}
                </Text>
              </View>
              {s && (
                <Text style={{ color: colors.textDim, fontSize: 12 }}>
                  avg {Math.round(s.avg_speed_mph)} mph · max {Math.round(s.max_speed_mph)} mph · {s.stop_count} stops · +{Math.round(s.elevation_gain_m)} m · {(s.distance_m / 1000).toFixed(1)} km
                </Text>
              )}
            </View>
          );
        })}
    </View>
  );
}