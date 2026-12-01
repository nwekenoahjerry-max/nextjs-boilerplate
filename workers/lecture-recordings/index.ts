import type { Env } from "../../functions/_lib/auth";
import {
  findDriveRecording,
  getDriveConnection,
  googleDriveAccessToken,
  shareDriveRecording,
  uploadRecordingToDrive
} from "../../functions/_lib/google-drive";

type RecordingJob = {
  id: string; recording_id: string; lecture_id: string; download_url: string;
  file_size_bytes: number; duration_seconds: number | null;
  output_file_name: string | null; attempts: number;
};
type RecordingSession = {
  id: string; owner_id: string; title: string;
  recording_file_id: string | null; recording_web_view_link: string | null;
  recording_file_name: string | null;
};
type ShareCandidate = { user_id: string; email: string; attempts: number };
const SHARE_BATCH_SIZE = 8;

async function claimNextJob(env: Env): Promise<RecordingJob | null> {
  const sql =
    "UPDATE lecture_recording_jobs " +
    "SET status = 'processing', attempts = attempts + 1, locked_until = unixepoch() + 1800, updated_at = unixepoch() " +
    "WHERE id = (SELECT id FROM lecture_recording_jobs WHERE " +
    "((status IN ('queued','retry','sharing') AND next_attempt_at <= unixepoch()) " +
    "OR (status = 'processing' AND COALESCE(locked_until, 0) < unixepoch())) " +
    "ORDER BY created_at ASC LIMIT 1) " +
    "RETURNING id, recording_id, lecture_id, download_url, file_size_bytes, duration_seconds, output_file_name, attempts";
  return env.DB.prepare(sql).first<RecordingJob>();
}

async function markJobFailure(env: Env, job: RecordingJob, message: string): Promise<void> {
  const detail = message.slice(0, 500);
  if (job.attempts >= 6) {
    await env.DB.prepare(
      "UPDATE lecture_recording_jobs SET status = 'failed', download_url = '', locked_until = NULL, last_error = ?, updated_at = unixepoch() WHERE id = ?"
    ).bind(detail, job.id).run();
    await env.DB.prepare(
      "UPDATE lecture_sessions SET recording_status = 'error', recording_download_url = NULL, recording_error = ?, updated_at = unixepoch() WHERE id = ?"
    ).bind(detail, job.lecture_id).run();
    return;
  }
  const delaySeconds = Math.min(3600, 30 * (2 ** Math.max(0, job.attempts - 1)));
  await env.DB.prepare(
    "UPDATE lecture_recording_jobs SET status = 'retry', next_attempt_at = unixepoch() + ?, locked_until = NULL, last_error = ?, updated_at = unixepoch() WHERE id = ?"
  ).bind(delaySeconds, detail, job.id).run();
  await env.DB.prepare(
    "UPDATE lecture_sessions SET recording_status = CASE WHEN recording_file_id IS NULL THEN 'uploading' ELSE 'sharing' END, recording_error = ?, updated_at = unixepoch() WHERE id = ?"
  ).bind(detail, job.lecture_id).run();
}

