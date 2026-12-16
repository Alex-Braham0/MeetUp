// Edge Function: notify all group members of a new meet via Expo Push.
// Body: { meet_id }

import { createClient } from "npm:@supabase/supabase-js@2";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

Deno.serve(async (req) => {
  try {
    // Authenticate the caller with their JWT.
    const authHeader = req.headers.get("Authorization") ?? "";
    const { data: userData, error: userErr } = await supabase.auth.getUser(
      authHeader.replace("Bearer ", "")
    );
    if (userErr || !userData.user) {
      return Response.json({ error: "unauthorized" }, { status: 401 });
    }
    const userId = userData.user.id;

    const { meet_id } = await req.json().catch(() => ({}));
    if (!meet_id) {
      return Response.json({ error: "meet_id required" }, { status: 400 });
    }

    const { data: meet } = await supabase
      .from("meets")
      .select("id, group_id, started_by")
      .eq("id", meet_id)
      .single();
    if (!meet) {
      return Response.json({ error: "meet not found" }, { status: 404 });
    }

    // Caller must be a member of the meet's group.
    const { data: membership } = await supabase
      .from("group_members")
      .select("user_id")
      .eq("group_id", meet.group_id)
      .eq("user_id", userId)
      .maybeSingle();
    if (!membership) {
      return Response.json({ error: "forbidden" }, { status: 403 });
    }

    const { data: members } = await supabase
      .from("group_members")
      .select("user_id")
      .eq("group_id", meet.group_id);

    const tokens: string[] = [];
    for (const m of members ?? []) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("push_token")
        .eq("id", m.user_id)
        .maybeSingle();
      if (profile?.push_token) tokens.push(profile.push_token);
    }

    if (tokens.length === 0) {
      return Response.json({ sent: 0 });
    }

    const res = await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        tokens.map((to) => ({
          to,
          title: "MeetUp — new meet!",
          body: "Someone started a meet. Accept within the countdown!",
          data: { meet_id },
          priority: "high",
          channelId: "meets",
          _contentAvailable: true,
        }))
      ),
    });

    const json = await res.json();
    return Response.json({ sent: tokens.length, result: json });
  } catch (e) {
    return Response.json({ error: String(e) }, { status: 500 });
  }
});