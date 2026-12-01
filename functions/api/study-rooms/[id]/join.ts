import { json, requireUser, isResponse, validSameOrigin, sha256, type AppContext } from "../../../_lib/auth";
import { createRealtimeKitParticipantToken } from "../../../_lib/realtimekit";

const clean = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";

export const onRequestPost = async (context: AppContext) => {
  if (!validSameOrigin(context.request)) return json({ error: "Invalid request origin." }, 403);
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const roomId = context.params.id || "";
  if (!/^[a-f0-9-]{36}$/i.test(roomId)) return json({ error: "This room could not be found." }, 404);

  let inviteToken = "";
  try {
    const body = await context.request.json() as Record<string, unknown>;
    inviteToken = clean(body.inviteToken, 128);
  } catch {
    // Existing members do not need an invitation token.
  }

  const room = await context.env.DB.prepare(
    "SELECT id, owner_id, realtimekit_meeting_id, title, status, starts_at, ends_at, max_participants FROM study_rooms WHERE id = ? LIMIT 1"
  ).bind(roomId).first<{
    id: string; owner_id: string; realtimekit_meeting_id: string; title: string;
    status: string; starts_at: number; ends_at: number; max_participants: number;
  }>();
  if (!room) return json({ error: "This room could not be found." }, 404);
  if (room.status === "ended" || room.status === "cancelled") return json({ error: "This room has ended or was cancelled." }, 410);

  const now = Math.floor(Date.now() / 1000);
  if (now < room.starts_at - 10 * 60) return json({ error: "This room opens ten minutes before its scheduled start." }, 409);
  if (now > room.ends_at + 30 * 60) return json({ error: "The scheduled room time has passed." }, 410);

  let member = await context.env.DB.prepare(
    "SELECT role FROM study_room_members WHERE room_id = ? AND user_id = ? LIMIT 1"
  ).bind(roomId, user.id).first<{ role: "host" | "participant" }>();

  if (!member) {
    if (!inviteToken || !/^[a-f0-9]{64}$/i.test(inviteToken)) {
      return json({ error: "You need a valid invitation link to join this private room." }, 403);
    }
    const inviteHash = await sha256(inviteToken.toLowerCase());
    const invite = await context.env.DB.prepare(
      "SELECT id, max_uses, uses FROM study_room_invites WHERE room_id = ? AND token_hash = ? AND revoked_at IS NULL AND expires_at > ? AND uses < max_uses LIMIT 1"
    ).bind(roomId, inviteHash, now).first<{ id: string; max_uses: number; uses: number }>();
    if (!invite) return json({ error: "This invitation has expired, been revoked or reached its use limit." }, 403);
    const count = await context.env.DB.prepare(
      "SELECT COUNT(*) AS total FROM study_room_members WHERE room_id = ?"
    ).bind(roomId).first<{ total: number }>();
    if (Number(count?.total || 0) >= room.max_participants) return json({ error: "This room has reached its participant limit." }, 409);

    const use = await context.env.DB.prepare(
      "UPDATE study_room_invites SET uses = uses + 1 WHERE id = ? AND revoked_at IS NULL AND expires_at > ? AND uses < max_uses"
    ).bind(invite.id, now).run() as { meta?: { changes?: number } };
    if (!use?.meta?.changes) return json({ error: "This invitation has just reached its use limit." }, 409);
    await context.env.DB.prepare(
      "INSERT OR IGNORE INTO study_room_members (room_id, user_id, role) VALUES (?, ?, 'participant')"
    ).bind(roomId, user.id).run();
    member = { role: "participant" };
  }

  let effectiveRole: "host" | "cohost" | "participant" = member.role === "host" ? "host" : "participant";
  if (effectiveRole === "participant") {
    const cohost = await context.env.DB.prepare(
      "SELECT user_id FROM study_room_cohosts WHERE room_id = ? AND user_id = ? LIMIT 1"
    ).bind(roomId, user.id).first<{ user_id: string }>();
    if (cohost) effectiveRole = "cohost";
  }

  try {
    const participantToken = await createRealtimeKitParticipantToken(context.env, room.realtimekit_meeting_id, {
      userId: user.id,
      name: user.name || "ClerkME student",
      isHost: effectiveRole === "host",
      isCohost: effectiveRole === "cohost",
      expiresAt: Math.min(room.ends_at + 1800, now + 4 * 60 * 60)
    });
    await context.env.DB.prepare(
      "UPDATE study_room_members SET joined_at = COALESCE(joined_at, ?) WHERE room_id = ? AND user_id = ?"
    ).bind(now, roomId, user.id).run();
    await context.env.DB.prepare(
      "UPDATE study_rooms SET status = CASE WHEN status = 'scheduled' THEN 'live' ELSE status END, updated_at = unixepoch() WHERE id = ?"
    ).bind(roomId).run();

    return json({
      authToken: participantToken,
      meetingId: room.realtimekit_meeting_id,
      title: room.title,
      role: effectiveRole,
      expiresAt: Math.min(room.ends_at + 1800, now + 4 * 60 * 60)
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Participant token could not be created.";
    console.error("[Study Rooms] Participant token failed.", { roomId, userId: user.id, detail: detail.slice(0, 180) });
    return json({ error: /CLOUDFLARE_API_TOKEN|secure RealtimeKit API credential/i.test(detail)
      ? "Study Rooms needs its secure RealtimeKit API token. Ask the ClerkME administrator to finish the server configuration."
      : "ClerkME could not connect you to this room. Please try again." }, 502);
  }
};
