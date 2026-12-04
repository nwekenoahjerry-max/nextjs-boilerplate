const RETENTION_SECONDS = 7 * 24 * 60 * 60;
const MAX_RECORDING_BYTES = 2_000_000_000;

const safeFileName = (value: string, fallback: string) => (value || fallback).replace(/[^a-z0-9 _.-]/gi, "").replace(/\s+/g, " ").trim().slice(0, 140) || fallback;
async function claimJob(env: any, table: string, idColumn: string, recordingType: 'lecture' | 'study_room') {
  const sql =
    "UPDATE " + table + " SET status = 'processing', attempts = attempts + 1, locked_until = unixepoch() + 1800, updated_at = unixepoch() " +
    "WHERE id = (SELECT id FROM " + table + " WHERE ((status IN ('queued','retry','sharing') AND next_attempt_at <= unixepoch()) " +
    "OR (status = 'processing' AND COALESCE(locked_until, 0) < unixepoch())) ORDER BY created_at ASC LIMIT 1) " +
    "RETURNING id, recording_id, " + idColumn + " AS session_id, download_url, file_size_bytes, duration_seconds, output_file_name, source_expires_at, attempts";
  return env.DB.prepare(sql).first().then((job: any) => job ? { ...job, recording_type: recordingType } : null);
}

async function settleLectureRecording(env: any, lectureId: string) {
  await env.DB.prepare(
    "UPDATE lecture_sessions SET " +
    "recording_status = CASE WHEN recording_auto_continue = 0 AND NOT EXISTS (SELECT 1 FROM lecture_recording_segments seg WHERE seg.lecture_id = lecture_sessions.id AND seg.status NOT IN ('ready','error')) THEN CASE WHEN EXISTS (SELECT 1 FROM lecture_recording_segments seg WHERE seg.lecture_id = lecture_sessions.id AND seg.status = 'ready') THEN 'ready' ELSE 'error' END ELSE recording_status END, " +
    "recording_completed_at = CASE WHEN recording_auto_continue = 0 AND NOT EXISTS (SELECT 1 FROM lecture_recording_segments seg WHERE seg.lecture_id = lecture_sessions.id AND seg.status NOT IN ('ready','error')) THEN COALESCE(recording_completed_at, unixepoch()) ELSE recording_completed_at END, " +
    "recording_error = CASE WHEN recording_auto_continue = 0 AND NOT EXISTS (SELECT 1 FROM lecture_recording_segments seg WHERE seg.lecture_id = lecture_sessions.id AND seg.status NOT IN ('ready','error')) AND NOT EXISTS (SELECT 1 FROM lecture_recording_segments seg WHERE seg.lecture_id = lecture_sessions.id AND seg.status = 'ready') THEN COALESCE(recording_error, 'No recording segments could be saved.') WHEN recording_auto_continue = 0 AND NOT EXISTS (SELECT 1 FROM lecture_recording_segments seg WHERE seg.lecture_id = lecture_sessions.id AND seg.status NOT IN ('ready','error')) AND EXISTS (SELECT 1 FROM lecture_recording_segments seg WHERE seg.lecture_id = lecture_sessions.id AND seg.status = 'ready') THEN NULL ELSE recording_error END, " +
    "updated_at = unixepoch() WHERE id = ?"
  ).bind(lectureId).run();
}

