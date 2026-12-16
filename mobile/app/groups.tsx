import { useCallback, useEffect, useState } from "react";
import { View, Text, FlatList, Pressable, TextInput, Alert } from "react-native";
import { useRouter } from "expo-router";
import { supabase } from "../src/lib/supabase";
import { createGroup, joinGroupByCode, fetchGroups } from "../src/features/groups/actions";
import { colors, spacing, radius } from "../src/lib/theme";
import type { ViewStyle, TextStyle } from "react-native";

type GroupRow = { id: string; name: string; invite_code: string; accept_window_minutes: number; owner_id: string };

export default function Groups() {
  const router = useRouter();
  const [groups, setGroups] = useState<GroupRow[]>([]);
  const [userId, setUserId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setUserId(data.user?.id ?? null));
  }, []);

  const load = useCallback(async () => {
    if (!userId) return;
    setGroups(await fetchGroups(userId));
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    void fetchGroups(userId).then(setGroups);
  }, [userId]);

  const onCreate = async () => {
    if (!name.trim() || !userId) return;
    try {
      await createGroup(name.trim(), userId);
      setName("");
      await load();
    } catch (e: any) {
      Alert.alert("Error", e.message ?? "Could not create group");
    }
  };

  const onJoin = async () => {
    if (!code.trim() || !userId) return;
    try {
      await joinGroupByCode(code.trim(), userId);
      setCode("");
      await load();
    } catch (e: any) {
      Alert.alert("Error", e.message ?? "Could not join group");
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, padding: spacing.lg }}>
      <Text style={{ color: colors.text, fontSize: 24, fontWeight: "800", marginBottom: spacing.md }}>
        Your groups
      </Text>

      <Pressable onPress={() => router.push("/map")} style={{ marginBottom: spacing.md }}>
        <Text style={{ color: colors.neon }}>← Back to map</Text>
      </Pressable>

      <TextInput
        style={input}
        placeholder="New group name"
        placeholderTextColor={colors.textDim}
        value={name}
        onChangeText={setName}
      />
      <Pressable onPress={onCreate} style={btn}>
        <Text style={btnText}>Create group</Text>
      </Pressable>

      <TextInput
        style={input}
        placeholder="Invite code (e.g. XK4M2P)"
        placeholderTextColor={colors.textDim}
        autoCapitalize="characters"
        value={code}
        onChangeText={setCode}
      />
      <Pressable onPress={onJoin} style={btn}>
        <Text style={btnText}>Join group</Text>
      </Pressable>

      <FlatList
        data={groups}
        keyExtractor={(g) => g.id}
        style={{ marginTop: spacing.lg }}
        renderItem={({ item }) => (
          <Pressable
            onPress={() => router.push(`/group/${item.id}`)}
            style={{
              backgroundColor: colors.surface,
              borderRadius: radius.md,
              padding: spacing.md,
              marginBottom: spacing.sm,
              borderWidth: 1,
              borderColor: colors.border,
            }}
          >
            <Text style={{ color: colors.text, fontSize: 16, fontWeight: "700" }}>{item.name}</Text>
            <Text style={{ color: colors.textDim, fontSize: 13 }}>Code: {item.invite_code}</Text>
          </Pressable>
        )}
      />
    </View>
  );
}

const input = {
  backgroundColor: colors.surface,
  color: colors.text,
  borderRadius: radius.sm,
  padding: spacing.md,
  marginBottom: spacing.sm,
  borderWidth: 1,
  borderColor: colors.border,
};

const btn: ViewStyle = {
  backgroundColor: colors.neon,
  borderRadius: radius.md,
  padding: spacing.sm,
  alignItems: "center",
  marginBottom: spacing.md,
};

const btnText: TextStyle = { color: colors.bg, fontWeight: "800" };