import { useEffect } from "react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as Notifications from "expo-notifications";
import { supabase } from "../src/lib/supabase";
import { registerPushToken } from "../src/lib/push";
import { colors } from "../src/lib/theme";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export default function RootLayout() {
  useEffect(() => {
    let sub: { unsubscribe: () => void } | null = null;
    supabase.auth.getSession().then(({ data }) => {
      if (data.session?.user) void registerPushToken(data.session.user.id);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) void registerPushToken(session.user.id);
    });
    sub = data.subscription;
    return () => sub?.unsubscribe();
  }, []);

  return (
    <>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.bg },
          headerTintColor: colors.text,
          contentStyle: { backgroundColor: colors.bg },
        }}
      />
    </>
  );
}