async function settleStudyRoomRecording(env: any, roomId: string) {
  await env.DB.prepare(
    "UPDATE study_rooms SET " +
    "recording_status = CASE WHEN recording_auto_continue = 0 AND NOT EXISTS (SELECT 1 FROM study_room_recording_segments seg WHERE seg.room_id = study_rooms.id AND seg.status NOT IN ('ready','error')) THEN CASE WHEN EXISTS (SELECT 1 FROM study_room_recording_segments seg WHERE seg.room_id = study_rooms.id AND seg.status = 'ready') THEN 'ready' ELSE 'error' END ELSE recording_status END, " +
    "recording_completed_at = CASE WHEN recording_auto_continue = 0 AND NOT EXISTS (SELECT 1 FROM study_room_recording_segments seg WHERE seg.room_id = study_rooms.id AND seg.status NOT IN ('ready','error')) THEN COALESCE(recording_completed_at, unixepoch()) ELSE recording_completed_at END, " +
    "recording_error = CASE WHEN recording_auto_continue = 0 AND NOT EXISTS (SELECT 1 FROM study_room_recording_segments seg WHERE seg.room_id = study_rooms.id AND seg.status NOT IN ('ready','error')) AND NOT EXISTS (SELECT 1 FROM study_room_recording_segments seg WHERE seg.room_id = study_rooms.id AND seg.status = 'ready') THEN COALESCE(recording_error, 'No recording parts could be saved.') WHEN recording_auto_continue = 0 AND NOT EXISTS (SELECT 1 FROM study_room_recording_segments seg WHERE seg.room_id = study_rooms.id AND seg.status NOT IN ('ready','error')) AND EXISTS (SELECT 1 FROM study_room_recording_segments seg WHERE seg.room_id = study_rooms.id AND seg.status = 'ready') THEN NULL ELSE recording_error END, " +
    "updated_at = unixepoch() WHERE id = ?"
  ).bind(roomId).run();
}

async function markJobFailure(env: any, job: any, table: string, sessionTable: string, idColumn: string, message: string, isSegment = false) {
  const detail = String(message || "Recording transfer failed.").slice(0, 500);
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = Number(job.source_expires_at || 0);
  const sourceExpired = expiresAt > 0 && expiresAt <= now;
  const legacyAttemptsExhausted = !expiresAt && job.attempts >= 6;

  if (sourceExpired || legacyAttemptsExhausted) {
    await env.DB.prepare("UPDATE " + table + " SET status = 'failed', download_url = '', locked_until = NULL, last_error = ?, updated_at = unixepoch() WHERE id = ?")
      .bind(sourceExpired ? "The provider's temporary recording download expired before ClerkME could copy it. " + detail : detail, job.id).run();
    if (isSegment) {
      const segmentTable = job.recording_type === "lecture" ? "lecture_recording_segments" : "study_room_recording_segments";
      const segmentIdColumn = job.recording_type === "lecture" ? "lecture_id" : "room_id";
      await env.DB.prepare(
        "UPDATE " + segmentTable + " SET status = 'error', recording_error = ?, updated_at = unixepoch() WHERE " + segmentIdColumn + " = ? AND recording_id = ?"
      ).bind(detail, job.session_id, job.recording_id).run();
      if (job.recording_type === "lecture") await settleLectureRecording(env, job.session_id);
      else await settleStudyRoomRecording(env, job.session_id);
    } else {
      await env.DB.prepare("UPDATE " + sessionTable + " SET recording_status = 'error', recording_error = ?, updated_at = unixepoch() WHERE id = ?")
        .bind(detail, job.session_id).run();
    }
    return;
  }

  // Keep retrying while the provider's source file is still retained.
  // The host's browser and connection are not involved in this server worker.
  const delay = Math.min(900, 30 * (2 ** Math.min(5, Math.max(0, job.attempts - 1))));
  await env.DB.prepare("UPDATE " + table + " SET status = 'retry', next_attempt_at = unixepoch() + ?, locked_until = NULL, last_error = ?, updated_at = unixepoch() WHERE id = ?")
    .bind(delay, detail, job.id).run();
  if (isSegment) {
    const segmentTable = job.recording_type === "lecture" ? "lecture_recording_segments" : "study_room_recording_segments";
    const segmentIdColumn = job.recording_type === "lecture" ? "lecture_id" : "room_id";
    await env.DB.prepare(
      "UPDATE " + segmentTable + " SET status = 'retry', recording_error = ?, updated_at = unixepoch() WHERE " + segmentIdColumn + " = ? AND recording_id = ?"
    ).bind(detail, job.session_id, job.recording_id).run();
  } else {
    await env.DB.prepare("UPDATE " + sessionTable + " SET recording_status = 'uploading', recording_error = ?, updated_at = unixepoch() WHERE id = ?")
      .bind(detail, job.session_id).run();
  }
}

