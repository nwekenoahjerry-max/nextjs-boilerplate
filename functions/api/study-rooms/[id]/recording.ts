import { json, requireUser, isResponse, validSameOrigin, type AppContext } from "../../../_lib/auth";
import { getRecordingStatus, requestRecordingDriveCopy } from "../../../_lib/recordings";
import { startRealtimeKitRecording, stopRealtimeKitRecording } from "../../../_lib/realtimekit";

const validId = (id: string) => /^[a-f0-9-]{36}$/i.test(id);
const SEGMENT_SECONDS = 240;
const RECORDING_MAX_SECONDS = 600;

type RecordingRoom = {
  id: string;
  owner_id: string;
  realtimekit_meeting_id: string;
  status: string;
  recording_id: string | null;
  recording_status: string;
};

type SegmentRow = {
  recording_id: string;
  segment_number: number;
  status: string;
  started_at: number;
};

async function retryPendingStops(context: AppContext, roomId: string) {
  const pending = await context.env.DB.prepare(
    "SELECT recording_id FROM study_room_recording_segments WHERE room_id = ? AND status = 'stop_pending' AND updated_at <= unixepoch() - 30 ORDER BY segment_number ASC LIMIT 10"
  ).bind(roomId).all<{ recording_id: string }>();
  for (const item of pending.results || []) {
    try {
      await stopRealtimeKitRecording(context.env, item.recording_id);
      await context.env.DB.prepare(
        "UPDATE study_room_recording_segments SET status = 'uploading', stopped_at = COALESCE(stopped_at, unixepoch()), recording_error = NULL, updated_at = unixepoch() WHERE recording_id = ? AND status = 'stop_pending'"
      ).bind(item.recording_id).run();
    } catch (error) {
      const detail = error instanceof Error ? error.message : "The recording segment could not be stopped.";
      await context.env.DB.prepare(
        "UPDATE study_room_recording_segments SET recording_error = ?, updated_at = unixepoch() WHERE recording_id = ? AND status = 'stop_pending'"
      ).bind(detail.slice(0, 300), item.recording_id).run();
      console.warn("[Study Rooms] A previous recording segment still needs stopping; next retry is throttled.", {
        roomId, recordingId: item.recording_id, detail: detail.slice(0, 160)
      });
    }
  }
}

async function startSegment(context: AppContext, room: RecordingRoom, segmentNumber: number) {
  const recording = await startRealtimeKitRecording(context.env, room.realtimekit_meeting_id, {
    allowMultipleRecordings: true,
    maxSeconds: RECORDING_MAX_SECONDS
  });
  if (!recording.id) throw new Error("RealtimeKit did not return a recording ID for this segment.");
  const now = Math.floor(Date.now() / 1000);
  try {
    await context.env.DB.prepare(
      "INSERT INTO study_room_recording_segments (recording_id, room_id, segment_number, status, started_at, output_file_name, created_at, updated_at) VALUES (?, ?, ?, 'recording', ?, ?, unixepoch(), unixepoch())"
    ).bind(
      recording.id,
      room.id,
      segmentNumber,
      now,
      typeof recording.output_file_name === "string" ? recording.output_file_name.slice(0, 180) : null
    ).run();
  } catch (error) {
    try { await stopRealtimeKitRecording(context.env, recording.id); } catch {}
    throw error;
  }
  return { recordingId: recording.id, startedAt: now };
}

export const onRequestGet = async (context: AppContext) => {
  const id = context.params.id || "";
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const room = await context.env.DB.prepare(
    "SELECT owner_id FROM study_rooms WHERE id = ? LIMIT 1"
  ).bind(id).first<{ owner_id: string }>();
  if (room?.owner_id === user.id) {
    // The host's normal recording-status poll also retries a failed stop.
    // A 30-second DB throttle prevents a poor connection from hammering the
    // provider while keeping the operation independent of a second button.
    await retryPendingStops(context, id);
  }
  return getRecordingStatus(context, "study_room", id);
};

