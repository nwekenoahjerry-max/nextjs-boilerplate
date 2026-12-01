import type { AppContext } from "../../_lib/auth";
import { getDriveConnection, googleDriveAccessToken, shareDriveRecording, uploadRecordingToDrive } from "../../_lib/google-drive";

type RecordingEvent = {
  event?: string;
  recording?: {
    id?: string; recordingId?: string; status?: string; downloadUrl?: string;
    fileSize?: number | string; outputFileName?: string; recordingDuration?: number;
    meetingId?: string; stoppedTime?: string;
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
  const base64Key = pem.replace(/\\n/g, "\n").replace(/-----BEGIN PUBLIC KEY-----/g, "").replace(/-----END PUBLIC KEY-----/g, "").replace(/\\s+/g, "").replace(/\s+/g, "");
  const binary = atob(base64Key);
  const keyBytes = Uint8Array.from(binary, character => character.charCodeAt(0));
  const key = await crypto.subtle.importKey("spki", keyBytes, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const signatureBytes = Uint8Array.from(atob(signature), character => character.charCodeAt(0));
  return crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, signatureBytes, body);
}

async function processUploadedRecording(context: AppContext, event: RecordingEvent): Promise<void> {
  const recording = event.recording;
  const meetingId = recording?.meetingId || "";
  const recordingId = recording?.recordingId || recording?.id || "";
  const downloadUrl = recording?.downloadUrl || "";
  const fileSize = Number(recording?.fileSize || 0);
  if (!meetingId || !recordingId || !downloadUrl) throw new Error("RealtimeKit upload event is missing its recording details.");
  const session = await context.env.DB.prepare(
    "SELECT id, owner_id, title, timezone, recording_id FROM lecture_sessions WHERE realtimekit_meeting_id = ? LIMIT 1"
  ).bind(meetingId).first<{
    id: string; owner_id: string; title: string; timezone: string; recording_id: string | null;
  }>();
  if (!session) return;
  if (session.recording_id && session.recording_id !== recordingId) return;
  await context.env.DB.prepare(
    "UPDATE lecture_sessions SET recording_status = 'uploading', recording_download_url = ?, recording_size_bytes = ?, recording_duration_seconds = ?, updated_at = unixepoch() WHERE id = ?"
  ).bind(downloadUrl, fileSize || null, Number(recording?.recordingDuration) || null, session.id).run();

  try {
    const connection = await getDriveConnection(context, session.owner_id);
    if (!connection) throw new Error("The lecturer's Google Drive connection is no longer available.");
    const safeTitle = session.title.replace(/[^a-z0-9 _-]/gi, "").trim().slice(0, 90) || "Lecture";
    const date = new Date().toISOString().slice(0, 10);
    const fileName = "ClerkME - " + safeTitle + " - " + date + ".mp4";
    const uploaded = await uploadRecordingToDrive(context.env, connection, {
      downloadUrl,
      fileName,
      fileSize,
      lectureId: session.id
    });
    if (!uploaded.id) throw new Error("Google Drive did not confirm the uploaded video.");
    const watchUrl = uploaded.webViewLink || "https://drive.google.com/file/d/" + uploaded.id + "/view";
    await context.env.DB.prepare(
      "UPDATE lecture_sessions SET recording_status = 'sharing', recording_file_id = ?, recording_web_view_link = ?, recording_file_name = ?, recording_download_url = NULL, recording_error = NULL, recording_completed_at = unixepoch(), updated_at = unixepoch() WHERE id = ?"
    ).bind(uploaded.id, watchUrl, uploaded.name || fileName, session.id).run();

    const token = await googleDriveAccessToken(context.env, connection.refresh_token_encrypted);
    const participants = await context.env.DB.prepare(
      "SELECT a.user_id, p.email FROM lecture_attendance a JOIN student_profiles p ON p.id = a.user_id WHERE a.lecture_id = ? AND a.user_id <> ? AND a.first_joined_at IS NOT NULL ORDER BY a.first_joined_at ASC"
    ).bind(session.id, session.owner_id).all<{ user_id: string; email: string }>();
    let failures = 0;
    for (const participant of participants.results) {
      try {
        await shareDriveRecording(token, uploaded.id, participant.email, session.title);
        await context.env.DB.prepare(
          "INSERT INTO lecture_recording_access (lecture_id, user_id, status, error, shared_at, updated_at) VALUES (?, ?, 'shared', NULL, unixepoch(), unixepoch()) ON CONFLICT(lecture_id, user_id) DO UPDATE SET status = 'shared', error = NULL, shared_at = unixepoch(), updated_at = unixepoch()"
        ).bind(session.id, participant.user_id).run();
      } catch (error) {
        failures += 1;
        const detail = error instanceof Error ? error.message : "Google Drive could not share this recording.";
        await context.env.DB.prepare(
          "INSERT INTO lecture_recording_access (lecture_id, user_id, status, error, shared_at, updated_at) VALUES (?, ?, 'failed', ?, NULL, unixepoch()) ON CONFLICT(lecture_id, user_id) DO UPDATE SET status = 'failed', error = excluded.error, updated_at = unixepoch()"
        ).bind(session.id, participant.user_id, detail.slice(0, 200)).run();
      }
    }
    await context.env.DB.prepare(
      "UPDATE lecture_sessions SET recording_status = 'ready', recording_error = ?, updated_at = unixepoch() WHERE id = ?"
    ).bind(failures ? failures + " participant(s) could not be granted Drive access; lecturer can review the sharing status." : null, session.id).run();
  } catch (error) {
    const detail = error instanceof Error ? error.message : "The recording could not be delivered to Google Drive.";
    await context.env.DB.prepare(
      "UPDATE lecture_sessions SET recording_status = 'error', recording_error = ?, updated_at = unixepoch() WHERE id = ?"
    ).bind(detail.slice(0, 500), session.id).run();
    console.error("[Lecture Hall] Google Drive recording delivery failed.", { lectureId: session.id, detail: detail.slice(0, 180) });
  }
}

export const onRequestPost = async (context: AppContext) => {
  const signature = context.request.headers.get("rtk-signature") || "";
  const deliveryId = context.request.headers.get("rtk-uuid") || "";
  if (!signature) return new Response("Missing RealtimeKit signature.", { status: 400 });
  const body = await context.request.arrayBuffer();
  let valid = false;
  try { valid = await verifyRealtimeKitSignature(body, signature); } catch { valid = false; }
  if (!valid) return new Response("Invalid RealtimeKit signature.", { status: 401 });

  let event: RecordingEvent;
  try { event = JSON.parse(new TextDecoder().decode(body)) as RecordingEvent; }
  catch { return new Response("Invalid event body.", { status: 400 }); }
  if (event.event !== "recording.statusUpdate") return new Response(null, { status: 200 });
  const recording = event.recording;
  if (!recording?.meetingId || !recording.status) return new Response("Incomplete recording event.", { status: 400 });
  const recordingId = recording.recordingId || recording.id || "";
  if (recording.status === "ERRORED") {
    await context.env.DB.prepare(
      "UPDATE lecture_sessions SET recording_status = 'error', recording_error = 'RealtimeKit could not produce the recording.', updated_at = unixepoch() WHERE realtimekit_meeting_id = ?"
    ).bind(recording.meetingId).run();
    return new Response(null, { status: 200 });
  }
  if (recording.status !== "UPLOADED") {
    await context.env.DB.prepare(
      "UPDATE lecture_sessions SET recording_status = ?, recording_id = COALESCE(recording_id, ?), updated_at = unixepoch() WHERE realtimekit_meeting_id = ? AND recording_status <> 'ready'"
    ).bind(recording.status === "RECORDING" ? "recording" : "uploading", recordingId || null, recording.meetingId).run();
    return new Response(null, { status: 200 });
  }

  if (deliveryId) {
    const inserted = await context.env.DB.prepare(
      "INSERT OR IGNORE INTO realtimekit_webhook_events (delivery_id, event_type, received_at) VALUES (?, ?, unixepoch())"
    ).bind(deliveryId, event.event).run() as { meta?: { changes?: number } };
    if (!inserted?.meta?.changes) return new Response(null, { status: 200 });
  }
  const task = processUploadedRecording(context, event).catch(error => {
    console.error("[Lecture Hall] RealtimeKit recording webhook task failed.", error instanceof Error ? error.message : "Unknown failure");
  });
  if (context.waitUntil) context.waitUntil(task);
  else await task;
  return new Response(null, { status: 200 });
};
