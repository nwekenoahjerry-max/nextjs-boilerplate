import type { Env } from "./auth";

const ACCOUNT_ID = "730b59c2c8256964921b5a031b614a29";
export const REALTIMEKIT_APP_ID = "f18cde2f-ad58-4bcd-8f28-46b8c5848e3d";
const REALTIMEKIT_API_TIMEOUT_MS = 15_000;

type ProviderEnvelope<T> = {
  success?: boolean;
  data?: T;
  errors?: Array<{ message?: string; code?: number }>;
  error?: { message?: string };
};

function providerError(payload: ProviderEnvelope<unknown>, status: number) {
  const detail = payload.errors?.map(item => item.message).filter(Boolean).join("; ")
    || payload.error?.message
    || "RealtimeKit request failed.";
  const providerCode = payload.errors?.map(item => item.code).find(code => typeof code === "number");
  return new Error(
    "RealtimeKit API request failed (HTTP " + status
    + (providerCode ? ", code " + providerCode : "") + "): " + detail.slice(0, 180)
  );
}

export async function realtimeKitRequest<T>(
  env: Env,
  path: string,
  method: "POST" | "PUT" | "GET",
  body?: Record<string, unknown>
): Promise<T> {
  const apiToken = env.CLOUDFLARE_API_TOKEN?.trim();
  if (!apiToken) {
    throw new Error("The CLOUDFLARE_API_TOKEN production secret is missing.");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REALTIMEKIT_API_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(
      "https://api.cloudflare.com/client/v4/accounts/" + ACCOUNT_ID + "/realtime/kit/" + REALTIMEKIT_APP_ID + path,
      {
        method,
        headers: {
          "Authorization": "Bearer " + apiToken,
          "Content-Type": "application/json",
          "Accept": "application/json"
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: controller.signal
      }
    );
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error("RealtimeKit did not respond within 15 seconds. Check the Cloudflare API token and retry.");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }

  const payload = await response.json().catch(() => ({})) as ProviderEnvelope<T>;
  if (!response.ok || payload.success === false || payload.data == null) {
    throw providerError(payload, response.status);
  }
  return payload.data;
}

export async function checkRealtimeKitConnection(env: Env): Promise<{ presets: string[] }> {
  const presets = await realtimeKitRequest<Array<{ name?: string }>>(env, "/presets", "GET");
  const names = presets.map(preset => String(preset.name || "")).filter(Boolean);
  const required = ["group_call_host", "group_call_cohost", "group_call_participant"];
  const missing = required.filter(name => !names.includes(name));
  if (missing.length) {
    throw new Error("RealtimeKit is reachable, but required meeting presets are missing: " + missing.join(", ") + ".");
  }
  return { presets: required };
}

export async function checkRealtimeKitWebinarPresets(env: Env): Promise<{ presets: string[] }> {
  const presets = await realtimeKitRequest<Array<{ name?: string }>>(env, "/presets", "GET");
  const names = presets.map(preset => String(preset.name || "")).filter(Boolean);
  const required = ["webinar_presenter", "webinar_viewer"];
  const missing = required.filter(name => !names.includes(name));
  if (missing.length) {
    throw new Error("RealtimeKit is reachable, but the Lecture Hall webinar presets are missing: " + missing.join(", ") + ".");
  }
  return { presets: required };
}

export async function createRealtimeKitWebinarParticipantToken(
  env: Env,
  meetingId: string,
  options: { userId: string; name: string; isPresenter: boolean; expiresAt: number }
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const expires = Math.max(now + 60, options.expiresAt);
  const data = await realtimeKitRequest<{ token?: string }>(
    env,
    "/meetings/" + encodeURIComponent(meetingId) + "/participants",
    "POST",
    {
      custom_participant_id: options.userId,
      name: options.name.slice(0, 100),
      preset_name: options.isPresenter ? "webinar_presenter" : "webinar_viewer",
      token: {
        not_before: new Date((now - 30) * 1000).toISOString(),
        expires_on: new Date(expires * 1000).toISOString()
      }
    }
  );
  if (!data.token) throw new Error("RealtimeKit did not return a webinar participant access token.");
  return data.token;
}

export async function createRealtimeKitMeeting(env: Env, title: string): Promise<string> {
  const data = await realtimeKitRequest<{ id?: string }>(
    env,
    "/meetings",
    "POST",
    {
      title,
      persist_chat: true,
      record_on_start: false,
      transcribe_on_end: false,
      summarize_on_end: false,
      session_keep_alive_time_in_secs: 300
    }
  );
  if (!data.id) throw new Error("RealtimeKit created a meeting without returning its meeting ID.");
  return data.id;
}

export async function createRealtimeKitParticipantToken(
  env: Env,
  meetingId: string,
  options: { userId: string; name: string; isHost: boolean; isCohost?: boolean; expiresAt: number }
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const expires = Math.max(now + 60, options.expiresAt);
  const data = await realtimeKitRequest<{ token?: string }>(
    env,
    "/meetings/" + encodeURIComponent(meetingId) + "/participants",
    "POST",
    {
      custom_participant_id: options.userId,
      name: options.name.slice(0, 100),
      preset_name: options.isHost ? "group_call_host" : options.isCohost ? "group_call_cohost" : "group_call_participant",
      token: {
        not_before: new Date((now - 30) * 1000).toISOString(),
        expires_on: new Date(expires * 1000).toISOString()
      }
    }
  );
  if (!data.token) throw new Error("RealtimeKit did not return a participant access token.");
  return data.token;
}

export async function kickAllRealtimeKitParticipants(env: Env, meetingId: string): Promise<number> {
  const data = await realtimeKitRequest<{ kicked_participants_count?: number }>(
    env,
    "/meetings/" + encodeURIComponent(meetingId) + "/active-session/kick-all",
    "POST"
  );
  return Number(data.kicked_participants_count || 0);
}


export type RealtimeKitRecording = {
  id?: string;
  status?: string;
  download_url?: string;
  download_url_expiry?: string;
  file_size?: number;
  output_file_name?: string;
  recording_duration?: number;
  meeting_id?: string;
  session_id?: string;
};

export type RealtimeKitRecordingOptions = {
  allowMultipleRecordings?: boolean;
  maxSeconds?: number;
};

export async function startRealtimeKitRecording(
  env: Env,
  meetingId: string,
  options: RealtimeKitRecordingOptions = {}
): Promise<RealtimeKitRecording> {
  const maxSeconds = Math.min(86_400, Math.max(60, Math.floor(options.maxSeconds ?? 14_400)));
  return realtimeKitRequest<RealtimeKitRecording>(env, "/recordings", "POST", {
    meeting_id: meetingId,
    allow_multiple_recordings: options.allowMultipleRecordings ?? false,
    max_seconds: maxSeconds,
    realtimekit_bucket_config: { enabled: true }
  });
}

export async function stopRealtimeKitRecording(env: Env, recordingId: string): Promise<RealtimeKitRecording> {
  return realtimeKitRequest<RealtimeKitRecording>(
    env,
    "/recordings/" + encodeURIComponent(recordingId),
    "PUT",
    { action: "stop" }
  );
}
