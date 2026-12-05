import { json, requireUser, isResponse, type AppContext, type AppUser } from "./auth";
import { getDriveConnection, googleDriveAccessToken } from "./google-drive";

type RecordingType = "lecture" | "study_room";

type RecordingRow = {
  id: string;
  owner_id: string;
  provider_recording_id: string | null;
  recording_status: string;
  recording_r2_key: string | null;
  recording_expires_at: number | null;
  recording_file_id: string | null;
  recording_web_view_link: string | null;
  recording_file_name: string | null;
  recording_error: string | null;
  recording_completed_at: number | null;
  recording_size_bytes: number | null;
  is_member: number;
  has_attended: number;
  legacy_shared: number;
};

const recordingTable = (type: RecordingType) => type === "lecture" ? "lecture_sessions" : "study_rooms";
const accessTable = (type: RecordingType) => type === "lecture" ? "lecture_recording_access" : "study_room_recording_access";
const membershipTable = (type: RecordingType) => type === "lecture" ? "lecture_attendance" : "study_room_members";
const membershipIdColumn = (type: RecordingType) => type === "lecture" ? "lecture_id" : "room_id";
const joinedColumn = (type: RecordingType) => type === "lecture" ? "first_joined_at" : "joined_at";
const routePrefix = (type: RecordingType) => type === "lecture" ? "/api/lecture-hall/" : "/api/study-rooms/";
const copyType = (type: RecordingType) => type === "lecture" ? "lecture" : "study_room";

async function getRecordingRow(context: AppContext, user: AppUser, type: RecordingType, id: string) {
  const table = recordingTable(type);
  const access = accessTable(type);
  const membership = membershipTable(type);
  const idColumn = membershipIdColumn(type);
  const joined = joinedColumn(type);
  return context.env.DB.prepare(
    "SELECT s.id, s.owner_id, s.recording_id AS provider_recording_id, s.recording_status, s.recording_r2_key, s.recording_expires_at, " +
    "s.recording_file_id, s.recording_web_view_link, s.recording_file_name, s.recording_error, s.recording_completed_at, s.recording_size_bytes, " +
    "CASE WHEN s.owner_id = ? OR EXISTS (SELECT 1 FROM " + membership + " m WHERE m." + idColumn + " = s.id AND m.user_id = ?) THEN 1 ELSE 0 END AS is_member, " +
    "CASE WHEN s.owner_id = ? OR EXISTS (SELECT 1 FROM " + membership + " m WHERE m." + idColumn + " = s.id AND m.user_id = ? AND m." + joined + " IS NOT NULL) THEN 1 ELSE 0 END AS has_attended, " +
    "EXISTS (SELECT 1 FROM " + access + " a WHERE a." + idColumn + " = s.id AND a.user_id = ? AND a.status = 'shared') AS legacy_shared " +
    "FROM " + table + " s WHERE s.id = ? LIMIT 1"
  ).bind(user.id, user.id, user.id, user.id, user.id, id).first<RecordingRow>();
}

