import { useState } from "react";
import {
  Text,
  TextInput,
  Pressable,
  KeyboardAvoidingView,
  Platform,
  Alert,
} from "react-native";
import { useRouter } from "expo-router";
import { signIn, signUp } from "../src/features/auth/actions";
import { colors, spacing, radius } from "../src/lib/theme";
import type { TextStyle } from "react-native";

export default function Login() {
  const router = useRouter();
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      if (mode === "in") {
        await signIn(email.trim(), password);
      } else {
        await signUp(email.trim(), password, username.trim() || email.split("@")[0]);
      }
      router.replace("/map");
    } catch (e: any) {
      Alert.alert("Error", e.message ?? "Something went wrong");
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.bg, justifyContent: "center", padding: spacing.lg }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <Text style={{ color: colors.neon, fontSize: 34, fontWeight: "900", marginBottom: spacing.xs }}>
        MeetUp
      </Text>
      <Text style={{ color: colors.textDim, marginBottom: spacing.lg }}>
        Legal meets. First to arrive wins.
      </Text>

      <TextInput
        style={input}
        placeholder="Email"
        placeholderTextColor={colors.textDim}
        autoCapitalize="none"
        keyboardType="email-address"
        value={email}
        onChangeText={setEmail}
      />
      {mode === "up" && (
        <TextInput
          style={input}
          placeholder="Display name"
          placeholderTextColor={colors.textDim}
          value={username}
          onChangeText={setUsername}
        />
      )}
      <TextInput
        style={input}
        placeholder="Password"
        placeholderTextColor={colors.textDim}
        secureTextEntry
        value={password}
        onChangeText={setPassword}
      />

      <Pressable
        onPress={submit}
        disabled={busy}
        style={{
          backgroundColor: colors.neon,
          borderRadius: radius.md,
          padding: spacing.md,
          alignItems: "center",
          marginTop: spacing.sm,
        }}
      >
        <Text style={{ color: colors.bg, fontWeight: "800", fontSize: 16 }}>
          {mode === "in" ? "Sign in" : "Create account"}
        </Text>
      </Pressable>

      <Pressable onPress={() => setMode(mode === "in" ? "up" : "in")} style={{ marginTop: spacing.md, alignItems: "center" }}>
        <Text style={{ color: colors.neonAlt }}>
          {mode === "in" ? "New here? Create an account" : "Have an account? Sign in"}
        </Text>
      </Pressable>
    </KeyboardAvoidingView>
  );
}

const input: TextStyle = {
  backgroundColor: colors.surface,
  color: colors.text,
  borderRadius: radius.sm,
  padding: spacing.md,
  marginBottom: spacing.sm,
  borderWidth: 1,
  borderColor: colors.border,
};