import { json, requireUser, isResponse, validSameOrigin, sha256, type AppContext } from "../../../_lib/auth";

const makeToken = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");

export const onRequestPost = async (context: AppContext) => {
  if (!validSameOrigin(context.request)) return json({ error: "Invalid request origin." }, 403);
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const roomId = context.params.id || "";
  if (!/^[a-f0-9-]{36}$/i.test(roomId)) return json({ error: "This room could not be found." }, 404);
  const room = await context.env.DB.prepare(
    "SELECT id, title, status, ends_at, max_participants FROM study_rooms WHERE id = ? AND owner_id = ? LIMIT 1"
  ).bind(roomId, user.id).first<{ id: string; title: string; status: string; ends_at: number; max_participants: number }>();
  if (!room) return json({ error: "Only the room host can create invitations." }, 403);
  if (room.status === "ended" || room.status === "cancelled") return json({ error: "This room is no longer accepting invitations." }, 410);
  const token = makeToken();
  const tokenHash = await sha256(token);
  const expiresAt = Math.min(room.ends_at + 24 * 60 * 60, Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60);
  try {
    await context.env.DB.prepare(
      "INSERT INTO study_room_invites (id, room_id, token_hash, created_by, max_uses, expires_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).bind(crypto.randomUUID(), roomId, tokenHash, user.id, Math.max(1, room.max_participants - 1), expiresAt).run();
    const origin = new URL(context.request.url).origin;
    const inviteUrl = origin + "/?open=rooms&room=" + encodeURIComponent(roomId) + "&invite=" + token;
    return json({ inviteUrl, expiresAt: expiresAt * 1000 }, 201);
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Unknown database error.";
    console.error("[Study Rooms] Invitation link creation failed.", {
      roomId, userId: user.id, detail: detail.slice(0, 180)
    });
    return json({
      error: "ClerkME could not save the invitation link. Refresh your rooms and retry. If it continues, contact ClerkME support.",
      code: "INVITE_SAVE_FAILED"
    }, 503);
  }
};
