// Home map: member dots (opt-in sharing) + start-meet entry point.
import { useEffect, useState } from "react";
import { View, Text, Pressable, Alert } from "react-native";
import { useRouter } from "expo-router";
import * as Location from "expo-location";
import MapView, { Marker, type Region } from "react-native-maps";
import { supabase } from "../src/lib/supabase";
import { createMeet } from "../src/features/meet/actions";
import { colors, spacing, radius } from "../src/lib/theme";

type MemberLoc = { user_id: string; lat: number; lng: number; profiles: { username: string } | null };

export default function HomeMap() {
  const router = useRouter();
  const [groupId, setGroupId] = useState<string | null>(null);
  const [locs, setLocs] = useState<MemberLoc[]>([]);
  const [myLoc, setMyLoc] = useState<{ lat: number; lng: number } | null>(null);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (!data.user) return;
      void supabase
        .from("group_members")
        .select("group_id")
        .eq("user_id", data.user.id)
        .limit(1)
        .then(({ data: g }) => setGroupId(g?.[0]?.group_id ?? null));
    });
  }, []);

  useEffect(() => {
    if (!groupId) return;
    const load = async () => {
      const { data } = await supabase
        .from("member_locations")
        .select("user_id, lat, lng, profiles(username)")
        .eq("group_id", groupId);
      setLocs((data ?? []) as unknown as MemberLoc[]);
    };
    void load();

    const channel = supabase
      .channel(`group:${groupId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "member_locations", filter: `group_id=eq.${groupId}` }, () => void load())
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [groupId]);

  useEffect(() => {
    let sub: Location.LocationSubscription | null = null;
    (async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") return;
      sub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.Balanced, timeInterval: 5000, distanceInterval: 10 },
        (loc) => setMyLoc({ lat: loc.coords.latitude, lng: loc.coords.longitude })
      );
    })();
    return () => sub?.remove();
  }, []);

  const region: Region | undefined = myLoc
    ? { latitude: myLoc.lat, longitude: myLoc.lng, latitudeDelta: 0.02, longitudeDelta: 0.02 }
    : undefined;

  const onStart = async () => {
    if (!groupId) return;
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return;
    try {
      const meet = await createMeet(groupId, auth.user.id, 3);
      router.push(`/meet/${meet.id}`);
    } catch (e: any) {
      Alert.alert("Error", e.message ?? "Could not start meet");
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <MapView style={{ flex: 1 }} region={region} provider="google">
        {locs.map((l) => (
          <Marker key={l.user_id} coordinate={{ latitude: l.lat, longitude: l.lng }} title={l.profiles?.username ?? "Friend"} />
        ))}
      </MapView>

      <View style={{ position: "absolute", bottom: spacing.lg, left: spacing.lg, right: spacing.lg }}>
        {groupId ? (
          <Pressable onPress={onStart} style={{ backgroundColor: colors.neonAlt, borderRadius: radius.md, padding: spacing.md, alignItems: "center" }}>
            <Text style={{ color: "#fff", fontWeight: "900", fontSize: 16 }}>Start a meet</Text>
          </Pressable>
        ) : (
          <Pressable onPress={() => router.push("/groups")} style={{ backgroundColor: colors.neon, borderRadius: radius.md, padding: spacing.md, alignItems: "center" }}>
            <Text style={{ color: colors.bg, fontWeight: "900" }}>Join or create a group</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}