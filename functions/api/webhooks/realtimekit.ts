import type { AppContext } from "../../_lib/auth";
import { startRealtimeKitRecording, stopRealtimeKitRecording } from "../../_lib/realtimekit";

const ROOM_RECORDING_SEGMENT_SECONDS = 600;
const LECTURE_RECORDING_SEGMENT_SECONDS = 240;

function toArrayBuffer(value: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(value.byteLength);
  copy.set(value);
  return copy.buffer;
}

type RecordingEvent = {
  event?: string;
  recording?: {
    id?: string;
    recordingId?: string;
    status?: string;
    downloadUrl?: string;
    downloadUrlExpiry?: string;
    fileSize?: number | string;
    outputFileName?: string;
    recordingDuration?: number;
    meetingId?: string;
  };
  meeting?: {
    id?: string;
    status?: string;
    endedAt?: string;
  };
};

async function verifyRealtimeKitSignature(body: ArrayBuffer, signature: string): Promise<boolean> {
  const response = await fetch("https://api.realtime.cloudflare.com/.well-known/webhooks.json", {
    headers: { Accept: "application/json" }
  });
  if (!response.ok) return false;
  const payload = await response.json().catch(() => ({})) as { data?: { publicKey?: string } };
  const pem = payload.data?.publicKey;
  if (!pem) return false;
  const base64Key = pem
    .replace(/\\n/g, "\n")
    .replace(/-----BEGIN PUBLIC KEY-----/g, "")
    .replace(/-----END PUBLIC KEY-----/g, "")
    .replace(/\s+/g, "");
  const binary = atob(base64Key);
  const keyBytes = Uint8Array.from(binary, character => character.charCodeAt(0));
  const key = await crypto.subtle.importKey("spki", toArrayBuffer(keyBytes), {
    name: "RSASSA-PKCS1-v1_5",
    hash: "SHA-256"
  }, false, ["verify"]);
  const signatureBytes = Uint8Array.from(atob(signature), character => character.charCodeAt(0));
  return crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, toArrayBuffer(signatureBytes), body);
}

async function startNextLectureSegment(context: AppContext, lecture: {
  id: string;
  owner_id: string;
  realtimekit_meeting_id: string;
  recording_id: string | null;
}, finishedRecordingId: string) {
  const now = Math.floor(Date.now() / 1000);
  const lease = await context.env.DB.prepare(
    "UPDATE lecture_sessions SET recording_rotation_locked_until = ? WHERE id = ? AND status = 'live' AND recording_auto_continue = 1 AND recording_id = ? AND COALESCE(recording_rotation_locked_until, 0) < ?"
  ).bind(now + 90, lecture.id, finishedRecordingId, now).run() as { meta?: { changes?: number } };
  if (!lease?.meta?.changes) return { started: false, skipped: true };
  let nextRecordingId = "";
  try {
    const latest = await context.env.DB.prepare(
      "SELECT COALESCE(MAX(segment_number), 0) AS segment_number FROM lecture_recording_segments WHERE lecture_id = ?"
    ).bind(lecture.id).first<{ segment_number: number }>();
    const segmentNumber = Number(latest?.segment_number || 0) + 1;
    const recording = await startRealtimeKitRecording(context.env, lecture.realtimekit_meeting_id, {
      allowMultipleRecordings: true,
      maxSeconds: LECTURE_RECORDING_SEGMENT_SECONDS
    });
    if (!recording.id) throw new Error("RealtimeKit did not return the next Lecture Hall recording segment.");
    nextRecordingId = recording.id;
    const startedAt = Math.floor(Date.now() / 1000);
    await context.env.DB.prepare(
      "INSERT INTO lecture_recording_segments (recording_id, lecture_id, segment_number, status, started_at, output_file_name, created_at, updated_at) VALUES (?, ?, ?, 'recording', ?, ?, unixepoch(), unixepoch())"
    ).bind(
      nextRecordingId, lecture.id, segmentNumber, startedAt,
      typeof recording.output_file_name === "string" ? recording.output_file_name.slice(0, 180) : null
    ).run();
    const updated = await context.env.DB.prepare(
      "UPDATE lecture_sessions SET recording_id = ?, recording_status = 'recording', recording_started_at = ?, recording_rotation_locked_until = 0, recording_error = NULL, updated_at = unixepoch() WHERE id = ? AND status = 'live' AND recording_auto_continue = 1 AND recording_id = ?"
    ).bind(nextRecordingId, startedAt, lecture.id, finishedRecordingId).run() as { meta?: { changes?: number } };
    if (!updated?.meta?.changes) {
      await context.env.DB.prepare("DELETE FROM lecture_recording_segments WHERE recording_id = ?").bind(nextRecordingId).run();
      try { await stopRealtimeKitRecording(context.env, nextRecordingId); } catch {}
      return { started: false, skipped: true };
    }
    console.info("[Lecture Hall] Automatic recording segment started.", { lectureId: lecture.id, segmentNumber, recordingId: nextRecordingId });
    return { started: true, recordingId: nextRecordingId, segmentNumber };
  } catch (error) {
    await context.env.DB.prepare(
      "UPDATE lecture_sessions SET recording_rotation_locked_until = 0, recording_error = ?, updated_at = unixepoch() WHERE id = ? AND recording_id = ?"
    ).bind((error instanceof Error ? error.message : "The next lecture recording segment could not be started.").slice(0, 300), lecture.id, finishedRecordingId).run();
    throw error;
  }
}

