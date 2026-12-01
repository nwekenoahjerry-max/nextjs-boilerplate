import { json, requireUser, isResponse, type AppContext } from "../../_lib/auth";
import { checkRealtimeKitConnection } from "../../_lib/realtimekit";

export const onRequestGet = async (context: AppContext) => {
  const user = await requireUser(context);
  if (isResponse(user)) return user;

  const startedAt = Date.now();
  if (!context.env.CLOUDFLARE_API_TOKEN?.trim()) {
    return json({
      ok: false,
      stage: "credential",
      error: "CLOUDFLARE_API_TOKEN is not configured in the production environment."
    }, 503);
  }

  try {
    const result = await checkRealtimeKitConnection(context.env);
    return json({
      ok: true,
      message: "RealtimeKit API connection and required host/participant presets are available.",
      presets: result.presets,
      latencyMs: Date.now() - startedAt
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Unknown RealtimeKit connection error.";
    console.error("[Study Rooms] RealtimeKit health check failed.", {
      userId: user.id,
      detail: detail.slice(0, 220)
    });
    if (/RealtimeKit API request failed \(HTTP (401|403)/i.test(detail)) {
      return json({
        ok: false,
        stage: "credential",
        error: "Cloudflare rejected the production API token. Verify Account → Realtime → Realtime Admin permission and that the secret value is correct."
      }, 503);
    }
    if (/did not respond within 15 seconds|timed out/i.test(detail)) {
      return json({
        ok: false,
        stage: "network",
        error: "Cloudflare RealtimeKit did not respond within 15 seconds. Check the connection and try again."
      }, 504);
    }
    return json({
      ok: false,
      stage: "configuration",
      error: detail.slice(0, 220)
    }, 502);
  }
};