async function completeOrScheduleSharing(env: Env, job: RecordingJob): Promise<void> {
  const pendingSql =
    "SELECT COUNT(*) AS count FROM lecture_attendance a " +
    "LEFT JOIN lecture_recording_access ra ON ra.lecture_id = a.lecture_id AND ra.user_id = a.user_id " +
    "WHERE a.lecture_id = ? AND a.user_id <> (SELECT owner_id FROM lecture_sessions WHERE id = ?) " +
    "AND a.first_joined_at IS NOT NULL AND (ra.user_id IS NULL OR (ra.status = 'failed' AND ra.attempts < 6))";
  const pending = await env.DB.prepare(pendingSql).bind(job.lecture_id, job.lecture_id)
    .first<{ count: number }>();

  if (Number(pending?.count || 0) > 0) {
    const nextSql =
      "SELECT MIN(CASE WHEN ra.user_id IS NULL THEN unixepoch() ELSE ra.next_attempt_at END) AS next_attempt " +
      "FROM lecture_attendance a LEFT JOIN lecture_recording_access ra " +
      "ON ra.lecture_id = a.lecture_id AND ra.user_id = a.user_id " +
      "WHERE a.lecture_id = ? AND a.user_id <> (SELECT owner_id FROM lecture_sessions WHERE id = ?) " +
      "AND a.first_joined_at IS NOT NULL AND (ra.user_id IS NULL OR (ra.status = 'failed' AND ra.attempts < 6))";
    const next = await env.DB.prepare(nextSql).bind(job.lecture_id, job.lecture_id)
      .first<{ next_attempt: number | null }>();
    await env.DB.prepare(
      "UPDATE lecture_recording_jobs SET status = 'sharing', attempts = 0, next_attempt_at = COALESCE(?, unixepoch() + 60), locked_until = NULL, updated_at = unixepoch() WHERE id = ?"
    ).bind(next?.next_attempt || null, job.id).run();
    await env.DB.prepare(
      "UPDATE lecture_sessions SET recording_status = 'sharing', recording_error = NULL, updated_at = unixepoch() WHERE id = ?"
    ).bind(job.lecture_id).run();
    return;
  }

  const permanent = await env.DB.prepare(
    "SELECT COUNT(*) AS count FROM lecture_recording_access WHERE lecture_id = ? AND status = 'failed' AND attempts >= 6"
  ).bind(job.lecture_id).first<{ count: number }>();
  const failedCount = Number(permanent?.count || 0);
  await env.DB.prepare(
    "UPDATE lecture_sessions SET recording_status = 'ready', recording_download_url = NULL, recording_error = ?, updated_at = unixepoch() WHERE id = ?"
  ).bind(
    failedCount ? failedCount + " attendee(s) could not be granted Google Drive access. The lecturer can review the attendance register." : null,
    job.lecture_id
  ).run();
  await env.DB.prepare(
    "UPDATE lecture_recording_jobs SET status = 'completed', attempts = 0, download_url = '', locked_until = NULL, last_error = NULL, updated_at = unixepoch() WHERE id = ?"
  ).bind(job.id).run();
}

async function processJob(env: Env, job: RecordingJob): Promise<void> {
  const session = await env.DB.prepare(
    "SELECT id, owner_id, title, recording_file_id, recording_web_view_link, recording_file_name FROM lecture_sessions WHERE id = ? LIMIT 1"
  ).bind(job.lecture_id).first<RecordingSession>();
  if (!session) throw new Error("The lecture associated with this recording no longer exists.");

  const connection = await getDriveConnection(env, session.owner_id);
  if (!connection) throw new Error("The lecturer must reconnect Google Drive before the recording can be delivered.");

  let fileId = session.recording_file_id || "";
  if (!fileId) {
    const safeTitle = session.title.replace(/[^a-z0-9 _-]/gi, "").trim().slice(0, 90) || "Lecture";
    const date = new Date().toISOString().slice(0, 10);
    const fileName = job.output_file_name || ("ClerkME - " + safeTitle + " - " + date + ".mp4");
    const existing = await findDriveRecording(env, connection, session.id);
    const uploaded = existing || await uploadRecordingToDrive(env, connection, {
      downloadUrl: job.download_url, fileName, fileSize: job.file_size_bytes, lectureId: session.id
    });
    if (!uploaded.id) throw new Error("Google Drive did not confirm the uploaded video.");
    fileId = uploaded.id;
    const watchUrl = uploaded.webViewLink || ("https://drive.google.com/file/d/" + fileId + "/view");
    await env.DB.prepare(
      "UPDATE lecture_sessions SET recording_file_id = ?, recording_web_view_link = ?, recording_file_name = ?, recording_size_bytes = ?, recording_duration_seconds = ?, recording_download_url = NULL, recording_status = 'sharing', recording_error = NULL, recording_completed_at = unixepoch(), updated_at = unixepoch() WHERE id = ?"
    ).bind(fileId, watchUrl, uploaded.name || fileName, job.file_size_bytes, job.duration_seconds, session.id).run();
  }

  const accessToken = await googleDriveAccessToken(env, connection.refresh_token_encrypted);
  const candidatesSql =
    "SELECT a.user_id, p.email, COALESCE(ra.attempts, 0) AS attempts " +
    "FROM lecture_attendance a JOIN student_profiles p ON p.id = a.user_id " +
    "LEFT JOIN lecture_recording_access ra ON ra.lecture_id = a.lecture_id AND ra.user_id = a.user_id " +
    "WHERE a.lecture_id = ? AND a.user_id <> ? AND a.first_joined_at IS NOT NULL " +
    "AND (ra.user_id IS NULL OR (ra.status = 'failed' AND ra.attempts < 6 AND ra.next_attempt_at <= unixepoch())) " +
    "ORDER BY a.first_joined_at ASC LIMIT ?";
  const candidates = await env.DB.prepare(candidatesSql)
    .bind(session.id, session.owner_id, SHARE_BATCH_SIZE).all<ShareCandidate>();

  for (const participant of candidates.results) {
    try {
      await shareDriveRecording(accessToken, fileId, participant.email, session.title);
      await env.DB.prepare(
        "INSERT INTO lecture_recording_access (lecture_id, user_id, status, error, attempts, next_attempt_at, shared_at, updated_at) " +
        "VALUES (?, ?, 'shared', NULL, 0, 0, unixepoch(), unixepoch()) " +
        "ON CONFLICT(lecture_id, user_id) DO UPDATE SET status = 'shared', error = NULL, attempts = 0, next_attempt_at = 0, shared_at = unixepoch(), updated_at = unixepoch()"
      ).bind(session.id, participant.user_id).run();
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Google Drive sharing failed.";
      const attempt = participant.attempts + 1;
      const delaySeconds = Math.min(3600, 60 * (2 ** Math.max(0, attempt - 1)));
      await env.DB.prepare(
        "INSERT INTO lecture_recording_access (lecture_id, user_id, status, error, attempts, next_attempt_at, shared_at, updated_at) " +
        "VALUES (?, ?, 'failed', ?, ?, unixepoch() + ?, NULL, unixepoch()) " +
        "ON CONFLICT(lecture_id, user_id) DO UPDATE SET status = 'failed', error = excluded.error, attempts = excluded.attempts, next_attempt_at = excluded.next_attempt_at, updated_at = unixepoch()"
      ).bind(session.id, participant.user_id, detail.slice(0, 200), attempt, delaySeconds).run();
    }
  }

  await completeOrScheduleSharing(env, job);
}