async function startNextRoomSegment(context: AppContext, room: {
  id: string;
  owner_id: string;
  realtimekit_meeting_id: string;
  recording_id: string | null;
}, finishedRecordingId: string) {
  const now = Math.floor(Date.now() / 1000);
  const lease = await context.env.DB.prepare(
    "UPDATE study_rooms SET recording_rotation_locked_until = ? WHERE id = ? AND status = 'live' AND recording_auto_continue = 1 AND recording_id = ? AND COALESCE(recording_rotation_locked_until, 0) < ?"
  ).bind(now + 90, room.id, finishedRecordingId, now).run() as { meta?: { changes?: number } };
  if (!lease?.meta?.changes) return { started: false, skipped: true };

  let nextRecordingId = "";
  try {
    const latest = await context.env.DB.prepare(
      "SELECT COALESCE(MAX(segment_number), 0) AS segment_number FROM study_room_recording_segments WHERE room_id = ?"
    ).bind(room.id).first<{ segment_number: number }>();
    const segmentNumber = Number(latest?.segment_number || 0) + 1;
    const recording = await startRealtimeKitRecording(context.env, room.realtimekit_meeting_id, {
      allowMultipleRecordings: true,
      maxSeconds: ROOM_RECORDING_SEGMENT_SECONDS
    });
    if (!recording.id) throw new Error("RealtimeKit did not return a new recording ID.");
    nextRecordingId = recording.id;
    const startedAt = Math.floor(Date.now() / 1000);
    await context.env.DB.prepare(
      "INSERT INTO study_room_recording_segments (recording_id, room_id, segment_number, status, started_at, output_file_name, created_at, updated_at) VALUES (?, ?, ?, 'recording', ?, ?, unixepoch(), unixepoch())"
    ).bind(
      nextRecordingId, room.id, segmentNumber, startedAt,
      typeof recording.output_file_name === "string" ? recording.output_file_name.slice(0, 180) : null
    ).run();

    const updated = await context.env.DB.prepare(
      "UPDATE study_rooms SET recording_id = ?, recording_status = 'recording', recording_started_at = ?, recording_rotation_locked_until = 0, recording_error = NULL, updated_at = unixepoch() WHERE id = ? AND status = 'live' AND recording_auto_continue = 1 AND recording_id = ?"
    ).bind(nextRecordingId, startedAt, room.id, finishedRecordingId).run() as { meta?: { changes?: number } };
    if (!updated?.meta?.changes) {
      await context.env.DB.prepare("DELETE FROM study_room_recording_segments WHERE recording_id = ?").bind(nextRecordingId).run();
      try { await stopRealtimeKitRecording(context.env, nextRecordingId); } catch {}
      return { started: false, skipped: true };
    }
    console.info("[Study Rooms] Automatic recording segment started.", {
      roomId: room.id, segmentNumber, recordingId: nextRecordingId
    });
    return { started: true, recordingId: nextRecordingId, segmentNumber };
  } catch (error) {
    await context.env.DB.prepare(
      "UPDATE study_rooms SET recording_rotation_locked_until = 0, recording_error = ?, updated_at = unixepoch() WHERE id = ? AND recording_id = ?"
    ).bind(
      (error instanceof Error ? error.message : "The next recording segment could not be started.").slice(0, 300),
      room.id, finishedRecordingId
    ).run();
    throw error;
  }
}