export async function getRecordingStatus(context: AppContext, type: RecordingType, id: string): Promise<Response> {
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const row = await getRecordingRow(context, user, type, id);
  if (!row) return json({ error: "The recording could not be found." }, 404);
  if (!row.is_member || (type === "lecture" && !row.has_attended)) return json({ error: "Only the lecturer and students who actually attended this lecture can access its recording." }, 403);

  const now = Math.floor(Date.now() / 1000);
  const expired = Boolean(row.recording_expires_at && row.recording_expires_at <= now);
  const r2Available = Boolean(row.recording_r2_key && row.recording_expires_at && !expired);
  const hostDriveAvailable = Boolean(row.recording_file_id);
  const baseUrl = routePrefix(type) + encodeURIComponent(id) + "/recording-file";

  const [copy, hostCopy, segmentRows] = await Promise.all([
    context.env.DB.prepare(
      "SELECT status, drive_web_view_link, error FROM recording_drive_copies WHERE recording_type = ? AND recording_id = ? AND user_id = ? LIMIT 1"
    ).bind(copyType(type), row.provider_recording_id || "", user.id).first<{ status: string; drive_web_view_link: string | null; error: string | null }>(),
    context.env.DB.prepare(
      "SELECT status, drive_web_view_link, error FROM recording_drive_copies WHERE recording_type = ? AND recording_id = ? AND user_id = ? LIMIT 1"
    ).bind(copyType(type), row.provider_recording_id || "", row.owner_id).first<{ status: string; drive_web_view_link: string | null; error: string | null }>(),
    context.env.DB.prepare(
      "SELECT s.recording_id, s.segment_number, s.status, s.recording_file_name, s.duration_seconds, s.recording_expires_at, s.recording_r2_key, " +
      "own.status AS owner_drive_status, own.drive_web_view_link AS owner_drive_url, own.error AS owner_drive_error, " +
      "mine.status AS my_drive_status, mine.drive_web_view_link AS my_drive_url, mine.error AS my_drive_error " +
      "FROM " + (type === "lecture" ? "lecture_recording_segments" : "study_room_recording_segments") + " s " +
      "LEFT JOIN recording_drive_copies own ON own.recording_type = ? AND own.recording_id = s.recording_id AND own.user_id = ? " +
      "LEFT JOIN recording_drive_copies mine ON mine.recording_type = ? AND mine.recording_id = s.recording_id AND mine.user_id = ? " +
      "WHERE s." + (type === "lecture" ? "lecture_id" : "room_id") + " = ? ORDER BY s.segment_number ASC"
    ).bind(copyType(type), row.owner_id, copyType(type), user.id, id).all<{
      recording_id: string; segment_number: number; status: string; recording_file_name: string | null;
      duration_seconds: number | null; recording_expires_at: number | null; recording_r2_key: string | null;
      owner_drive_status: string | null; owner_drive_url: string | null; owner_drive_error: string | null;
      my_drive_status: string | null; my_drive_url: string | null; my_drive_error: string | null;
    }>()
  ]);

  const segments = (segmentRows.results || []).map(segment => {
    const segmentR2Available = segment.status === "ready"
      && Boolean(segment.recording_r2_key)
      && Number(segment.recording_expires_at || 0) > now;
    const available = segmentR2Available || segment.owner_drive_status === "completed";
    const segmentUrl = available && row.has_attended ? baseUrl + "?segment=" + encodeURIComponent(segment.recording_id) : "";
    return {
      recordingId: segment.recording_id,
      segmentNumber: segment.segment_number,
      status: available ? "ready" : segment.status === "ready" ? "expired" : segment.status,
      fileName: segment.recording_file_name || ("Part " + segment.segment_number),
      durationSeconds: segment.duration_seconds,
      watchUrl: segmentUrl,
      downloadUrl: segmentUrl ? segmentUrl + "&download=1" : "",
      expiresAt: segment.recording_expires_at,
      driveCopyStatus: segment.my_drive_status || "not_requested",
      driveCopyUrl: row.has_attended ? segment.my_drive_url || "" : "",
      driveCopyError: segment.my_drive_error || "",
      hostDriveStatus: segment.owner_drive_status || "not_connected",
      hostDriveUrl: segment.owner_drive_url || "",
      hostDriveError: segment.owner_drive_error || ""
    };
  });
  const readySegments = segments.filter(segment => segment.status === "ready" && segment.watchUrl);
  const legacySharedLinkAvailable = !row.recording_r2_key
    && !row.recording_file_id
    && (row.owner_id === user.id || row.legacy_shared);
  const watchUrl = row.has_attended
    ? readySegments[0]?.watchUrl
      || (r2Available || hostDriveAvailable ? baseUrl : legacySharedLinkAvailable ? row.recording_web_view_link : null)
    : type === "study_room" && legacySharedLinkAvailable ? row.recording_web_view_link : null;
  const downloadUrl = readySegments[0]?.downloadUrl || (watchUrl && (r2Available || hostDriveAvailable) ? baseUrl + "?download=1" : null);

  const allSegmentsSavedToHostDrive = segments.length > 0
    && segments.every(segment => segment.hostDriveStatus === "completed");
  const hostDriveStatuses = segments.map(segment => segment.hostDriveStatus);
  const hostDriveStatus = allSegmentsSavedToHostDrive
    ? "completed"
    : hostDriveStatuses.includes("processing") ? "processing"
    : hostDriveStatuses.includes("queued") ? "queued"
    : hostDriveStatuses.includes("retry") ? "retry"
    : hostDriveStatuses.includes("failed") ? "failed"
    : hostCopy?.status || "not_connected";
  const latestHostDriveUrl = [...segments].reverse().find(segment => segment.hostDriveUrl)?.hostDriveUrl || hostCopy?.drive_web_view_link || "";
  const latestHostDriveError = [...segments].reverse().find(segment => segment.hostDriveError)?.hostDriveError || hostCopy?.error || null;
  const latestUserCopy = [...segments].reverse().find(segment => segment.driveCopyStatus !== "not_requested");

  return json({
    recording: {
      status: row.recording_status === "ready" && (readySegments.length > 0 || r2Available || hostDriveAvailable)
        ? "ready"
        : expired && readySegments.length === 0 ? "expired" : row.recording_status,
      fileName: row.recording_file_name || (readySegments.length ? (type === "lecture" ? "ClerkME Lecture recording" : "ClerkME Study Room recording") : ""),
      watchUrl,
      downloadUrl,
      expiresAt: hostDriveAvailable ? null : row.recording_expires_at,
      driveCopyStatus: latestUserCopy?.driveCopyStatus || copy?.status || "not_requested",
      driveCopyUrl: row.has_attended ? latestUserCopy?.driveCopyUrl || copy?.drive_web_view_link || null : null,
      driveCopyError: latestUserCopy?.driveCopyError || copy?.error || null,
      hostDriveSaved: hostDriveAvailable || allSegmentsSavedToHostDrive,
      hostDriveStatus: row.owner_id === user.id ? (hostDriveAvailable ? "completed" : hostDriveStatus) : null,
      hostDriveUrl: row.owner_id === user.id ? (row.recording_web_view_link || latestHostDriveUrl || null) : null,
      hostDriveError: row.owner_id === user.id ? latestHostDriveError : null,
      error: row.owner_id === user.id ? row.recording_error : null,
      completedAt: row.recording_completed_at,
      segments
    }
  });
}