async function processOne(env: Env): Promise<void> {
  const job = await claimNextJob(env);
  if (!job) return;
  try {
    await processJob(env, job);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Recording delivery failed.";
    console.error("[ClerkME recording worker] Job failed.", {
      jobId: job.id, attempt: job.attempts, message: message.slice(0, 240)
    });
    await markJobFailure(env, job, message);
  }
}



type StudyRoomRecordingJob = {
  id: string; recording_id: string; room_id: string; download_url: string;
  file_size_bytes: number; duration_seconds: number | null;
  output_file_name: string | null; attempts: number;
};

async function claimNextStudyRoomJob(env: Env): Promise<StudyRoomRecordingJob | null> {
  const sql =
    "UPDATE study_room_recording_jobs " +
    "SET status = 'processing', attempts = attempts + 1, locked_until = unixepoch() + 1800, updated_at = unixepoch() " +
    "WHERE id = (SELECT id FROM study_room_recording_jobs WHERE " +
    "((status IN ('queued','retry','sharing') AND next_attempt_at <= unixepoch()) " +
    "OR (status = 'processing' AND COALESCE(locked_until, 0) < unixepoch())) " +
    "ORDER BY created_at ASC LIMIT 1) " +
    "RETURNING id, recording_id, room_id, download_url, file_size_bytes, duration_seconds, output_file_name, attempts";
  return env.DB.prepare(sql).first<StudyRoomRecordingJob>();
}

async function markStudyRoomJobFailure(env: Env, job: StudyRoomRecordingJob, message: string): Promise<void> {
  const detail = message.slice(0, 500);
  if (job.attempts >= 6) {
    await env.DB.prepare(
      "UPDATE study_room_recording_jobs SET status = 'failed', download_url = '', locked_until = NULL, last_error = ?, updated_at = unixepoch() WHERE id = ?"
    ).bind(detail, job.id).run();
    await env.DB.prepare(
      "UPDATE study_rooms SET recording_status = 'error', recording_download_url = NULL, recording_error = ?, updated_at = unixepoch() WHERE id = ?"
    ).bind(detail, job.room_id).run();
    return;
  }
  const delaySeconds = Math.min(3600, 30 * (2 ** Math.max(0, job.attempts - 1)));
  await env.DB.prepare(
    "UPDATE study_room_recording_jobs SET status = 'retry', next_attempt_at = unixepoch() + ?, locked_until = NULL, last_error = ?, updated_at = unixepoch() WHERE id = ?"
  ).bind(delaySeconds, detail, job.id).run();
  await env.DB.prepare(
    "UPDATE study_rooms SET recording_status = CASE WHEN recording_file_id IS NULL THEN 'uploading' ELSE 'sharing' END, recording_error = ?, updated_at = unixepoch() WHERE id = ?"
  ).bind(detail, job.room_id).run();
}