export const onRequestPost = async (context: AppContext) => {
  if (!validSameOrigin(context.request)) return json({ error: "Invalid request origin." }, 403);
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const id = context.params.id || "";
  if (!validId(id)) return json({ error: "This study room could not be found." }, 404);

  const room = await context.env.DB.prepare(
    "SELECT id, owner_id, realtimekit_meeting_id, status, recording_id, recording_status FROM study_rooms WHERE id = ? LIMIT 1"
  ).bind(id).first<RecordingRoom>();
  if (!room) return json({ error: "This study room could not be found." }, 404);

  let action = "";
  try {
    const body = await context.request.json() as { action?: unknown };
    action = typeof body.action === "string" ? body.action : "";
  } catch {}
  if (action === "save-to-drive") return requestRecordingDriveCopy(context, user, "study_room", id);
  if (!["start", "stop", "checkpoint"].includes(action)) {
    return json({ error: "Choose whether to start, stop, checkpoint or save the recording." }, 400);
  }
  if (room.owner_id !== user.id) return json({ error: "Only the room host can control its recording." }, 403);
  if (room.status === "ended" || room.status === "cancelled") return json({ error: "This room has already ended." }, 409);

  await retryPendingStops(context, id);

  if (action === "start") {
    if (room.status !== "live") return json({ error: "Join the live study room before starting its recording." }, 409);
    if (room.recording_id && ["recording", "paused", "uploading", "sharing"].includes(room.recording_status)) {
      return json({ ok: true, status: room.recording_status, alreadyRunning: true, recordingId: room.recording_id });
    }
    try {
      const last = await context.env.DB.prepare(
        "SELECT COALESCE(MAX(segment_number), 0) AS segment_number FROM study_room_recording_segments WHERE room_id = ?"
      ).bind(id).first<{ segment_number: number }>();
      const nextNumber = Number(last?.segment_number || 0) + 1;
      const segment = await startSegment(context, room, nextNumber);
      await context.env.DB.prepare(
        "UPDATE study_rooms SET recording_id = ?, recording_status = 'recording', recording_auto_continue = 1, recording_rotation_locked_until = 0, recording_file_id = NULL, recording_web_view_link = NULL, recording_file_name = NULL, recording_size_bytes = NULL, recording_duration_seconds = NULL, recording_download_url = NULL, recording_r2_key = NULL, recording_expires_at = NULL, recording_error = NULL, recording_started_at = ?, recording_completed_at = NULL, updated_at = unixepoch() WHERE id = ? AND owner_id = ?"
      ).bind(segment.recordingId, segment.startedAt, id, user.id).run();
      return json({ ok: true, status: "recording", recordingId: segment.recordingId, segmentNumber: nextNumber });
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Recording could not be started.";
      return json({ error: detail.slice(0, 220) }, 502);
    }
  }

  if (action === "checkpoint") {
    if (room.status !== "live") return json({ ok: false, skipped: true, reason: "room_not_live" });
    if (!room.recording_id) return json({ ok: false, skipped: true, reason: "no_active_segment" });
    const active = await context.env.DB.prepare(
      "SELECT recording_id, segment_number, status, started_at FROM study_room_recording_segments WHERE room_id = ? AND recording_id = ? LIMIT 1"
    ).bind(id, room.recording_id).first<SegmentRow>();
    if (!active) {
      // A room that started before rolling segments were introduced is
      // adopted as segment one without disturbing its existing provider job.
      const now = Math.floor(Date.now() / 1000);
      await context.env.DB.prepare(
        "INSERT OR IGNORE INTO study_room_recording_segments (recording_id, room_id, segment_number, status, started_at, created_at, updated_at) VALUES (?, ?, 1, ?, COALESCE((SELECT recording_started_at FROM study_rooms WHERE id = ?), ?), unixepoch(), unixepoch())"
      ).bind(room.recording_id, id, room.recording_status, id, now).run();
      return json({ ok: true, adopted: true, skipped: true });
    }
    if (!["recording", "paused"].includes(active.status)) {
      return json({ ok: true, skipped: true, reason: "segment_not_recording" });
    }
    const now = Math.floor(Date.now() / 1000);
    if (now - active.started_at < SEGMENT_SECONDS) {
      return json({ ok: true, skipped: true, nextCheckpointIn: SEGMENT_SECONDS - (now - active.started_at) });
    }

    // Start the replacement before stopping the old capture. RealtimeKit
    // allows concurrent recordings for a single meeting when explicitly set.
    const nextNumber = active.segment_number + 1;
    let next: { recordingId: string; startedAt: number };
    try {
      next = await startSegment(context, room, nextNumber);
    } catch (error) {
      const detail = error instanceof Error ? error.message : "The next recording segment could not be started.";
      console.error("[Study Rooms] Rolling recording checkpoint failed to start.", { roomId: id, detail: detail.slice(0, 180) });
      return json({ error: "The current recording is still active. ClerkME could not start the next saved segment yet; it will retry at the next checkpoint." }, 502);
    }
    const updated = await context.env.DB.prepare(
      "UPDATE study_rooms SET recording_id = ?, recording_status = 'recording', recording_started_at = ?, updated_at = unixepoch() WHERE id = ? AND owner_id = ? AND recording_id = ?"
    ).bind(next.recordingId, next.startedAt, id, user.id, active.recording_id).run() as { meta?: { changes?: number } };
    if (!updated?.meta?.changes) {
      await context.env.DB.prepare("DELETE FROM study_room_recording_segments WHERE recording_id = ?").bind(next.recordingId).run();
      try { await stopRealtimeKitRecording(context.env, next.recordingId); } catch {}
      return json({ ok: true, skipped: true, reason: "another_checkpoint_won" });
    }
    try {
      await stopRealtimeKitRecording(context.env, active.recording_id);
      await context.env.DB.prepare(
        "UPDATE study_room_recording_segments SET status = 'uploading', stopped_at = unixepoch(), updated_at = unixepoch() WHERE recording_id = ?"
      ).bind(active.recording_id).run();
    } catch (error) {
      const detail = error instanceof Error ? error.message : "The previous segment could not be stopped.";
      await context.env.DB.prepare(
        "UPDATE study_room_recording_segments SET status = 'stop_pending', recording_error = ?, updated_at = unixepoch() WHERE recording_id = ?"
      ).bind(detail.slice(0, 300), active.recording_id).run();
      console.error("[Study Rooms] Previous segment stop will be retried.", { roomId: id, recordingId: active.recording_id, detail: detail.slice(0, 180) });
    }
    return json({ ok: true, status: "recording", currentSegment: nextNumber, savedSegment: active.segment_number });
  }

  if (!room.recording_id || !["recording", "paused"].includes(room.recording_status)) {
    return json({ error: "There is no active recording to stop." }, 409);
  }
  await context.env.DB.prepare(
    "UPDATE study_rooms SET recording_auto_continue = 0, recording_rotation_locked_until = 0, recording_status = 'uploading', updated_at = unixepoch() WHERE id = ? AND owner_id = ? AND recording_id = ?"
  ).bind(id, user.id, room.recording_id).run();
  try {
    await stopRealtimeKitRecording(context.env, room.recording_id);
    await context.env.DB.prepare(
      "UPDATE study_room_recording_segments SET status = 'uploading', stopped_at = COALESCE(stopped_at, unixepoch()), updated_at = unixepoch() WHERE room_id = ? AND recording_id = ?"
    ).bind(id, room.recording_id).run();
    return json({ ok: true, status: "uploading" });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Recording could not be stopped.";
    await context.env.DB.prepare(
      "UPDATE study_room_recording_segments SET status = 'stop_pending', recording_error = ?, updated_at = unixepoch() WHERE room_id = ? AND recording_id = ? AND status IN ('recording','paused','stop_pending')"
    ).bind(detail.slice(0, 300), id, room.recording_id).run();
    return json({ error: "ClerkME has queued a retry for the recording stop. Keep the meeting open while it retries." }, 502);
  }
};
