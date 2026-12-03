import { json, requireUser, isResponse, validSameOrigin, type AppContext } from "../../_lib/auth";
import { kickAllRealtimeKitParticipants, stopRealtimeKitRecording } from "../../_lib/realtimekit";

export const onRequestPatch = async (context: AppContext) => {
  if (!validSameOrigin(context.request)) return json({ error: "Invalid request origin." }, 403);
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const roomId = context.params.id || "";
  if (!/^[a-f0-9-]{36}$/i.test(roomId)) return json({ error: "This room could not be found." }, 404);
  const room = await context.env.DB.prepare(
    "SELECT id, status, realtimekit_meeting_id, recording_id, recording_status FROM study_rooms WHERE id = ? AND owner_id = ? LIMIT 1"
  ).bind(roomId, user.id).first<{ id: string; status: string; realtimekit_meeting_id: string; recording_id: string | null; recording_status: string }>();
  if (!room) return json({ error: "Only the room host can manage this room." }, 403);
  if (room.status === "ended" || room.status === "cancelled") return json({ error: "This room is already closed." }, 409);
  let body: Record<string, unknown>;
  try { body = await context.request.json() as Record<string, unknown>; }
  catch { return json({ error: "Invalid room action." }, 400); }
  const action = body.action;
  if (action !== "end" && action !== "cancel") return json({ error: "Unsupported room action." }, 400);
  const status = action === "end" ? "ended" : "cancelled";
  let participantsDisconnected = false;
  let recordingStopped = true;
  if (action === "end" && room.recording_id && ["recording", "paused"].includes(room.recording_status)) {
    await context.env.DB.prepare(
      "UPDATE study_rooms SET recording_auto_continue = 0, recording_rotation_locked_until = 0, recording_status = 'uploading', updated_at = unixepoch() WHERE id = ? AND owner_id = ?"
    ).bind(roomId, user.id).run();
    try {
      await stopRealtimeKitRecording(context.env, room.recording_id);
      await context.env.DB.prepare(
        "UPDATE study_room_recording_segments SET status = 'uploading', stopped_at = COALESCE(stopped_at, unixepoch()), updated_at = unixepoch() WHERE room_id = ? AND recording_id = ?"
      ).bind(roomId, room.recording_id).run();
    } catch (error) {
      recordingStopped = false;
      const detail = error instanceof Error ? error.message : "The recording could not be stopped automatically.";
      await context.env.DB.prepare("UPDATE study_rooms SET recording_status = 'error', recording_error = ?, updated_at = unixepoch() WHERE id = ?").bind(detail.slice(0, 300), roomId).run();
      console.error("[Study Rooms] Recording could not be stopped when the room ended.", { roomId, detail: detail.slice(0, 180) });
    }
  }
  if (action === "end") {
    try {
      await kickAllRealtimeKitParticipants(context.env, room.realtimekit_meeting_id);
      participantsDisconnected = true;
    } catch (error) {
      console.error("[Study Rooms] Could not force-end the live provider session.", {
        roomId, detail: error instanceof Error ? error.message.slice(0, 180) : "Unknown provider error"
      });
    }
  }
  await context.env.DB.prepare(
    "UPDATE study_rooms SET status = ?, recording_auto_continue = 0, recording_rotation_locked_until = 0, ended_at = unixepoch(), updated_at = unixepoch() WHERE id = ? AND owner_id = ?"
  ).bind(status, roomId, user.id).run();
  await context.env.DB.prepare(
    "UPDATE study_room_invites SET revoked_at = unixepoch() WHERE room_id = ? AND revoked_at IS NULL"
  ).bind(roomId).run();
  return json({ ok: true, status, participantsDisconnected, recordingStopped });
};
