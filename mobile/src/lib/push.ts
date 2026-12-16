// Expo push notification setup + push token registration.
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { supabase } from "./supabase";

export async function registerPushToken(userId: string): Promise<void> {
  if (Platform.OS === "web") return;

  const { status } = await Notifications.requestPermissionsAsync();
  if (status !== "granted") return;

  const token = (await Notifications.getExpoPushTokenAsync()).data;
  await supabase.from("profiles").update({ push_token: token }).eq("id", userId);
}