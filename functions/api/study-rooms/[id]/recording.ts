import { json, requireUser, isResponse, validSameOrigin, type AppContext } from "../../../_lib/auth";
import { getDriveConnection } from "../../../_lib/google-drive";
import { startRealtimeKitRecording, stopRealtimeKitRecording } from "../../../_lib/realtimekit";

const validId = (id: string) => /^[a-f0-9-]{36}$/i.test(id);

export const onRequestGet = async (context: AppContext) => {
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const id = context.params.id || "";
  if (!validId(id)) return json({ error: "This study room could not be found." }, 404);

  const room = await context.env.DB.prepare(
    "SELECT id, owner_id, status, recording_status, recording_file_name, recording_web_view_link, recording_error, recording_completed_at FROM study_rooms WHERE id = ? LIMIT 1"
  ).bind(id).first<{
    id: string; owner_id: string; status: string; recording_status: string;
    recording_file_name: string | null; recording_web_view_link: string | null;
    recording_error: string | null; recording_completed_at: number | null;
  }>();
  if (!room) return json({ error: "This study room could not be found." }, 404);

  const member = await context.env.DB.prepare(
    "SELECT user_id FROM study_room_members WHERE room_id = ? AND user_id = ? AND joined_at IS NOT NULL LIMIT 1"
  ).bind(id, user.id).first<{ user_id: string }>();
  const isOwner = room.owner_id === user.id;
  if (!isOwner && !member) return json({ error: "Only people who joined this room can view its recording status." }, 403);

  let canWatch = isOwner;
  if (!isOwner) {
    const access = await context.env.DB.prepare(
      "SELECT user_id FROM study_room_recording_access WHERE room_id = ? AND user_id = ? AND status = 'shared' LIMIT 1"
    ).bind(id, user.id).first<{ user_id: string }>();
    canWatch = Boolean(access);
  }

  return json({
    recording: {
      status: room.recording_status,
      fileName: room.recording_file_name,
      watchUrl: canWatch ? room.recording_web_view_link : null,
      error: isOwner ? room.recording_error : null,
      completedAt: room.recording_completed_at
    }
  });
};

export const onRequestPost = async (context: AppContext) => {
  if (!validSameOrigin(context.request)) return json({ error: "Invalid request origin." }, 403);
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const id = context.params.id || "";
  if (!validId(id)) return json({ error: "This study room could not be found." }, 404);

  const room = await context.env.DB.prepare(
    "SELECT id, owner_id, realtimekit_meeting_id, status, recording_id, recording_status FROM study_rooms WHERE id = ? LIMIT 1"
  ).bind(id).first<{
    id: string; owner_id: string; realtimekit_meeting_id: string; status: string;
    recording_id: string | null; recording_status: string;
  }>();
  if (!room) return json({ error: "This study room could not be found." }, 404);
  if (room.owner_id !== user.id) return json({ error: "Only the room host can control its recording." }, 403);
  if (room.status === "ended" || room.status === "cancelled") return json({ error: "This room has already ended." }, 409);

  let action = "";
  try {
    const body = await context.request.json() as { action?: unknown };
    action = typeof body.action === "string" ? body.action : "";
  } catch {}
  if (action !== "start" && action !== "stop") return json({ error: "Choose whether to start or stop the recording." }, 400);

  if (action === "start") {
    if (room.status !== "live") return json({ error: "Join the live study room before starting its recording." }, 409);
    if (["recording", "paused", "uploading", "sharing"].includes(room.recording_status)) {
      return json({ error: "A recording is already running or being delivered." }, 409);
    }
    const drive = await getDriveConnection(context.env, user.id);
    if (!drive) return json({ error: "Connect your Google Drive before recording this study room." }, 409);
    try {
      const recording = await startRealtimeKitRecording(context.env, room.realtimekit_meeting_id);
      if (!recording.id) throw new Error("RealtimeKit did not return a recording ID.");
      await context.env.DB.prepare(
        "UPDATE study_rooms SET recording_id = ?, recording_status = 'recording', recording_file_id = NULL, recording_web_view_link = NULL, recording_file_name = NULL, recording_size_bytes = NULL, recording_duration_seconds = NULL, recording_download_url = NULL, recording_error = NULL, recording_started_at = unixepoch(), recording_completed_at = NULL, updated_at = unixepoch() WHERE id = ? AND owner_id = ?"
      ).bind(recording.id, id, user.id).run();
      return json({ ok: true, status: "recording", recordingId: recording.id });
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Recording could not be started.";
      return json({ error: detail.slice(0, 220) }, 502);
    }
  }

  if (!room.recording_id || !["recording", "paused"].includes(room.recording_status)) {
    return json({ error: "There is no active recording to stop." }, 409);
  }
  try {
    await stopRealtimeKitRecording(context.env, room.recording_id);
    await context.env.DB.prepare(
      "UPDATE study_rooms SET recording_status = 'uploading', updated_at = unixepoch() WHERE id = ? AND owner_id = ?"
    ).bind(id, user.id).run();
    return json({ ok: true, status: "uploading" });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Recording could not be stopped.";
    return json({ error: detail.slice(0, 220) }, 502);
  }
};
