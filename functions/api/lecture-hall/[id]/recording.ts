import { json, requireUser, isResponse, validSameOrigin, type AppContext } from "../../../_lib/auth";
import { getRecordingStatus, requestRecordingDriveCopy } from "../../../_lib/recordings";
import { startRealtimeKitRecording, stopRealtimeKitRecording } from "../../../_lib/realtimekit";

const SEGMENT_SECONDS = 120;
const RECORDING_MAX_SECONDS = 120;

type LectureSession = {
  id: string;
  owner_id: string;
  realtimekit_meeting_id: string;
  status: string;
  recording_id: string | null;
  recording_status: string;
};

async function startLectureSegment(context: AppContext, session: LectureSession, segmentNumber: number) {
  const recording = await startRealtimeKitRecording(context.env, session.realtimekit_meeting_id, {
    allowMultipleRecordings: true,
    maxSeconds: RECORDING_MAX_SECONDS
  });
  if (!recording.id) throw new Error("RealtimeKit did not return a recording ID for this lecture segment.");
  const startedAt = Math.floor(Date.now() / 1000);
  try {
    await context.env.DB.prepare(
      "INSERT INTO lecture_recording_segments (recording_id, lecture_id, segment_number, status, started_at, output_file_name, created_at, updated_at) VALUES (?, ?, ?, 'recording', ?, ?, unixepoch(), unixepoch())"
    ).bind(
      recording.id, session.id, segmentNumber, startedAt,
      typeof recording.output_file_name === "string" ? recording.output_file_name.slice(0, 180) : null
    ).run();
  } catch (error) {
    try { await stopRealtimeKitRecording(context.env, recording.id); } catch {}
    throw error;
  }
  return { recordingId: recording.id, startedAt };
}

export const onRequestGet = async (context: AppContext) => {
  const id = context.params.id || "";
  return getRecordingStatus(context, "lecture", id);
};

export const onRequestPost = async (context: AppContext) => {
  if (!validSameOrigin(context.request)) return json({ error: "Invalid request origin." }, 403);
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const id = context.params.id || "";
  const session = await context.env.DB.prepare(
    "SELECT id, owner_id, realtimekit_meeting_id, status, recording_id, recording_status FROM lecture_sessions WHERE id = ? LIMIT 1"
  ).bind(id).first<LectureSession>();
  if (!session) return json({ error: "This lecture could not be found." }, 404);
  let action = "";
  try {
    const body = await context.request.json() as { action?: unknown };
    action = typeof body.action === "string" ? body.action : "";
  } catch {}
  if (action === "save-to-drive") return requestRecordingDriveCopy(context, user, "lecture", id);
  if (action !== "start" && action !== "stop") return json({ error: "Choose whether to start, stop or save the recording." }, 400);
  if (session.owner_id !== user.id) return json({ error: "Only the lecturer can control this recording." }, 403);

  if (action === "start") {
    if (session.status !== "live") return json({ error: "Start the live lecture before recording it." }, 409);
    if (["recording", "uploading", "sharing"].includes(session.recording_status)) {
      return json({ error: "A recording is already in progress or being delivered." }, 409);
    }
    try {
      const last = await context.env.DB.prepare(
        "SELECT COALESCE(MAX(segment_number), 0) AS segment_number FROM lecture_recording_segments WHERE lecture_id = ?"
      ).bind(id).first<{ segment_number: number }>();
      const nextNumber = Number(last?.segment_number || 0) + 1;
      const segment = await startLectureSegment(context, session, nextNumber);
      await context.env.DB.prepare(
        "UPDATE lecture_sessions SET recording_id = ?, recording_status = 'recording', recording_auto_continue = 1, recording_rotation_locked_until = 0, recording_file_id = NULL, recording_web_view_link = NULL, recording_file_name = NULL, recording_size_bytes = NULL, recording_duration_seconds = NULL, recording_download_url = NULL, recording_r2_key = NULL, recording_expires_at = NULL, recording_error = NULL, recording_started_at = ?, recording_completed_at = NULL, updated_at = unixepoch() WHERE id = ? AND owner_id = ?"
      ).bind(segment.recordingId, segment.startedAt, id, user.id).run();
      return json({ ok: true, status: "recording", recordingId: segment.recordingId, segmentNumber: nextNumber, autoSaving: true });
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Recording could not be started.";
      return json({ error: detail.slice(0, 220) }, 502);
    }
  }

  if (!session.recording_id || !["recording", "paused"].includes(session.recording_status)) {
    return json({ error: "There is no active recording to stop." }, 409);
  }
  await context.env.DB.prepare(
    "UPDATE lecture_sessions SET recording_auto_continue = 0, recording_rotation_locked_until = 0, recording_status = 'uploading', updated_at = unixepoch() WHERE id = ? AND owner_id = ? AND recording_id = ?"
  ).bind(id, user.id, session.recording_id).run();
  try {
    await stopRealtimeKitRecording(context.env, session.recording_id);
    await context.env.DB.prepare(
      "UPDATE lecture_recording_segments SET status = 'uploading', stopped_at = COALESCE(stopped_at, unixepoch()), updated_at = unixepoch() WHERE lecture_id = ? AND recording_id = ?"
    ).bind(id, session.recording_id).run();
    return json({ ok: true, status: "uploading" });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Recording could not be stopped.";
    await context.env.DB.prepare(
      "UPDATE lecture_recording_segments SET status = 'stop_pending', recording_error = ?, updated_at = unixepoch() WHERE lecture_id = ? AND recording_id = ? AND status IN ('recording','paused','stop_pending')"
    ).bind(detail.slice(0, 300), id, session.recording_id).run();
    return json({ error: "ClerkME has queued a retry for the recording stop. Keep the lecture open while it retries." }, 502);
  }
};