export async function requestRecordingDriveCopy(
  context: AppContext,
  user: AppUser,
  type: RecordingType,
  id: string
): Promise<Response> {
  const row = await getRecordingRow(context, user, type, id);
  if (!row) return json({ error: "The recording could not be found." }, 404);
  if (!row.is_member || !row.has_attended) return json({ error: "Only the host and students who joined this session can save its recording." }, 403);
  const now = Math.floor(Date.now() / 1000);
  if (row.owner_id === user.id && row.recording_file_id && row.recording_web_view_link) {
    return json({ ok: true, status: "completed", driveCopyUrl: row.recording_web_view_link });
  }

  {
    const segmentTable = type === "lecture" ? "lecture_recording_segments" : "study_room_recording_segments";
    const sessionColumn = type === "lecture" ? "lecture_id" : "room_id";
    const segments = await context.env.DB.prepare(
      "SELECT recording_id FROM " + segmentTable + " WHERE " + sessionColumn + " = ? AND status = 'ready' AND recording_r2_key IS NOT NULL AND recording_expires_at > ? ORDER BY segment_number ASC"
    ).bind(id, now).all<{ recording_id: string }>();
    if (segments.results.length) {
      const connection = await getDriveConnection(context.env, user.id);
      if (!connection) {
        return json({ error: "Connect Google Drive once to save permanent copies of the saved recording parts.", code: "DRIVE_NOT_CONNECTED" }, 409);
      }
      let queued = 0;
      let completed = 0;
      for (const segment of segments.results) {
        const existing = await context.env.DB.prepare(
          "SELECT id, status FROM recording_drive_copies WHERE recording_type = ? AND recording_id = ? AND user_id = ? LIMIT 1"
        ).bind(copyType(type), segment.recording_id, user.id).first<{ id: string; status: string }>();
        if (existing?.status === "completed") {
          completed++;
          continue;
        }
        if (existing && ["queued", "processing", "retry"].includes(existing.status)) {
          queued++;
          continue;
        }
        if (existing) {
          await context.env.DB.prepare(
            "UPDATE recording_drive_copies SET status = 'queued', attempts = 0, next_attempt_at = unixepoch(), locked_until = NULL, error = NULL, updated_at = unixepoch() WHERE id = ?"
          ).bind(existing.id).run();
        } else {
          await context.env.DB.prepare(
            "INSERT INTO recording_drive_copies (id, recording_type, recording_id, session_id, user_id, status, attempts, next_attempt_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'queued', 0, unixepoch(), unixepoch(), unixepoch())"
          ).bind(crypto.randomUUID(), copyType(type), segment.recording_id, id, user.id).run();
        }
        queued++;
      }
      return json({ ok: true, status: queued ? "queued" : "completed", queuedSegments: queued, completedSegments: completed }, queued ? 202 : 200);
    }
  }

  if (!row.recording_r2_key || !row.recording_expires_at || row.recording_expires_at <= now) {
    return json({ error: "This temporary recording is no longer available to make another Drive copy." }, 410);
  }
  if (!row.provider_recording_id) return json({ error: "No completed recording is ready to copy yet." }, 409);
  const connection = await getDriveConnection(context.env, user.id);
  if (!connection) {
    return json({ error: "Connect Google Drive once to save a permanent copy to your Drive.", code: "DRIVE_NOT_CONNECTED" }, 409);
  }

  const existing = await context.env.DB.prepare(
    "SELECT id, status, drive_web_view_link FROM recording_drive_copies WHERE recording_type = ? AND recording_id = ? AND user_id = ? LIMIT 1"
  ).bind(copyType(type), row.provider_recording_id, user.id).first<{ id: string; status: string; drive_web_view_link: string | null }>();
  if (existing?.status === "completed" && existing.drive_web_view_link) {
    return json({ ok: true, status: "completed", driveCopyUrl: existing.drive_web_view_link });
  }
  if (existing && ["queued", "processing", "retry"].includes(existing.status)) {
    return json({ ok: true, status: existing.status }, 202);
  }
  if (existing) {
    await context.env.DB.prepare(
      "UPDATE recording_drive_copies SET status = 'queued', attempts = 0, next_attempt_at = unixepoch(), locked_until = NULL, error = NULL, updated_at = unixepoch() WHERE id = ?"
    ).bind(existing.id).run();
  } else {
    await context.env.DB.prepare(
      "INSERT INTO recording_drive_copies (id, recording_type, recording_id, session_id, user_id, status, attempts, next_attempt_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'queued', 0, unixepoch(), unixepoch(), unixepoch())"
    ).bind(crypto.randomUUID(), copyType(type), row.provider_recording_id, id, user.id).run();
  }
  return json({ ok: true, status: "queued" }, 202);
}

