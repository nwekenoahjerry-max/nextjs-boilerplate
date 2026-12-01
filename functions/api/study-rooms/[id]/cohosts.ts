import { json, requireUser, isResponse, validSameOrigin, type AppContext } from "../../../_lib/auth";

const validId = (value: string) => /^[a-f0-9-]{36}$/i.test(value);

export const onRequestGet = async (context: AppContext) => {
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const roomId = context.params.id || "";
  if (!validId(roomId)) return json({ error: "This room could not be found." }, 404);

  const room = await context.env.DB.prepare(
    "SELECT id, owner_id FROM study_rooms WHERE id = ? LIMIT 1"
  ).bind(roomId).first<{ id: string; owner_id: string }>();
  if (!room) return json({ error: "This room could not be found." }, 404);
  if (room.owner_id !== user.id) return json({ error: "Only the room host can manage co-hosts." }, 403);

  const result = await context.env.DB.prepare(
    "SELECT m.user_id, p.full_name, CASE WHEN c.user_id IS NULL THEN 0 ELSE 1 END AS is_cohost, m.joined_at FROM study_room_members m JOIN student_profiles p ON p.id = m.user_id LEFT JOIN study_room_cohosts c ON c.room_id = m.room_id AND c.user_id = m.user_id WHERE m.room_id = ? AND m.user_id != ? ORDER BY p.full_name COLLATE NOCASE"
  ).bind(roomId, user.id).all<{ user_id: string; full_name: string; is_cohost: number; joined_at: number | null }>();

  return json({
    members: result.results.map(member => ({
      user_id: member.user_id,
      full_name: member.full_name,
      is_cohost: Number(member.is_cohost) === 1,
      joined_at: member.joined_at
    }))
  });
};

export const onRequestPost = async (context: AppContext) => {
  if (!validSameOrigin(context.request)) return json({ error: "Invalid request origin." }, 403);
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const roomId = context.params.id || "";
  if (!validId(roomId)) return json({ error: "This room could not be found." }, 404);

  let body: Record<string, unknown>;
  try {
    const value = await context.request.json();
    if (!value || typeof value !== "object" || Array.isArray(value)) return json({ error: "Invalid co-host action." }, 400);
    body = value as Record<string, unknown>;
  } catch {
    return json({ error: "Invalid co-host action." }, 400);
  }

  const targetUserId = typeof body.userId === "string" ? body.userId.trim() : "";
  const action = body.action;
  if (!targetUserId || targetUserId.length > 128 || targetUserId === user.id) {
    return json({ error: "Choose a valid classmate to update." }, 400);
  }
  if (action !== "promote" && action !== "demote") return json({ error: "Choose promote or remove co-host access." }, 400);

  const room = await context.env.DB.prepare(
    "SELECT id, owner_id, status FROM study_rooms WHERE id = ? LIMIT 1"
  ).bind(roomId).first<{ id: string; owner_id: string; status: string }>();
  if (!room) return json({ error: "This room could not be found." }, 404);
  if (room.owner_id !== user.id) return json({ error: "Only the room host can manage co-hosts." }, 403);
  if (room.status === "ended" || room.status === "cancelled") {
    return json({ error: "This room is closed. Co-host access can no longer be changed." }, 409);
  }

  const member = await context.env.DB.prepare(
    "SELECT user_id FROM study_room_members WHERE room_id = ? AND user_id = ? LIMIT 1"
  ).bind(roomId, targetUserId).first<{ user_id: string }>();
  if (!member) return json({ error: "This student must join the room before becoming a co-host." }, 404);

  if (action === "promote") {
    await context.env.DB.prepare(
      "INSERT OR IGNORE INTO study_room_cohosts (room_id, user_id, promoted_by) VALUES (?, ?, ?)"
    ).bind(roomId, targetUserId, user.id).run();
  } else {
    await context.env.DB.prepare(
      "DELETE FROM study_room_cohosts WHERE room_id = ? AND user_id = ?"
    ).bind(roomId, targetUserId).run();
  }

  return json({
    ok: true,
    action,
    appliesOnNextJoin: true,
    message: action === "promote"
      ? "Co-host access is saved. The student must leave and rejoin the room for the new permissions to take effect."
      : "Co-host access has been removed. The change takes effect the next time the student joins the room."
  });
};
