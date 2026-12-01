import { json, requireUser, isResponse, validSameOrigin, type AppContext } from "../../_lib/auth";
import { kickAllRealtimeKitParticipants, stopRealtimeKitRecording } from "../../_lib/realtimekit";

export const onRequestPatch = async (context: AppContext) => {
  if (!validSameOrigin(context.request)) return json({ error: "Invalid request origin." }, 403);
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const id = context.params.id || "";
  if (!/^[a-f0-9-]{36}$/i.test(id)) return json({ error: "This lecture could not be found." }, 404);
  const session = await context.env.DB.prepare(
    "SELECT id, status, realtimekit_meeting_id, recording_id, recording_status FROM lecture_sessions WHERE id = ? AND owner_id = ? LIMIT 1"
  ).bind(id, user.id).first<{ id: string; status: string; realtimekit_meeting_id: string; recording_id: string | null; recording_status: string }>();
  if (!session) return json({ error: "Only the lecturer who created this session can manage it." }, 403);
  if (session.status === "ended" || session.status === "cancelled") return json({ error: "This lecture is already closed." }, 409);
  let body: Record<string, unknown>;
  try { body = await context.request.json() as Record<string, unknown>; }
  catch { return json({ error: "Invalid lecture action." }, 400); }
  const action = body.action;
  if (action !== "end" && action !== "cancel") return json({ error: "Unsupported lecture action." }, 400);
  let participantsDisconnected = false;
  let recordingStopped = true;
  if (action === "end" && session.recording_id && session.recording_status === "recording") {
    try {
      await stopRealtimeKitRecording(context.env, session.recording_id);
      await context.env.DB.prepare(
        "UPDATE lecture_sessions SET recording_status = 'uploading', updated_at = unixepoch() WHERE id = ?"
      ).bind(id).run();
    } catch (error) {
      recordingStopped = false;
      const detail = error instanceof Error ? error.message : "The recording could not be stopped automatically.";
      await context.env.DB.prepare(
        "UPDATE lecture_sessions SET recording_status = 'error', recording_error = ?, updated_at = unixepoch() WHERE id = ?"
      ).bind(detail.slice(0, 300), id).run();
      console.error("[Lecture Hall] Recording could not be stopped when the lecture ended.", { lectureId: id, detail: detail.slice(0, 180) });
    }
  }
  if (action === "end") {
    try {
      await kickAllRealtimeKitParticipants(context.env, session.realtimekit_meeting_id);
      participantsDisconnected = true;
    } catch (error) {
      console.error("[Lecture Hall] Could not confirm provider disconnection.", {
        lectureId: id, detail: error instanceof Error ? error.message.slice(0, 180) : "Unknown provider error"
      });
    }
  }
  await context.env.DB.prepare(
    "UPDATE lecture_sessions SET status = ?, ended_at = unixepoch(), updated_at = unixepoch() WHERE id = ? AND owner_id = ?"
  ).bind(action === "end" ? "ended" : "cancelled", id, user.id).run();
  await context.env.DB.prepare(
    "UPDATE lecture_quizzes SET status = 'closed', updated_at = unixepoch() WHERE lecture_id = ? AND status = 'active'"
  ).bind(id).run();
  await context.env.DB.prepare(
    "UPDATE lecture_attendance SET attended_seconds = attended_seconds + CASE WHEN active_since IS NULL THEN 0 ELSE MAX(0, unixepoch() - active_since) END, last_left_at = unixepoch(), active_since = NULL WHERE lecture_id = ?"
  ).bind(id).run();
  return json({ ok: true, status: action === "end" ? "ended" : "cancelled", participantsDisconnected, recordingStopped });
};