async function putRecordingInR2(env: any, job: any, recordingType: 'lecture' | 'study_room', title: string, isSegment = false) {
  if (!env.RECORDINGS) throw new Error("The private recording storage binding is unavailable.");
  if (!/^https:\/\//i.test(job.download_url || "")) throw new Error("The temporary recording download address is invalid.");
  const fileSize = Number(job.file_size_bytes || 0);
  if (!Number.isSafeInteger(fileSize) || fileSize <= 0 || fileSize > MAX_RECORDING_BYTES) {
    throw new Error("The recording file size is unavailable or exceeds the current 2 GB transfer limit.");
  }

  const source = await fetch(job.download_url, { headers: { Accept: "video/mp4" } });
  if (!source.ok || !source.body) throw new Error("RealtimeKit recording download failed (HTTP " + source.status + ").");

  const FixedLength = (globalThis as unknown as { FixedLengthStream?: new (length: number) => { readable: ReadableStream; writable: WritableStream } }).FixedLengthStream;
  if (typeof FixedLength !== "function") {
    await source.body.cancel().catch(() => undefined);
    throw new Error("The recording stream could not be prepared for secure R2 storage.");
  }

  const safeTitle = safeFileName(title, recordingType === "lecture" ? "Lecture" : "Study Room");
  const date = new Date().toISOString().slice(0, 10);
  const segmentSuffix = isSegment ? " - Part " + String(job.segment_number || "").padStart(3, "0") : "";
  const fileName = safeFileName(job.output_file_name, "ClerkME - " + safeTitle + segmentSuffix + " - " + date + ".mp4");
  const key = "recordings/" + recordingType + "/" + job.session_id + "/" + job.recording_id + ".mp4";
  const stream = new FixedLength(fileSize);
  const expiresAt = Math.floor(Date.now() / 1000) + RETENTION_SECONDS;
  const upload = env.RECORDINGS.put(key, stream.readable, {
    httpMetadata: { contentType: "video/mp4", cacheControl: "private, no-store" },
    customMetadata: {
      recordingId: String(job.recording_id),
      sessionId: String(job.session_id),
      recordingType,
      expiresAt: String(expiresAt)
    }
  });
  await Promise.all([source.body.pipeTo(stream.writable), upload]);

  if (isSegment) {
    const segmentTable = recordingType === "lecture" ? "lecture_recording_segments" : "study_room_recording_segments";
    const segmentIdColumn = recordingType === "lecture" ? "lecture_id" : "room_id";
    await env.DB.prepare(
      "UPDATE " + segmentTable + " SET status = 'ready', recording_r2_key = ?, recording_expires_at = ?, recording_file_name = ?, file_size_bytes = ?, duration_seconds = ?, download_url = NULL, recording_error = NULL, completed_at = unixepoch(), updated_at = unixepoch() WHERE " + segmentIdColumn + " = ? AND recording_id = ?"
    ).bind(key, expiresAt, fileName, fileSize, Number(job.duration_seconds) || null, job.session_id, job.recording_id).run();
    if (recordingType === "lecture") await settleLectureRecording(env, job.session_id);
    else await settleStudyRoomRecording(env, job.session_id);
  } else {
    const sessionTable = recordingType === "lecture" ? "lecture_sessions" : "study_rooms";
    await env.DB.prepare(
      "UPDATE " + sessionTable + " SET recording_r2_key = ?, recording_expires_at = ?, recording_file_name = ?, recording_size_bytes = ?, recording_duration_seconds = ?, recording_status = 'ready', recording_error = NULL, recording_completed_at = unixepoch(), recording_download_url = NULL, updated_at = unixepoch() WHERE id = ?"
    ).bind(key, expiresAt, fileName, fileSize, Number(job.duration_seconds) || null, job.session_id).run();
  }
  return { key, expiresAt, fileName };
}

async function processRecordingJob(env: any, table: string, sessionTable: string, idColumn: string, recordingType: 'lecture' | 'study_room') {
  const job = await claimJob(env, table, idColumn, recordingType);
  if (!job) return;
  let isSegment = false;
  try {
    const session = await env.DB.prepare(
      "SELECT id, owner_id, title, recording_id, recording_r2_key, recording_expires_at FROM " + sessionTable + " WHERE id = ? LIMIT 1"
    ).bind(job.session_id).first();
    if (!session) throw new Error("The session associated with this recording no longer exists.");

    const segmentTable = recordingType === "lecture" ? "lecture_recording_segments" : "study_room_recording_segments";
    const segmentIdColumn = recordingType === "lecture" ? "lecture_id" : "room_id";
    const segment: any = await env.DB.prepare(
      "SELECT recording_id, segment_number, recording_r2_key, recording_expires_at, recording_file_name FROM " + segmentTable + " WHERE " + segmentIdColumn + " = ? AND recording_id = ? LIMIT 1"
    ).bind(job.session_id, job.recording_id).first();
    isSegment = Boolean(segment);

    // Earlier Study Room segments remain valid even after a newer segment has
    // become the room's active recording. Legacy one-file sessions keep the
    // original current-recording guard.
    if (!isSegment && session.recording_id !== job.recording_id) {
      await env.DB.prepare("UPDATE " + table + " SET status = 'failed', download_url = '', locked_until = NULL, last_error = ?, updated_at = unixepoch() WHERE id = ?")
        .bind("This upload was superseded by a newer recording in the same session.", job.id).run();
      return;
    }

    const savedKey = isSegment ? segment.recording_r2_key : session.recording_r2_key;
    const savedExpiry = isSegment ? segment.recording_expires_at : session.recording_expires_at;
    if (savedKey && Number(savedExpiry || 0) > Math.floor(Date.now() / 1000)) {
      await env.DB.prepare("UPDATE " + table + " SET status = 'completed', download_url = '', locked_until = NULL, last_error = NULL, updated_at = unixepoch() WHERE id = ?")
        .bind(job.id).run();
      // Reconcile the Drive queue on an idempotent retry as well. If the R2
      // upload succeeded but the first queue insert failed, the saved object
      // must still acquire its permanent-copy job.
      const hostDrive = await env.DB.prepare("SELECT user_id FROM google_drive_connections WHERE user_id = ? LIMIT 1")
        .bind(session.owner_id).first();
      if (hostDrive?.user_id) {
        await env.DB.prepare(
          "INSERT OR IGNORE INTO recording_drive_copies (id, recording_type, recording_id, session_id, user_id, status, attempts, next_attempt_at, created_at, updated_at) " +
          "VALUES (?, ?, ?, ?, ?, 'queued', 0, unixepoch(), unixepoch(), unixepoch())"
        ).bind(crypto.randomUUID(), recordingType, job.recording_id, job.session_id, session.owner_id).run();
      }
      return;
    }

    const objectJob = { ...job, segment_number: segment?.segment_number };
    await putRecordingInR2(env, objectJob, recordingType, session.title, isSegment);
    await env.DB.prepare("UPDATE " + table + " SET status = 'completed', attempts = 0, download_url = '', locked_until = NULL, last_error = NULL, updated_at = unixepoch() WHERE id = ?")
      .bind(job.id).run();

    // Each independently saved room segment is also queued as a Drive item.
    // Uploading the segments separately preserves every part without depending
    // on an in-browser stitch operation or a host device staying online.
    const hostDrive = await env.DB.prepare("SELECT user_id FROM google_drive_connections WHERE user_id = ? LIMIT 1")
      .bind(session.owner_id).first();
    if (hostDrive?.user_id) {
      await env.DB.prepare(
        "INSERT OR IGNORE INTO recording_drive_copies (id, recording_type, recording_id, session_id, user_id, status, attempts, next_attempt_at, created_at, updated_at) " +
        "VALUES (?, ?, ?, ?, ?, 'queued', 0, unixepoch(), unixepoch(), unixepoch())"
      ).bind(crypto.randomUUID(), recordingType, job.recording_id, job.session_id, session.owner_id).run();
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Recording transfer failed.";
    console.error("[ClerkME recordings] R2 transfer failed.", { jobId: job.id, attempt: job.attempts, message: detail.slice(0, 240) });
    await markJobFailure(env, job, table, sessionTable, idColumn, detail, isSegment);
  }
}

function decodeBase64(value: string) {
  const binary = atob(value);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}
function toArrayBuffer(value: Uint8Array) {
  const copy = new Uint8Array(value.byteLength);
  copy.set(value);
  return copy.buffer;
}
async function decryptDriveRefreshToken(env: any, value: string): Promise<string> {
  if (!env.GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY) throw new Error("Google Drive encryption is not configured.");
  const parts = value.split(".");
  if (!parts[0] || !parts[1]) throw new Error("The saved Google Drive connection is invalid.");
  const raw = decodeBase64(env.GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY.trim());
  if (raw.byteLength !== 32) throw new Error("The Google Drive encryption key is invalid.");
  const key = await crypto.subtle.importKey("raw", toArrayBuffer(raw), "AES-GCM", false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: toArrayBuffer(decodeBase64(parts[0])) }, key, toArrayBuffer(decodeBase64(parts[1])));
  return new TextDecoder().decode(plain);
}
async function getGoogleAccessToken(env: any, encryptedRefreshToken: string): Promise<string> {
  const refreshToken = await decryptDriveRefreshToken(env, encryptedRefreshToken);
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET || "",
      refresh_token: refreshToken,
      grant_type: "refresh_token"
    })
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.access_token) throw new Error(payload.error_description || payload.error || "Google Drive authorisation could not be refreshed.");
  return payload.access_token;
}
async function driveApi(token: string, url: string, init: RequestInit = {}) {
  const response = await fetch(url, {
    ...init,
    headers: { Authorization: "Bearer " + token, Accept: "application/json", ...(init.headers || {}) }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error?.message || "Google Drive request failed (HTTP " + response.status + ").");
  return data;
}
async function ensureDriveFolder(env: any, userId: string, token: string): Promise<string> {
  const connection = await env.DB.prepare("SELECT folder_id FROM google_drive_connections WHERE user_id = ? LIMIT 1")
    .bind(userId).first();
  if (connection?.folder_id) return connection.folder_id;
  const folder = await driveApi(token, "https://www.googleapis.com/drive/v3/files?fields=id", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "ClerkME Lecture Recordings", mimeType: "application/vnd.google-apps.folder" })
  });
  if (!folder.id) throw new Error("Google Drive did not create the ClerkME recordings folder.");
  await env.DB.prepare("UPDATE google_drive_connections SET folder_id = ?, updated_at = unixepoch() WHERE user_id = ?")
    .bind(folder.id, userId).run();
  return folder.id;
}
async function existingDriveCopy(token: string, recordingType: string, recordingId: string, userId: string): Promise<any> {
  const key = recordingType === "study_room" ? "clerkmeStudyRoomId" : "clerkmeLectureId";
  const escape = (value: string) => String(value).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  const query = "appProperties has { key='" + key + "' and value='" + escape(recordingId) + "' } and appProperties has { key='clerkmeSavedByUserId' and value='" + escape(userId) + "' } and trashed = false";
  const url = new URL("https://www.googleapis.com/drive/v3/files");
  url.searchParams.set("q", query);
  url.searchParams.set("pageSize", "1");
  url.searchParams.set("orderBy", "createdTime desc");
  url.searchParams.set("fields", "files(id,name,webViewLink)");
  const result = await driveApi(token, url.toString());
  return result.files?.[0] || null;
}
async function uploadR2ObjectToDrive(env: any, token: string, userId: string, recordingType: 'lecture' | 'study_room', recordingId: string, object: any, fileName: string): Promise<any> {
  const folderId = await ensureDriveFolder(env, userId, token);
  const appProperties = recordingType === "study_room"
    ? { clerkmeStudyRoomId: recordingId, clerkmeSavedByUserId: userId }
    : { clerkmeLectureId: recordingId, clerkmeSavedByUserId: userId };
  const init = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,webViewLink,size", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Type": "video/mp4",
      "X-Upload-Content-Length": String(object.size)
    },
    body: JSON.stringify({ name: fileName, mimeType: "video/mp4", parents: [folderId], appProperties })
  });
  const initBody = await init.json().catch(() => ({}));
  if (!init.ok) throw new Error(initBody.error?.message || "Google Drive could not initialise this copy (HTTP " + init.status + ").");
  const uploadUrl = init.headers.get("Location");
  if (!uploadUrl) throw new Error("Google Drive did not return a resumable upload URL.");
  const uploaded = await fetch(uploadUrl, {
    method: "PUT",
    headers: {
      "Content-Type": "video/mp4",
      "Content-Length": String(object.size),
      "Content-Range": "bytes 0-" + (object.size - 1) + "/" + object.size
    },
    body: object.body
  });
  const payload = await uploaded.json().catch(() => ({}));
  if (!uploaded.ok || !payload.id) throw new Error(payload.error?.message || "Google Drive could not finish the video copy (HTTP " + uploaded.status + ").");
  return payload;
}