export async function serveRecordingFile(context: AppContext, type: RecordingType): Promise<Response> {
  if (context.request.method !== "GET") return new Response("Method not allowed.", { status: 405, headers: { Allow: "GET" } });
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const id = context.params.id || "";
  if (!/^[a-f0-9-]{36}$/i.test(id)) return json({ error: "The recording could not be found." }, 404);
  const row = await getRecordingRow(context, user, type, id);
  if (!row) return json({ error: "The recording could not be found." }, 404);
  if (!row.is_member || !row.has_attended) return json({ error: "Only the host and students who joined can access this recording." }, 403);

  const now = Math.floor(Date.now() / 1000);
  const r2Available = Boolean(row.recording_r2_key && row.recording_expires_at && row.recording_expires_at > now);
  const filename = (row.recording_file_name || "ClerkME recording.mp4").replace(/[\\/\r\n"]/g, "_");
  const download = new URL(context.request.url).searchParams.get("download") === "1";
  const disposition = download ? "attachment" : "inline";
  const contentDisposition = disposition + '; filename="' + filename + '"; filename*=UTF-8\'\'' + encodeURIComponent(filename);
  const rangeHeader = context.request.headers.get("Range");
  const segmentId = new URL(context.request.url).searchParams.get("segment") || "";

  if (segmentId) {
    if (!/^[a-f0-9-]{36}$/i.test(segmentId)) return json({ error: "The recording segment could not be found." }, 404);
    const segmentTable = type === "lecture" ? "lecture_recording_segments" : "study_room_recording_segments";
    const sessionColumn = type === "lecture" ? "lecture_id" : "room_id";
    const segment = await context.env.DB.prepare(
      "SELECT recording_r2_key, recording_expires_at, recording_file_name, file_size_bytes, status FROM " + segmentTable + " WHERE " + sessionColumn + " = ? AND recording_id = ? LIMIT 1"
    ).bind(id, segmentId).first<{
      recording_r2_key: string | null; recording_expires_at: number | null; recording_file_name: string | null;
      file_size_bytes: number | null; status: string;
    }>();
    if (!segment) return json({ error: "The recording part could not be found." }, 404);
    const r2SegmentReady = segment.status === "ready"
      && Boolean(segment.recording_r2_key)
      && Number(segment.recording_expires_at || 0) > now;
    const segmentName = (segment.recording_file_name || "ClerkME recording part").replace(/[\\/\\r\\n"]/g, "_");

    if (r2SegmentReady) {
      const bucket = context.env.RECORDINGS;
      if (!bucket) return json({ error: "Temporary recording storage is not available right now." }, 503);
      let object;
      try {
        object = await bucket.get(segment.recording_r2_key as string, rangeHeader ? { range: context.request.headers } : undefined);
      } catch (error) {
        console.error("[ClerkME recordings] R2 segment read failed.", error instanceof Error ? error.message : "Unknown error");
        return json({ error: "The recording part could not be opened. Please try again." }, 502);
      }
      if (object) {
        const range = rangeHeader ? object.range : undefined;
        const partial = Boolean(range);
        const offset = range?.offset || 0;
        const length = range?.length || object.size;
        const headers = new Headers({
          "Content-Type": object.httpMetadata?.contentType || "video/mp4",
          "Content-Disposition": (download ? "attachment" : "inline") + '; filename="' + segmentName + '"',
          "Content-Length": String(length),
          "Accept-Ranges": "bytes",
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff"
        });
        if (object.httpEtag) headers.set("ETag", object.httpEtag);
        if (partial) headers.set("Content-Range", "bytes " + offset + "-" + (offset + length - 1) + "/" + object.size);
        return new Response(object.body, { status: partial ? 206 : 200, headers });
      }
    }

    // Once the seven-day private R2 window expires, use the owner's permanent
    // Google Drive archive as the private playback source when it exists.
    const archivedCopy = await context.env.DB.prepare(
      "SELECT drive_file_id FROM recording_drive_copies WHERE recording_type = ? AND recording_id = ? AND user_id = ? AND status = 'completed' LIMIT 1"
    ).bind(copyType(type), segmentId, row.owner_id).first<{ drive_file_id: string | null }>();
    if (!archivedCopy?.drive_file_id) {
      return segment.status === "uploading" || segment.status === "retry"
        ? json({ error: "This recording part is still being saved. Please try again shortly." }, 409)
        : json({ error: "This temporary recording part has expired and no permanent archive is available." }, 410);
    }
    try {
      const connection = await getDriveConnection(context.env, row.owner_id);
      if (!connection) return json({ error: "The host's permanent Drive recording is temporarily unavailable." }, 503);
      const token = await googleDriveAccessToken(context.env, connection.refresh_token_encrypted);
      const headers = new Headers({ Authorization: "Bearer " + token, Accept: "video/mp4" });
      if (rangeHeader) headers.set("Range", rangeHeader);
      const drive = await fetch(
        "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(archivedCopy.drive_file_id) + "?alt=media",
        { headers }
      );
      if (drive.status === 416) {
        return new Response(null, {
          status: 416,
          headers: { "Content-Range": drive.headers.get("Content-Range") || "bytes */" + (segment.file_size_bytes || 0), "Cache-Control": "no-store" }
        });
      }
      if (!drive.ok || !drive.body) {
        console.error("[ClerkME recordings] Archived Drive segment stream failed.", { status: drive.status, segmentId });
        return json({ error: "The archived recording part could not be streamed from the host's Google Drive." }, 502);
      }
      const responseHeaders = new Headers({
        "Content-Type": drive.headers.get("Content-Type") || "video/mp4",
        "Content-Disposition": (download ? "attachment" : "inline") + '; filename="' + segmentName + '"',
        "Accept-Ranges": "bytes",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff"
      });
      const contentLength = drive.headers.get("Content-Length");
      const contentRange = drive.headers.get("Content-Range");
      if (contentLength) responseHeaders.set("Content-Length", contentLength);
      if (contentRange) responseHeaders.set("Content-Range", contentRange);
      return new Response(drive.body, { status: drive.status === 206 ? 206 : 200, headers: responseHeaders });
    } catch (error) {
      console.error("[ClerkME recordings] Archived Drive segment stream error.", error instanceof Error ? error.message : "Unknown error");
      return json({ error: "The host's permanent Drive archive could not be streamed. Please try again." }, 503);
    }
  }


  if (r2Available) {
    const bucket = context.env.RECORDINGS;
    if (!bucket) return json({ error: "Temporary recording storage is not available right now." }, 503);
    let object;
    try {
      object = await bucket.get(row.recording_r2_key as string, rangeHeader ? { range: context.request.headers } : undefined);
    } catch (error) {
      if (error instanceof Error && /10039/.test(error.message)) {
        const headers = new Headers({ "Content-Range": "bytes */" + (row.recording_size_bytes || 0), "Cache-Control": "no-store" });
        return new Response(null, { status: 416, headers });
      }
      console.error("[ClerkME recordings] R2 read failed.", error instanceof Error ? error.message : "Unknown error");
      return json({ error: "The recording could not be opened. Please try again." }, 502);
    }
    if (object) {
      const range = rangeHeader ? object.range : undefined;
      const partial = Boolean(range);
      const offset = range?.offset || 0;
      const length = range?.length || object.size;
      const headers = new Headers({
        "Content-Type": object.httpMetadata?.contentType || "video/mp4",
        "Content-Disposition": contentDisposition,
        "Content-Length": String(length),
        "Accept-Ranges": "bytes",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff"
      });
      if (object.httpEtag) headers.set("ETag", object.httpEtag);
      if (partial) headers.set("Content-Range", "bytes " + offset + "-" + (offset + length - 1) + "/" + object.size);
      return new Response(object.body, { status: partial ? 206 : 200, headers });
    }
  }

  // Keep Drive files private. The server streams the host's copy only after
  // verifying room membership and attendance; neither file URL nor OAuth token
  // is exposed to participants.
  if (row.recording_file_id) {
    try {
      const connection = await getDriveConnection(context.env, row.owner_id);
      if (!connection) return json({ error: "The host's permanent recording is temporarily unavailable. Please contact the host." }, 503);
      const token = await googleDriveAccessToken(context.env, connection.refresh_token_encrypted);
      const headers = new Headers({ Authorization: "Bearer " + token, Accept: "video/mp4" });
      if (rangeHeader) headers.set("Range", rangeHeader);
      const driveResponse = await fetch(
        "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(row.recording_file_id) + "?alt=media",
        { headers }
      );
      if (driveResponse.status === 416) {
        return new Response(null, {
          status: 416,
          headers: {
            "Content-Range": driveResponse.headers.get("Content-Range") || "bytes */" + (row.recording_size_bytes || 0),
            "Cache-Control": "private, no-store"
          }
        });
      }
      if (!driveResponse.ok || !driveResponse.body) {
        console.error("[ClerkME recordings] Host Drive stream failed.", { status: driveResponse.status, recordingId: row.provider_recording_id });
        return json({ error: driveResponse.status === 404 ? "The host's Drive recording could not be found." : "The recording could not be streamed from the host's Google Drive." }, driveResponse.status === 404 ? 410 : 502);
      }
      const responseHeaders = new Headers({
        "Content-Type": driveResponse.headers.get("Content-Type") || "video/mp4",
        "Content-Disposition": contentDisposition,
        "Accept-Ranges": "bytes",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff"
      });
      const contentLength = driveResponse.headers.get("Content-Length");
      const contentRange = driveResponse.headers.get("Content-Range");
      if (contentLength) responseHeaders.set("Content-Length", contentLength);
      if (contentRange) responseHeaders.set("Content-Range", contentRange);
      return new Response(driveResponse.body, { status: driveResponse.status === 206 ? 206 : 200, headers: responseHeaders });
    } catch (error) {
      console.error("[ClerkME recordings] Host Drive stream error.", error instanceof Error ? error.message : "Unknown error");
      return json({ error: "The host's Google Drive could not stream this recording. Please try again." }, 503);
    }
  }

  return json({ error: "This ClerkME recording has expired or is no longer available." }, 410);
}
