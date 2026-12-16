import { useEffect, useState } from "react";
import { View, Text, Switch, Pressable, Alert, ScrollView } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as Location from "expo-location";
import { supabase } from "../../src/lib/supabase";
import { toggleSharing } from "../../src/features/groups/actions";
import { createMeet } from "../../src/features/meet/actions";
import { colors, spacing, radius } from "../../src/lib/theme";

type Member = { user_id: string; role: string; location_sharing: boolean; profiles: { username: string } | null };

export default function GroupScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [members, setMembers] = useState<Member[]>([]);
  const [sharing, setSharing] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setUserId(data.user?.id ?? null));
    if (!id) return;

    const load = async () => {
      const { data } = await supabase
        .from("group_members")
        .select("user_id, role, location_sharing, profiles(username)")
        .eq("group_id", id);
      setMembers((data ?? []) as unknown as Member[]);
      const me = (data ?? []).find((m: any) => m.user_id === (userId ?? ""));
      if (me) setSharing((me as any).location_sharing);
    };
    void load();

    const channel = supabase
      .channel(`group:${id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "group_members", filter: `group_id=eq.${id}` }, () => void load())
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [id, userId]);

  // Share my location while on this screen (opt-in toggle above).
  useEffect(() => {
    if (!id || !userId || !sharing) return;
    let sub: Location.LocationSubscription | null = null;
    (async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") return;
      const tick = async () => {
        const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        await supabase.from("member_locations").upsert({
          group_id: id,
          user_id: userId,
          lat: loc.coords.latitude,
          lng: loc.coords.longitude,
          accuracy_m: loc.coords.accuracy,
          updated_at: new Date().toISOString(),
        });
      };
      await tick();
      sub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.Balanced, timeInterval: 5000, distanceInterval: 10 },
        () => void tick()
      );
    })();
    return () => sub?.remove();
  }, [id, userId, sharing]);

  const onStartMeet = async () => {
    if (!userId) return;
    try {
      const meet = await createMeet(id, userId, 3);
      router.push(`/meet/${meet.id}`);
    } catch (e: any) {
      Alert.alert("Error", e.message ?? "Could not start meet");
    }
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg, padding: spacing.lg }}>
      <Text style={{ color: colors.text, fontSize: 22, fontWeight: "800", marginBottom: spacing.md }}>
        Group
      </Text>

      <View style={{ flexDirection: "row", alignItems: "center", marginBottom: spacing.md }}>
        <Text style={{ color: colors.text, flex: 1 }}>Share my location</Text>
        <Switch
          value={sharing}
          onValueChange={async (v) => {
            setSharing(v);
            if (userId) await toggleSharing(id, userId, v);
          }}
          trackColor={{ false: colors.border, true: colors.neon }}
        />
      </View>

      <Pressable onPress={onStartMeet} style={{ backgroundColor: colors.neonAlt, borderRadius: radius.md, padding: spacing.md, alignItems: "center", marginBottom: spacing.lg }}>
        <Text style={{ color: "#fff", fontWeight: "900", fontSize: 16 }}>Start a meet</Text>
      </Pressable>

      <Text style={{ color: colors.textDim, marginBottom: spacing.sm }}>Members</Text>
      {members.map((m) => (
        <View key={m.user_id} style={{ backgroundColor: colors.surface, borderRadius: radius.sm, padding: spacing.md, marginBottom: spacing.sm, flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={{ color: colors.text }}>{m.profiles?.username ?? m.user_id.slice(0, 8)}</Text>
          <Text style={{ color: m.location_sharing ? colors.success : colors.textDim, fontSize: 12 }}>
            {m.location_sharing ? "sharing" : "hidden"}
          </Text>
        </View>
      ))}
    </ScrollView>
  );
}