async function claimDriveCopy(env: any) {
  return env.DB.prepare(
    "UPDATE recording_drive_copies SET status = 'processing', attempts = attempts + 1, locked_until = unixepoch() + 1800, updated_at = unixepoch() " +
    "WHERE id = (SELECT id FROM recording_drive_copies WHERE ((status IN ('queued','retry') AND next_attempt_at <= unixepoch()) " +
    "OR (status = 'processing' AND COALESCE(locked_until, 0) < unixepoch())) ORDER BY created_at ASC LIMIT 1) " +
    "RETURNING id, recording_type, recording_id, session_id, user_id, attempts"
  ).first();
}

async function processDriveCopy(env: any) {
  const job = await claimDriveCopy(env);
  if (!job) return;
  try {
    const type = job.recording_type === "study_room" ? "study_room" : "lecture";
    const table = type === "study_room" ? "study_rooms" : "lecture_sessions";
    const session = await env.DB.prepare(
      "SELECT id, owner_id, recording_id, title, recording_r2_key, recording_expires_at, recording_file_name FROM " + table + " WHERE id = ? LIMIT 1"
    ).bind(job.session_id).first();
    if (!session) throw new Error("The session associated with this Drive copy no longer exists.");

    const segmentTable = type === "lecture" ? "lecture_recording_segments" : "study_room_recording_segments";
    const segmentIdColumn = type === "lecture" ? "lecture_id" : "room_id";
    const segment = await env.DB.prepare(
      "SELECT recording_id, recording_r2_key, recording_expires_at, recording_file_name, segment_number FROM " + segmentTable + " WHERE " + segmentIdColumn + " = ? AND recording_id = ? LIMIT 1"
    ).bind(job.session_id, job.recording_id).first();
    if (!segment && session.recording_id !== job.recording_id) {
      throw new Error("The recording was replaced by a newer session recording. Request a copy of the current recording instead.");
    }
    // A Drive copy already queued before the R2 retention deadline may
    // finish from the retained private object. The expiry worker leaves R2
    // untouched while this copy is queued, processing or retrying.
    const r2Key = segment?.recording_r2_key || session.recording_r2_key;
    if (!r2Key) {
      throw new Error("This temporary recording segment is no longer available for a Drive copy.");
    }
    const connection = await env.DB.prepare("SELECT google_email, refresh_token_encrypted FROM google_drive_connections WHERE user_id = ? LIMIT 1")
      .bind(job.user_id).first();
    if (!connection?.refresh_token_encrypted) throw new Error("Connect your Google Drive to save a permanent copy.");
    const token = await getGoogleAccessToken(env, connection.refresh_token_encrypted);

    const existing = await existingDriveCopy(token, type, job.recording_id, job.user_id);
    let uploaded = existing;
    if (!uploaded) {
      const object = await env.RECORDINGS.get(r2Key);
      if (!object) throw new Error("The temporary R2 recording segment is no longer available.");
      const fallback = type === "study_room" ? "ClerkME Study Room" : "ClerkME Lecture";
      const segmentName = segment ? " - Part " + String(segment.segment_number).padStart(3, "0") : "";
      uploaded = await uploadR2ObjectToDrive(
        env, token, job.user_id, type, job.recording_id, object,
        segment?.recording_file_name || session.recording_file_name || (fallback + segmentName + " - " + new Date().toISOString().slice(0, 10) + ".mp4")
      );
    }
    const driveUrl = uploaded.webViewLink || ("https://drive.google.com/file/d/" + uploaded.id + "/view");
    await env.DB.prepare(
      "UPDATE recording_drive_copies SET status = 'completed', drive_file_id = ?, drive_web_view_link = ?, error = NULL, attempts = 0, locked_until = NULL, updated_at = unixepoch() WHERE id = ?"
    ).bind(uploaded.id, driveUrl, job.id).run();

    // A segmented Study Room keeps per-part Drive links in recording_drive_copies;
    // only the original one-file workflow updates the session-level Drive fields.
    if (job.user_id === session.owner_id && !segment) {
      await env.DB.prepare(
        "UPDATE " + table + " SET recording_file_id = ?, recording_web_view_link = ?, recording_status = 'ready', recording_error = NULL, updated_at = unixepoch() WHERE id = ? AND recording_id = ? AND owner_id = ?"
      ).bind(uploaded.id, driveUrl, job.session_id, job.recording_id, session.owner_id).run();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Google Drive copy failed.";
    const grantRevoked = /invalid_grant|expired|revoked/i.test(message);
    if (grantRevoked) {
      await env.DB.prepare("DELETE FROM google_drive_connections WHERE user_id = ?")
        .bind(job.user_id).run();
      const reconnectMessage = "Your Google Drive authorisation has expired or was revoked. Connect Google Drive again, then retry this copy.";
      await env.DB.prepare("UPDATE recording_drive_copies SET status = 'failed', error = ?, locked_until = NULL, updated_at = unixepoch() WHERE id = ?")
        .bind(reconnectMessage, job.id).run();
      console.info("[ClerkME recordings] Cleared an expired Google Drive grant for user.", job.user_id);
    } else if (job.attempts >= 6) {
      await env.DB.prepare("UPDATE recording_drive_copies SET status = 'failed', error = ?, locked_until = NULL, updated_at = unixepoch() WHERE id = ?")
        .bind(message.slice(0, 500), job.id).run();
    } else {
      const delay = Math.min(3600, 60 * (2 ** Math.max(0, job.attempts - 1)));
      await env.DB.prepare("UPDATE recording_drive_copies SET status = 'retry', error = ?, next_attempt_at = unixepoch() + ?, locked_until = NULL, updated_at = unixepoch() WHERE id = ?")
        .bind(message.slice(0, 500), delay, job.id).run();
    }
    console.warn("[ClerkME recordings] Optional Google Drive copy did not complete.", { copyId: job.id, message: message.slice(0, 200) });
  }
}

async function expireLectureRecordingSegments(env: any) {
  const rows = await env.DB.prepare(
    "SELECT seg.recording_id, seg.lecture_id, seg.recording_r2_key FROM lecture_recording_segments seg " +
    "WHERE seg.recording_r2_key IS NOT NULL AND seg.recording_expires_at <= unixepoch() " +
    "AND NOT EXISTS (SELECT 1 FROM recording_drive_copies cp WHERE cp.recording_type = 'lecture' AND cp.recording_id = seg.recording_id AND cp.status IN ('queued','processing','retry')) " +
    "ORDER BY seg.recording_expires_at ASC LIMIT 50"
  ).all();
  for (const row of rows.results || []) {
    try { await env.RECORDINGS.delete(row.recording_r2_key); }
    catch (error) {
      console.error("[ClerkME recordings] Lecture segment expiry delete failed.", error instanceof Error ? error.message : "Unknown error");
      continue;
    }
    await env.DB.prepare(
      "UPDATE lecture_recording_segments SET recording_r2_key = NULL, status = CASE WHEN EXISTS (SELECT 1 FROM recording_drive_copies cp WHERE cp.recording_type = 'lecture' AND cp.recording_id = lecture_recording_segments.recording_id AND cp.user_id = (SELECT owner_id FROM lecture_sessions WHERE id = lecture_recording_segments.lecture_id) AND cp.status = 'completed') THEN 'archived' ELSE 'expired' END, recording_error = CASE WHEN EXISTS (SELECT 1 FROM recording_drive_copies cp WHERE cp.recording_type = 'lecture' AND cp.recording_id = lecture_recording_segments.recording_id AND cp.user_id = (SELECT owner_id FROM lecture_sessions WHERE id = lecture_recording_segments.lecture_id) AND cp.status = 'completed') THEN NULL ELSE 'Temporary recording expired before a permanent archive was saved.' END, updated_at = unixepoch() WHERE lecture_id = ? AND recording_id = ? AND recording_expires_at <= unixepoch()"
    ).bind(row.lecture_id, row.recording_id).run();
  }
}

async function expireStudyRoomRecordingSegments(env: any) {
  const rows = await env.DB.prepare(
    "SELECT seg.recording_id, seg.room_id, seg.recording_r2_key FROM study_room_recording_segments seg " +
    "JOIN study_rooms room ON room.id = seg.room_id " +
    "WHERE seg.recording_r2_key IS NOT NULL AND seg.recording_expires_at <= unixepoch() " +
    "AND NOT EXISTS (SELECT 1 FROM recording_drive_copies cp WHERE cp.recording_type = 'study_room' AND cp.recording_id = seg.recording_id AND cp.status IN ('queued','processing','retry')) " +
    "ORDER BY seg.recording_expires_at ASC LIMIT 50"
  ).all();
  for (const row of rows.results || []) {
    try {
      await env.RECORDINGS.delete(row.recording_r2_key);
    } catch (error) {
      console.error("[ClerkME recordings] Study Room segment expiry delete failed.", error instanceof Error ? error.message : "Unknown error");
      continue;
    }
    // The host's completed Drive copy remains available as the permanent
    // archive; the private R2 copy is removed after its seven-day window.
    await env.DB.prepare(
      "UPDATE study_room_recording_segments SET recording_r2_key = NULL, status = CASE WHEN EXISTS (SELECT 1 FROM recording_drive_copies cp WHERE cp.recording_type = 'study_room' AND cp.recording_id = study_room_recording_segments.recording_id AND cp.user_id = (SELECT owner_id FROM study_rooms WHERE id = study_room_recording_segments.room_id) AND cp.status = 'completed') THEN 'archived' ELSE 'expired' END, recording_error = CASE WHEN EXISTS (SELECT 1 FROM recording_drive_copies cp WHERE cp.recording_type = 'study_room' AND cp.recording_id = study_room_recording_segments.recording_id AND cp.user_id = (SELECT owner_id FROM study_rooms WHERE id = study_room_recording_segments.room_id) AND cp.status = 'completed') THEN NULL ELSE 'Temporary recording expired before a permanent archive was saved.' END, updated_at = unixepoch() WHERE room_id = ? AND recording_id = ? AND recording_expires_at <= unixepoch()"
    ).bind(row.room_id, row.recording_id).run();
  }
}

async function expireR2Recordings(env: any, table: string) {
  const rows = await env.DB.prepare(
    "SELECT id, recording_r2_key FROM " + table + " WHERE recording_r2_key IS NOT NULL AND recording_expires_at <= unixepoch() ORDER BY recording_expires_at ASC LIMIT 50"
  ).all();
  for (const row of rows.results || []) {
    try {
      await env.RECORDINGS.delete(row.recording_r2_key);
    } catch (error) {
      console.error("[ClerkME recordings] R2 expiry delete failed.", error instanceof Error ? error.message : "Unknown error");
      continue;
    }
    await env.DB.prepare(
      "UPDATE " + table + " SET recording_r2_key = NULL, recording_status = CASE WHEN recording_file_id IS NOT NULL THEN 'ready' ELSE 'expired' END, recording_error = NULL, updated_at = unixepoch() WHERE id = ? AND recording_expires_at <= unixepoch()"
    ).bind(row.id).run();
  }
}

export default {
  async scheduled(_controller: unknown, env: any, context: { waitUntil(promise: Promise<unknown>): void }) {
    context.waitUntil(Promise.allSettled([
      processRecordingJob(env, "lecture_recording_jobs", "lecture_sessions", "lecture_id", "lecture"),
      processRecordingJob(env, "study_room_recording_jobs", "study_rooms", "room_id", "study_room"),
      processDriveCopy(env),
      expireR2Recordings(env, "lecture_sessions"),
      expireR2Recordings(env, "study_rooms"),
      expireStudyRoomRecordingSegments(env),
      expireLectureRecordingSegments(env)
    ]));
  }
};
