import type { AppContext } from "../../_lib/auth";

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
  if (event.event !== "recording.statusUpdate") return new Response(null, { status: 200 });

  const recording = event.recording;
  const meetingId = recording?.meetingId || "";
  const recordingId = recording?.recordingId || recording?.id || "";
  const status = recording?.status || "";
  if (!meetingId || !recordingId || !status) return new Response("Incomplete recording event.", { status: 400 });

  const lecture = await context.env.DB.prepare(
    "SELECT id, recording_id FROM lecture_sessions WHERE realtimekit_meeting_id = ? LIMIT 1"
  ).bind(meetingId).first<{ id: string; recording_id: string | null }>();
  const room = lecture ? null : await context.env.DB.prepare(
    "SELECT id, recording_id FROM study_rooms WHERE realtimekit_meeting_id = ? LIMIT 1"
  ).bind(meetingId).first<{ id: string; recording_id: string | null }>();

  const session = lecture || room;
  if (!session) return new Response(null, { status: 200 });
  if (session.recording_id && session.recording_id !== recordingId) return new Response(null, { status: 200 });

  const isStudyRoom = Boolean(room);
  const sessionTable = isStudyRoom ? "study_rooms" : "lecture_sessions";
  const jobTable = isStudyRoom ? "study_room_recording_jobs" : "lecture_recording_jobs";
  const sessionIdColumn = isStudyRoom ? "room_id" : "lecture_id";

  if (status === "ERRORED") {
    await context.env.DB.prepare(
      "UPDATE " + sessionTable + " SET recording_status = 'error', recording_error = 'RealtimeKit could not produce the recording.', updated_at = unixepoch() WHERE id = ?"
    ).bind(session.id).run();
    return new Response(null, { status: 200 });
  }

  if (status === "UPLOADED") {
    const downloadUrl = recording?.downloadUrl || "";
    const fileSize = Number(recording?.fileSize || 0);
    if (!downloadUrl.startsWith("https://") || !Number.isSafeInteger(fileSize) || fileSize <= 0) {
      return new Response("Uploaded recording event is missing a valid download URL or file size.", { status: 500 });
    }

    const jobId = crypto.randomUUID();
    await context.env.DB.prepare(
      "INSERT OR IGNORE INTO " + jobTable + " (id, recording_id, " + sessionIdColumn + ", download_url, file_size_bytes, duration_seconds, output_file_name, status, attempts, next_attempt_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'queued', 0, unixepoch(), unixepoch(), unixepoch())"
    ).bind(
      jobId,
      recordingId,
      session.id,
      downloadUrl,
      fileSize,
      Number(recording?.recordingDuration) || null,
      typeof recording?.outputFileName === "string" ? recording.outputFileName.slice(0, 180) : null
    ).run();

    if (deliveryId) {
      await context.env.DB.prepare(
        "INSERT OR IGNORE INTO realtimekit_webhook_events (delivery_id, event_type, received_at) VALUES (?, ?, unixepoch())"
      ).bind(deliveryId, event.event).run();
    }
    await context.env.DB.prepare(
      "UPDATE " + sessionTable + " SET recording_id = ?, recording_status = 'uploading', recording_error = NULL, updated_at = unixepoch() WHERE id = ?"
    ).bind(recordingId, session.id).run();

    // Kick the matching private-R2 transfer immediately instead of waiting
    // for the next one-minute cron tick. The Worker verifies the original
    // RealtimeKit signature again; cron remains the retry and recovery path.
    const dispatch = fetch("https://clerkme-lecture-recordings.nwekenoahjerry.workers.dev", {
      method: "POST",
      headers: { "Content-Type": "application/json", "rtk-signature": signature },
      body: body.slice(0)
    }).then(response => {
      if (!response.ok) console.warn("[RealtimeKit] Immediate recording transfer dispatch was not accepted.", response.status);
    }).catch(error => {
      console.warn("[RealtimeKit] Immediate recording transfer dispatch failed; scheduled retry remains active.", error instanceof Error ? error.message : "Unknown error");
    });
    if (context.waitUntil) context.waitUntil(dispatch);
    else void dispatch;

    return new Response(null, { status: 202 });
  }

  const mappedStatus = status === "RECORDING" || status === "INVOKED"
    ? "recording"
    : status === "UPLOADING" ? "uploading"
    : status === "PAUSED" ? "paused"
    : "uploading";
  await context.env.DB.prepare(
    "UPDATE " + sessionTable + " SET recording_id = ?, recording_status = ?, updated_at = unixepoch() WHERE id = ?"
  ).bind(recordingId, mappedStatus, session.id).run();
  return new Response(null, { status: 200 });
};
