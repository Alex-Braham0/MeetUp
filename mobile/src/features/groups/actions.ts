// Group actions: create, join, toggle sharing, fetch members.
import { supabase } from "../../lib/supabase";

function inviteCode(): string {
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

export async function createGroup(name: string, ownerId: string, acceptWindowMinutes = 3) {
  const code = inviteCode();
  const { data: group, error } = await supabase
    .from("groups")
    .insert({ name, owner_id: ownerId, invite_code: code, accept_window_minutes: acceptWindowMinutes })
    .select()
    .single();
  if (error) throw error;

  const { error: memErr } = await supabase
    .from("group_members")
    .insert({ group_id: group.id, user_id: ownerId, role: "owner" });
  if (memErr) throw memErr;

  return group;
}

export async function joinGroupByCode(code: string, userId: string) {
  const { data: group, error } = await supabase
    .from("groups")
    .select("id, name, owner_id, invite_code")
    .eq("invite_code", code.toUpperCase())
    .maybeSingle();
  if (error) throw error;
  if (!group) throw new Error("No group with that code");

  const { error: memErr } = await supabase
    .from("group_members")
    .insert({ group_id: group.id, user_id: userId });
  if (memErr) throw memErr;

  return group;
}

export async function toggleSharing(groupId: string, userId: string, enabled: boolean) {
  const { error } = await supabase
    .from("group_members")
    .update({ location_sharing: enabled })
    .eq("group_id", groupId)
    .eq("user_id", userId);
  if (error) throw error;
}

export async function fetchGroups(userId: string) {
  const { data, error } = await supabase
    .from("group_members")
    .select("group_id, role, location_sharing, groups(id, name, invite_code, accept_window_minutes, owner_id)")
    .eq("user_id", userId);
  if (error) throw error;
  return (data ?? []).map((r: any) => r.groups).filter(Boolean);
}