export const onRequestPost = async (context: AppContext) => {
  const signature = context.request.headers.get("rtk-signature") || "";
  const deliveryId = context.request.headers.get("rtk-uuid") || "";
  if (!signature) return new Response("Missing RealtimeKit signature.", { status: 400 });

  const body = await context.request.arrayBuffer();
  let valid = false;
  try {
    valid = await verifyRealtimeKitSignature(body, signature);
  } catch (error) {
    console.error("[RealtimeKit] Webhook signature verification failed.", error instanceof Error ? error.message : "Unknown error");
  }
  if (!valid) return new Response("Invalid RealtimeKit signature.", { status: 401 });

  let event: RecordingEvent;
  try {
    event = JSON.parse(new TextDecoder().decode(body)) as RecordingEvent;
  } catch {
    return new Response("Invalid event body.", { status: 400 });
  }
  if (event.event === "meeting.ended") {
    const meetingId = event.meeting?.id || "";
    if (!meetingId) return new Response("Meeting ended event is missing its meeting ID.", { status: 400 });
    await context.env.DB.prepare(
      "UPDATE lecture_sessions SET recording_auto_continue = 0, recording_rotation_locked_until = 0, " +
      "recording_status = CASE WHEN EXISTS (SELECT 1 FROM lecture_recording_segments seg WHERE seg.lecture_id = lecture_sessions.id) AND NOT EXISTS (SELECT 1 FROM lecture_recording_segments seg WHERE seg.lecture_id = lecture_sessions.id AND seg.status NOT IN ('ready','error')) THEN CASE WHEN EXISTS (SELECT 1 FROM lecture_recording_segments seg WHERE seg.lecture_id = lecture_sessions.id AND seg.status = 'ready') THEN 'ready' ELSE 'error' END ELSE recording_status END, " +
      "recording_completed_at = CASE WHEN EXISTS (SELECT 1 FROM lecture_recording_segments seg WHERE seg.lecture_id = lecture_sessions.id) AND NOT EXISTS (SELECT 1 FROM lecture_recording_segments seg WHERE seg.lecture_id = lecture_sessions.id AND seg.status NOT IN ('ready','error')) THEN COALESCE(recording_completed_at, unixepoch()) ELSE recording_completed_at END, " +
      "recording_error = CASE WHEN EXISTS (SELECT 1 FROM lecture_recording_segments seg WHERE seg.lecture_id = lecture_sessions.id) AND NOT EXISTS (SELECT 1 FROM lecture_recording_segments seg WHERE seg.lecture_id = lecture_sessions.id AND seg.status NOT IN ('ready','error')) AND NOT EXISTS (SELECT 1 FROM lecture_recording_segments seg WHERE seg.lecture_id = lecture_sessions.id AND seg.status = 'ready') THEN COALESCE(recording_error, 'No recording segments could be saved.') WHEN EXISTS (SELECT 1 FROM lecture_recording_segments seg WHERE seg.lecture_id = lecture_sessions.id) AND NOT EXISTS (SELECT 1 FROM lecture_recording_segments seg WHERE seg.lecture_id = lecture_sessions.id AND seg.status NOT IN ('ready','error')) AND EXISTS (SELECT 1 FROM lecture_recording_segments seg WHERE seg.lecture_id = lecture_sessions.id AND seg.status = 'ready') THEN NULL ELSE recording_error END, " +
      "updated_at = unixepoch() WHERE realtimekit_meeting_id = ?"
    ).bind(meetingId).run();
    await context.env.DB.prepare(
      "UPDATE study_rooms SET status = 'ended', recording_auto_continue = 0, recording_rotation_locked_until = 0, " +
      "recording_status = CASE WHEN EXISTS (SELECT 1 FROM study_room_recording_segments seg WHERE seg.room_id = study_rooms.id) AND NOT EXISTS (SELECT 1 FROM study_room_recording_segments seg WHERE seg.room_id = study_rooms.id AND seg.status NOT IN ('ready','error')) THEN CASE WHEN EXISTS (SELECT 1 FROM study_room_recording_segments seg WHERE seg.room_id = study_rooms.id AND seg.status = 'ready') THEN 'ready' ELSE 'error' END ELSE recording_status END, " +
      "recording_completed_at = CASE WHEN EXISTS (SELECT 1 FROM study_room_recording_segments seg WHERE seg.room_id = study_rooms.id) AND NOT EXISTS (SELECT 1 FROM study_room_recording_segments seg WHERE seg.room_id = study_rooms.id AND seg.status NOT IN ('ready','error')) THEN COALESCE(recording_completed_at, unixepoch()) ELSE recording_completed_at END, " +
      "recording_error = CASE WHEN EXISTS (SELECT 1 FROM study_room_recording_segments seg WHERE seg.room_id = study_rooms.id) AND NOT EXISTS (SELECT 1 FROM study_room_recording_segments seg WHERE seg.room_id = study_rooms.id AND seg.status NOT IN ('ready','error')) AND NOT EXISTS (SELECT 1 FROM study_room_recording_segments seg WHERE seg.room_id = study_rooms.id AND seg.status = 'ready') THEN COALESCE(recording_error, 'No recording parts could be saved.') WHEN EXISTS (SELECT 1 FROM study_room_recording_segments seg WHERE seg.room_id = study_rooms.id) AND NOT EXISTS (SELECT 1 FROM study_room_recording_segments seg WHERE seg.room_id = study_rooms.id AND seg.status NOT IN ('ready','error')) AND EXISTS (SELECT 1 FROM study_room_recording_segments seg WHERE seg.room_id = study_rooms.id AND seg.status = 'ready') THEN NULL ELSE recording_error END, " +
      "ended_at = COALESCE(ended_at, unixepoch()), updated_at = unixepoch() WHERE realtimekit_meeting_id = ? AND status = 'live'"
    ).bind(meetingId).run();
    return new Response(null, { status: 200 });
  }
  if (event.event !== "recording.statusUpdate") return new Response(null, { status: 200 });

  const recording = event.recording;
  const meetingId = recording?.meetingId || "";
  const recordingId = recording?.recordingId || recording?.id || "";
  const status = recording?.status || "";
  if (!meetingId || !recordingId || !status) return new Response("Incomplete recording event.", { status: 400 });

  const lecture = await context.env.DB.prepare(
    "SELECT id, owner_id, realtimekit_meeting_id, recording_id, status, ends_at, recording_auto_continue, recording_rotation_locked_until FROM lecture_sessions WHERE realtimekit_meeting_id = ? LIMIT 1"
  ).bind(meetingId).first<{
    id: string; owner_id: string; realtimekit_meeting_id: string; recording_id: string | null;
    status: string; ends_at: number; recording_auto_continue: number; recording_rotation_locked_until: number;
  }>();
  const room = lecture ? null : await context.env.DB.prepare(
    "SELECT id, owner_id, realtimekit_meeting_id, recording_id, recording_started_at, status, ends_at, recording_auto_continue, recording_rotation_locked_until FROM study_rooms WHERE realtimekit_meeting_id = ? LIMIT 1"
  ).bind(meetingId).first<{
    id: string; owner_id: string; realtimekit_meeting_id: string; recording_id: string | null; recording_started_at: number | null;
    status: string; ends_at: number; recording_auto_continue: number; recording_rotation_locked_until: number;
  }>();
  const session = lecture || room;
  if (!session) return new Response(null, { status: 200 });

  const isStudyRoom = Boolean(room);
  const sessionTable = isStudyRoom ? "study_rooms" : "lecture_sessions";
  const jobTable = isStudyRoom ? "study_room_recording_jobs" : "lecture_recording_jobs";
  const sessionIdColumn = isStudyRoom ? "room_id" : "lecture_id";
  let segment = isStudyRoom
    ? await context.env.DB.prepare(
      "SELECT recording_id, segment_number FROM study_room_recording_segments WHERE room_id = ? AND recording_id = ? LIMIT 1"
    ).bind(session.id, recordingId).first<{ recording_id: string; segment_number: number }>()
    : await context.env.DB.prepare(
      "SELECT recording_id, segment_number FROM lecture_recording_segments WHERE lecture_id = ? AND recording_id = ? LIMIT 1"
    ).bind(session.id, recordingId).first<{ recording_id: string; segment_number: number }>();

  // Adopt an in-flight recording created by the pre-checkpoint flow. This is
  // important during rollout: its first UPLOADING/UPLOADED event must enter
  // the same durable segment pipeline instead of being mistaken as obsolete.
  if (isStudyRoom && room && !segment && room.recording_id === recordingId) {
    const latest = await context.env.DB.prepare(
      "SELECT COALESCE(MAX(segment_number), 0) AS segment_number FROM study_room_recording_segments WHERE room_id = ?"
    ).bind(room.id).first<{ segment_number: number }>();
    const segmentNumber = Number(latest?.segment_number || 0) + 1;
    await context.env.DB.prepare(
      "INSERT OR IGNORE INTO study_room_recording_segments (recording_id, room_id, segment_number, status, started_at, created_at, updated_at) VALUES (?, ?, ?, 'recording', ?, unixepoch(), unixepoch())"
    ).bind(recordingId, room.id, segmentNumber, Number(room.recording_started_at || Math.floor(Date.now() / 1000))).run();
    segment = { recording_id: recordingId, segment_number: segmentNumber };
  }

  if (session.recording_id !== recordingId && !segment) return new Response(null, { status: 200 });

  if (status === "ERRORED") {
    if (segment) {
      const segmentTable = isStudyRoom ? "study_room_recording_segments" : "lecture_recording_segments";
      const segmentIdColumn = isStudyRoom ? "room_id" : "lecture_id";
      await context.env.DB.prepare(
        "UPDATE " + segmentTable + " SET status = 'error', recording_error = 'RealtimeKit could not produce this recording segment.', updated_at = unixepoch() WHERE " + segmentIdColumn + " = ? AND recording_id = ?"
      ).bind(session.id, recordingId).run();
      const canContinue = session.status === "live" && Number(session.recording_auto_continue) === 1
        && Number(session.ends_at || 0) > Math.floor(Date.now() / 1000) && event.meeting?.status === "LIVE";
      if (canContinue) {
        try {
          if (isStudyRoom && room) await startNextRoomSegment(context, room, recordingId);
          else if (lecture) await startNextLectureSegment(context, lecture, recordingId);
        } catch (error) {
          console.error("[RealtimeKit] Recovery after a failed recording segment could not start.", {
            sessionId: session.id, recordingId,
            detail: error instanceof Error ? error.message.slice(0, 180) : "Unknown error"
          });
          return new Response("ClerkME could not restart recording after a segment error.", { status: 503 });
        }
      }
    }
    if (isStudyRoom && room && Number(room.recording_auto_continue) === 0) {
      await context.env.DB.prepare(
        "UPDATE study_rooms SET " +
        "recording_status = CASE WHEN NOT EXISTS (SELECT 1 FROM study_room_recording_segments seg WHERE seg.room_id = study_rooms.id AND seg.status NOT IN ('ready','error')) THEN CASE WHEN EXISTS (SELECT 1 FROM study_room_recording_segments seg WHERE seg.room_id = study_rooms.id AND seg.status = 'ready') THEN 'ready' ELSE 'error' END ELSE recording_status END, " +
        "recording_completed_at = CASE WHEN NOT EXISTS (SELECT 1 FROM study_room_recording_segments seg WHERE seg.room_id = study_rooms.id AND seg.status NOT IN ('ready','error')) THEN COALESCE(recording_completed_at, unixepoch()) ELSE recording_completed_at END, " +
        "recording_error = CASE WHEN NOT EXISTS (SELECT 1 FROM study_room_recording_segments seg WHERE seg.room_id = study_rooms.id AND seg.status NOT IN ('ready','error')) AND NOT EXISTS (SELECT 1 FROM study_room_recording_segments seg WHERE seg.room_id = study_rooms.id AND seg.status = 'ready') THEN 'No recording parts could be saved.' WHEN NOT EXISTS (SELECT 1 FROM study_room_recording_segments seg WHERE seg.room_id = study_rooms.id AND seg.status NOT IN ('ready','error')) AND EXISTS (SELECT 1 FROM study_room_recording_segments seg WHERE seg.room_id = study_rooms.id AND seg.status = 'ready') THEN NULL ELSE recording_error END, " +
        "updated_at = unixepoch() WHERE id = ?"
      ).bind(session.id).run();
    } else if (session.recording_id === recordingId) {
      await context.env.DB.prepare(
        "UPDATE " + sessionTable + " SET recording_status = 'error', recording_error = 'RealtimeKit could not produce the recording.', updated_at = unixepoch() WHERE id = ? AND recording_id = ?"
      ).bind(session.id, recordingId).run();
    }
    return new Response(null, { status: 200 });
  }

  if (status === "UPLOADED") {
    const downloadUrl = recording?.downloadUrl || "";
    const fileSize = Number(recording?.fileSize || 0);
    if (!downloadUrl.startsWith("https://") || !Number.isSafeInteger(fileSize) || fileSize <= 0) {
      return new Response("Uploaded recording event is missing a valid download URL or file size.", { status: 500 });
    }
    const expiryMs = recording?.downloadUrlExpiry ? Date.parse(recording.downloadUrlExpiry) : NaN;
    const sourceExpiresAt = Number.isFinite(expiryMs)
      ? Math.floor(expiryMs / 1000)
      : Math.floor(Date.now() / 1000) + 6 * 24 * 60 * 60;

    const jobId = crypto.randomUUID();
    if (isStudyRoom) {
      await context.env.DB.prepare(
        "INSERT OR IGNORE INTO " + jobTable + " (id, recording_id, " + sessionIdColumn + ", download_url, file_size_bytes, duration_seconds, output_file_name, source_expires_at, status, attempts, next_attempt_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'queued', 0, unixepoch(), unixepoch(), unixepoch())"
      ).bind(
        jobId, recordingId, session.id, downloadUrl, fileSize,
        Number(recording?.recordingDuration) || null,
        typeof recording?.outputFileName === "string" ? recording.outputFileName.slice(0, 180) : null,
        sourceExpiresAt
      ).run();
      if (segment) {
        await context.env.DB.prepare(
          "UPDATE study_room_recording_segments SET status = 'uploading', stopped_at = COALESCE(stopped_at, unixepoch()), download_url = ?, source_expires_at = ?, file_size_bytes = ?, duration_seconds = ?, output_file_name = ?, recording_error = NULL, updated_at = unixepoch() WHERE room_id = ? AND recording_id = ?"
        ).bind(
          downloadUrl, sourceExpiresAt, fileSize,
          Number(recording?.recordingDuration) || null,
          typeof recording?.outputFileName === "string" ? recording.outputFileName.slice(0, 180) : null,
          session.id, recordingId
        ).run();
      }
    } else {
      await context.env.DB.prepare(
        "INSERT OR IGNORE INTO " + jobTable + " (id, recording_id, " + sessionIdColumn + ", download_url, file_size_bytes, duration_seconds, output_file_name, source_expires_at, status, attempts, next_attempt_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'queued', 0, unixepoch(), unixepoch(), unixepoch())"
      ).bind(
        jobId, recordingId, session.id, downloadUrl, fileSize,
        Number(recording?.recordingDuration) || null,
        typeof recording?.outputFileName === "string" ? recording.outputFileName.slice(0, 180) : null,
        sourceExpiresAt
      ).run();
      if (segment) {
        await context.env.DB.prepare(
          "UPDATE lecture_recording_segments SET status = 'uploading', stopped_at = COALESCE(stopped_at, unixepoch()), download_url = ?, source_expires_at = ?, file_size_bytes = ?, duration_seconds = ?, output_file_name = ?, recording_error = NULL, updated_at = unixepoch() WHERE lecture_id = ? AND recording_id = ?"
        ).bind(downloadUrl, sourceExpiresAt, fileSize, Number(recording?.recordingDuration) || null,
          typeof recording?.outputFileName === "string" ? recording.outputFileName.slice(0, 180) : null,
          session.id, recordingId).run();
      }
    }

    if (deliveryId) {
      await context.env.DB.prepare(
        "INSERT OR IGNORE INTO realtimekit_webhook_events (delivery_id, event_type, received_at) VALUES (?, ?, unixepoch())"
      ).bind(deliveryId, event.event).run();
    }
    if (session.recording_id === recordingId) {
      await context.env.DB.prepare(
        "UPDATE " + sessionTable + " SET recording_id = ?, recording_status = 'uploading', recording_error = NULL, updated_at = unixepoch() WHERE id = ? AND recording_id = ?"
      ).bind(recordingId, session.id, recordingId).run();
    }
    return new Response(null, { status: 202 });
  }

  const mappedStatus = status === "RECORDING" || status === "INVOKED"
    ? "recording"
    : status === "UPLOADING" ? "uploading"
    : status === "PAUSED" ? "paused"
    : "uploading";

  if (segment) {
    const segmentTable = isStudyRoom ? "study_room_recording_segments" : "lecture_recording_segments";
    const segmentIdColumn = isStudyRoom ? "room_id" : "lecture_id";
    await context.env.DB.prepare(
      "UPDATE " + segmentTable + " SET status = ?, stopped_at = CASE WHEN ? = 'uploading' THEN COALESCE(stopped_at, unixepoch()) ELSE stopped_at END, updated_at = unixepoch() WHERE " + segmentIdColumn + " = ? AND recording_id = ?"
    ).bind(mappedStatus, mappedStatus, session.id, recordingId).run();

    // RealtimeKit finalises each bounded segment independently. Start its
    // replacement on the server before the previous upload finishes.
    if (status === "UPLOADING" && event.meeting?.status === "LIVE"
      && session.status === "live" && Number(session.recording_auto_continue) === 1
      && Number(session.ends_at || 0) > Math.floor(Date.now() / 1000)) {
      try {
        if (isStudyRoom && room) await startNextRoomSegment(context, room, recordingId);
        else if (lecture) await startNextLectureSegment(context, lecture, recordingId);
      } catch (error) {
        console.error("[RealtimeKit] Automatic segment rollover failed.", {
          sessionId: session.id, recordingId,
          detail: error instanceof Error ? error.message.slice(0, 180) : "Unknown error"
        });
        return new Response("The next recording segment could not be started.", { status: 503 });
      }
    }
  }
  if (session.recording_id === recordingId) {
    await context.env.DB.prepare(
      "UPDATE " + sessionTable + " SET recording_id = ?, recording_status = ?, updated_at = unixepoch() WHERE id = ? AND recording_id = ?"
    ).bind(recordingId, mappedStatus, session.id, recordingId).run();
  }
  return new Response(null, { status: 200 });
};
