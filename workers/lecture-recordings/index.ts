import type { Env } from "../../functions/_lib/auth";
import {
  findDriveRecording,
  getDriveConnection,
  googleDriveAccessToken,
  shareDriveRecording,
  uploadRecordingToDrive
} from "../../functions/_lib/google-drive";

type RecordingJob = {
  id: string;
  recording_id: string;
  lecture_id: string;
  download_url: string;
  file_size_bytes: number;
  duration_seconds: number | null;
  output_file_name: string | null;
  attempts: number;
};
type RecordingSession = {
  id: string;
  owner_id: string;
  title: string;
  recording_file_id: string | null;
  recording_web_view_link: string | null;
  recording_file_name: string | null;
};

async function claimNextJob(env: Env): Promise<RecordingJob | null> {
  return env.DB.prepare(\`
    UPDATE lecture_recording_jobs
    SET status = 'processing',
        attempts = attempts + 1,
        locked_until = unixepoch() + 1800,
        updated_at = unixepoch()
    WHERE id = (
      SELECT id FROM lecture_recording_jobs
      WHERE (
        (status IN ('queued','retry') AND next_attempt_at <= unixepoch())
        OR (status = 'processing' AND COALESCE(locked_until, 0) < unixepoch())
      )
      ORDER BY created_at ASC
      LIMIT 1
    )
    RETURNING id, recording_id, lecture_id, download_url, file_size_bytes,
      duration_seconds, output_file_name, attempts
  \`).first<RecordingJob>();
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

async function processJob(env: Env, job: RecordingJob): Promise<void> {
  const session = await env.DB.prepare(
    "SELECT id, owner_id, title, recording_file_id, recording_web_view_link, recording_file_name FROM lecture_sessions WHERE id = ? LIMIT 1"
  ).bind(job.lecture_id).first<RecordingSession>();
  if (!session) throw new Error("The lecture associated with this recording no longer exists.");

  const connection = await getDriveConnection({ request: new Request("https://clerkme.com.ng"), env, params: {} }, session.owner_id);
  if (!connection) throw new Error("The lecturer must reconnect Google Drive before the recording can be delivered.");

  let fileId = session.recording_file_id || "";
  let watchUrl = session.recording_web_view_link || "";
  let fileName = session.recording_file_name || "";
  if (!fileId) {
    const safeTitle = session.title.replace(/[^a-z0-9 _-]/gi, "").trim().slice(0, 90) || "Lecture";
    const date = new Date().toISOString().slice(0, 10);
    fileName = job.output_file_name || ("ClerkME - " + safeTitle + " - " + date + ".mp4");
    const existing = await findDriveRecording(env, connection, session.id);
    const uploaded = existing || await uploadRecordingToDrive(env, connection, {
      downloadUrl: job.download_url,
      fileName,
      fileSize: job.file_size_bytes,
      lectureId: session.id
    });
    if (!uploaded.id) throw new Error("Google Drive did not confirm the uploaded video.");
    fileId = uploaded.id;
    fileName = uploaded.name || fileName;
    watchUrl = uploaded.webViewLink || ("https://drive.google.com/file/d/" + fileId + "/view");
    await env.DB.prepare(
      "UPDATE lecture_sessions SET recording_file_id = ?, recording_web_view_link = ?, recording_file_name = ?, recording_size_bytes = ?, recording_duration_seconds = ?, recording_download_url = NULL, recording_status = 'sharing', recording_error = NULL, recording_completed_at = unixepoch(), updated_at = unixepoch() WHERE id = ?"
    ).bind(fileId, watchUrl, fileName, job.file_size_bytes, job.duration_seconds, session.id).run();
  }

  const accessToken = await googleDriveAccessToken(env, connection.refresh_token_encrypted);
  const participants = await env.DB.prepare(
    "SELECT a.user_id, p.email FROM lecture_attendance a JOIN student_profiles p ON p.id = a.user_id WHERE a.lecture_id = ? AND a.user_id <> ? AND a.first_joined_at IS NOT NULL ORDER BY a.first_joined_at ASC"
  ).bind(session.id, session.owner_id).all<{ user_id: string; email: string }>();

  const failures: string[] = [];
  for (const participant of participants.results) {
    const existing = await env.DB.prepare(
      "SELECT status FROM lecture_recording_access WHERE lecture_id = ? AND user_id = ? LIMIT 1"
    ).bind(session.id, participant.user_id).first<{ status: string }>();
    if (existing?.status === "shared") continue;
    try {
      await shareDriveRecording(accessToken, fileId, participant.email, session.title);
      await env.DB.prepare(
        "INSERT INTO lecture_recording_access (lecture_id, user_id, status, error, shared_at, updated_at) VALUES (?, ?, 'shared', NULL, unixepoch(), unixepoch()) ON CONFLICT(lecture_id, user_id) DO UPDATE SET status = 'shared', error = NULL, shared_at = unixepoch(), updated_at = unixepoch()"
      ).bind(session.id, participant.user_id).run();
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Google Drive sharing failed.";
      failures.push(participant.user_id);
      await env.DB.prepare(
        "INSERT INTO lecture_recording_access (lecture_id, user_id, status, error, shared_at, updated_at) VALUES (?, ?, 'failed', ?, NULL, unixepoch()) ON CONFLICT(lecture_id, user_id) DO UPDATE SET status = 'failed', error = excluded.error, updated_at = unixepoch()"
      ).bind(session.id, participant.user_id, detail.slice(0, 200)).run();
    }
  }

  if (failures.length) throw new Error(failures.length + " attendee(s) could not be granted access. Sharing will be retried.");
  await env.DB.prepare(
    "UPDATE lecture_sessions SET recording_status = 'ready', recording_download_url = NULL, recording_error = NULL, updated_at = unixepoch() WHERE id = ?"
  ).bind(session.id).run();
  await env.DB.prepare(
    "UPDATE lecture_recording_jobs SET status = 'completed', download_url = '', locked_until = NULL, last_error = NULL, updated_at = unixepoch() WHERE id = ?"
  ).bind(job.id).run();
}

async function processOne(env: Env): Promise<void> {
  const job = await claimNextJob(env);
  if (!job) return;
  try {
    await processJob(env, job);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Recording delivery failed.";
    console.error("[ClerkME recording worker] Job failed.", { jobId: job.id, attempt: job.attempts, message: message.slice(0, 240) });
    await markJobFailure(env, job, message);
  }
}

export default {
  async scheduled(_controller: ScheduledController, env: Env, context: ExecutionContext) {
    context.waitUntil(processOne(env));
  }
};