async function completeOrScheduleStudyRoomSharing(env: Env, job: StudyRoomRecordingJob): Promise<void> {
  const pending = await env.DB.prepare(
    "SELECT COUNT(*) AS count FROM study_room_members m " +
    "LEFT JOIN study_room_recording_access ra ON ra.room_id = m.room_id AND ra.user_id = m.user_id " +
    "WHERE m.room_id = ? AND m.user_id <> (SELECT owner_id FROM study_rooms WHERE id = ?) " +
    "AND m.joined_at IS NOT NULL AND (ra.user_id IS NULL OR (ra.status = 'failed' AND ra.attempts < 6))"
  ).bind(job.room_id, job.room_id).first<{ count: number }>();

  if (Number(pending?.count || 0) > 0) {
    const next = await env.DB.prepare(
      "SELECT MIN(CASE WHEN ra.user_id IS NULL THEN unixepoch() ELSE ra.next_attempt_at END) AS next_attempt " +
      "FROM study_room_members m LEFT JOIN study_room_recording_access ra " +
      "ON ra.room_id = m.room_id AND ra.user_id = m.user_id " +
      "WHERE m.room_id = ? AND m.user_id <> (SELECT owner_id FROM study_rooms WHERE id = ?) " +
      "AND m.joined_at IS NOT NULL AND (ra.user_id IS NULL OR (ra.status = 'failed' AND ra.attempts < 6))"
    ).bind(job.room_id, job.room_id).first<{ next_attempt: number | null }>();
    await env.DB.prepare(
      "UPDATE study_room_recording_jobs SET status = 'sharing', attempts = 0, next_attempt_at = COALESCE(?, unixepoch() + 60), locked_until = NULL, updated_at = unixepoch() WHERE id = ?"
    ).bind(next?.next_attempt || null, job.id).run();
    await env.DB.prepare(
      "UPDATE study_rooms SET recording_status = 'sharing', recording_error = NULL, updated_at = unixepoch() WHERE id = ?"
    ).bind(job.room_id).run();
    return;
  }

  const permanent = await env.DB.prepare(
    "SELECT COUNT(*) AS count FROM study_room_recording_access WHERE room_id = ? AND status = 'failed' AND attempts >= 6"
  ).bind(job.room_id).first<{ count: number }>();
  const failedCount = Number(permanent?.count || 0);
  await env.DB.prepare(
    "UPDATE study_rooms SET recording_status = 'ready', recording_download_url = NULL, recording_error = ?, updated_at = unixepoch() WHERE id = ?"
  ).bind(
    failedCount ? failedCount + " participant(s) could not be granted Google Drive access. The host can review the room member list." : null,
    job.room_id
  ).run();
  await env.DB.prepare(
    "UPDATE study_room_recording_jobs SET status = 'completed', attempts = 0, download_url = '', locked_until = NULL, last_error = NULL, updated_at = unixepoch() WHERE id = ?"
  ).bind(job.id).run();
}

