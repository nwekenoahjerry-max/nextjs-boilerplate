import { json, requireUser, isResponse, validSameOrigin, type AppContext } from "../../../_lib/auth";
import { getRecordingStatus, requestRecordingDriveCopy } from "../../../_lib/recordings";
import { startRealtimeKitRecording, stopRealtimeKitRecording } from "../../../_lib/realtimekit";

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
  ).bind(id).first<{
    id: string; owner_id: string; realtimekit_meeting_id: string; status: string;
    recording_id: string | null; recording_status: string;
  }>();
  if (!session) return json({ error: "This lecture could not be found." }, 404);
  if (action !== "save-to-drive" && session.owner_id !== user.id) return json({ error: "Only the lecturer can control this recording." }, 403);

  let action = "";
  try {
    const body = await context.request.json() as { action?: unknown };
    action = typeof body.action === "string" ? body.action : "";
  } catch {}
  if (action === "save-to-drive") return requestRecordingDriveCopy(context, user, "lecture", id);
  if (action !== "start" && action !== "stop") return json({ error: "Choose whether to start, stop or save the recording." }, 400);

  if (action === "start") {
    if (session.status !== "live") return json({ error: "Start the live lecture before recording it." }, 409);
    if (["recording", "uploading", "sharing"].includes(session.recording_status)) {
      return json({ error: "A recording is already in progress or being delivered." }, 409);
    }
    try {
      const recording = await startRealtimeKitRecording(context.env, session.realtimekit_meeting_id);
      if (!recording.id) throw new Error("RealtimeKit did not return a recording ID.");
      await context.env.DB.prepare(
        "UPDATE lecture_sessions SET recording_id = ?, recording_status = 'recording', recording_file_id = NULL, recording_web_view_link = NULL, recording_file_name = NULL, recording_size_bytes = NULL, recording_duration_seconds = NULL, recording_download_url = NULL, recording_r2_key = NULL, recording_expires_at = NULL, recording_error = NULL, recording_started_at = unixepoch(), recording_completed_at = NULL, updated_at = unixepoch() WHERE id = ? AND owner_id = ?"
      ).bind(recording.id, id, user.id).run();
      return json({ ok: true, status: "recording", recordingId: recording.id });
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Recording could not be started.";
      return json({ error: detail.slice(0, 220) }, 502);
    }
  }

  if (!session.recording_id || session.recording_status !== "recording") {
    return json({ error: "There is no active recording to stop." }, 409);
  }
  try {
    await stopRealtimeKitRecording(context.env, session.recording_id);
    await context.env.DB.prepare(
      "UPDATE lecture_sessions SET recording_status = 'uploading', updated_at = unixepoch() WHERE id = ? AND owner_id = ?"
    ).bind(id, user.id).run();
    return json({ ok: true, status: "uploading" });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Recording could not be stopped.";
    return json({ error: detail.slice(0, 220) }, 502);
  }
};