async function processStudyRoomJob(env: Env, job: StudyRoomRecordingJob): Promise<void> {
  const room = await env.DB.prepare(
    "SELECT id, owner_id, title, recording_file_id, recording_web_view_link, recording_file_name FROM study_rooms WHERE id = ? LIMIT 1"
  ).bind(job.room_id).first<RecordingSession>();
  if (!room) throw new Error("The study room associated with this recording no longer exists.");

  const connection = await getDriveConnection(env, room.owner_id);
  if (!connection) throw new Error("The room host must reconnect Google Drive before the recording can be delivered.");

  let fileId = room.recording_file_id || "";
  if (!fileId) {
    const safeTitle = room.title.replace(/[^a-z0-9 _-]/gi, "").trim().slice(0, 90) || "Study Room";
    const date = new Date().toISOString().slice(0, 10);
    const fileName = job.output_file_name || ("ClerkME Study Room - " + safeTitle + " - " + date + ".mp4");
    const existing = await findDriveRecording(env, connection, room.id, "study_room");
    const uploaded = existing || await uploadRecordingToDrive(env, connection, {
      downloadUrl: job.download_url, fileName, fileSize: job.file_size_bytes, studyRoomId: room.id
    });
    if (!uploaded.id) throw new Error("Google Drive did not confirm the Study Room video upload.");
    fileId = uploaded.id;
    const watchUrl = uploaded.webViewLink || ("https://drive.google.com/file/d/" + fileId + "/view");
    await env.DB.prepare(
      "UPDATE study_rooms SET recording_file_id = ?, recording_web_view_link = ?, recording_file_name = ?, recording_size_bytes = ?, recording_duration_seconds = ?, recording_download_url = NULL, recording_status = 'sharing', recording_error = NULL, recording_completed_at = unixepoch(), updated_at = unixepoch() WHERE id = ?"
    ).bind(fileId, watchUrl, uploaded.name || fileName, job.file_size_bytes, job.duration_seconds, room.id).run();
  }

  const accessToken = await googleDriveAccessToken(env, connection.refresh_token_encrypted);
  const candidates = await env.DB.prepare(
    "SELECT m.user_id, p.email, COALESCE(ra.attempts, 0) AS attempts " +
    "FROM study_room_members m JOIN student_profiles p ON p.id = m.user_id " +
    "LEFT JOIN study_room_recording_access ra ON ra.room_id = m.room_id AND ra.user_id = m.user_id " +
    "WHERE m.room_id = ? AND m.user_id <> ? AND m.joined_at IS NOT NULL " +
    "AND (ra.user_id IS NULL OR (ra.status = 'failed' AND ra.attempts < 6 AND ra.next_attempt_at <= unixepoch())) " +
    "ORDER BY m.joined_at ASC LIMIT ?"
  ).bind(room.id, room.owner_id, SHARE_BATCH_SIZE).all<ShareCandidate>();

  for (const participant of candidates.results) {
    try {
      await shareDriveRecording(accessToken, fileId, participant.email, room.title, "study_room");
      await env.DB.prepare(
        "INSERT INTO study_room_recording_access (room_id, user_id, status, error, attempts, next_attempt_at, shared_at, updated_at) " +
        "VALUES (?, ?, 'shared', NULL, 0, 0, unixepoch(), unixepoch()) " +
        "ON CONFLICT(room_id, user_id) DO UPDATE SET status = 'shared', error = NULL, attempts = 0, next_attempt_at = 0, shared_at = unixepoch(), updated_at = unixepoch()"
      ).bind(room.id, participant.user_id).run();
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Google Drive sharing failed.";
      const attempt = participant.attempts + 1;
      const delaySeconds = Math.min(3600, 60 * (2 ** Math.max(0, attempt - 1)));
      await env.DB.prepare(
        "INSERT INTO study_room_recording_access (room_id, user_id, status, error, attempts, next_attempt_at, shared_at, updated_at) " +
        "VALUES (?, ?, 'failed', ?, ?, unixepoch() + ?, NULL, unixepoch()) " +
        "ON CONFLICT(room_id, user_id) DO UPDATE SET status = 'failed', error = excluded.error, attempts = excluded.attempts, next_attempt_at = excluded.next_attempt_at, updated_at = unixepoch()"
      ).bind(room.id, participant.user_id, detail.slice(0, 200), attempt, delaySeconds).run();
    }
  }

  await completeOrScheduleStudyRoomSharing(env, job);
}

async function processOneStudyRoom(env: Env): Promise<void> {
  const job = await claimNextStudyRoomJob(env);
  if (!job) return;
  try {
    await processStudyRoomJob(env, job);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Study Room recording delivery failed.";
    console.error("[ClerkME Study Room recording worker] Job failed.", {
      jobId: job.id, attempt: job.attempts, message: message.slice(0, 240)
    });
    await markStudyRoomJobFailure(env, job, message);
  }
}

export default {
  async scheduled(_controller: unknown, env: Env, context: { waitUntil(promise: Promise<unknown>): void }) {
    context.waitUntil(Promise.all([processOne(env), processOneStudyRoom(env)]));
  }
};
