import { json, requireUser, isResponse, sha256, type AppContext } from "../../_lib/auth";
import { createDriveFolder, encryptDriveRefreshToken, getDriveConnection } from "../../_lib/google-drive";

type GoogleTokenPayload = { access_token?: string; refresh_token?: string; error?: string; error_description?: string };
const redirect = (request: Request, state: string, returnTo: string = "lecture-hall") => Response.redirect(new URL("/?open=" + (returnTo === "rooms" ? "rooms" : "lecture-hall") + "&drive=" + encodeURIComponent(state), request.url).toString(), 302);

export const onRequestGet = async (context: AppContext) => {
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const url = new URL(context.request.url);
  const state = url.searchParams.get("state") || "";
  const code = url.searchParams.get("code") || "";
  if (!state || !/^[a-f0-9]{64}$/i.test(state) || !code) return redirect(context.request, "error");
  const stored = await context.env.DB.prepare(
    "SELECT state_hash, return_to FROM google_drive_oauth_states WHERE state_hash = ? AND user_id = ? AND expires_at > unixepoch() LIMIT 1"
  ).bind(await sha256(state), user.id).first<{ state_hash: string; return_to: string }>();
  if (!stored) return redirect(context.request, "expired");
  const returnTo = stored.return_to === "rooms" ? "rooms" : "lecture-hall";
  await context.env.DB.prepare("DELETE FROM google_drive_oauth_states WHERE state_hash = ?").bind(stored.state_hash).run();

  const redirectUri = new URL("/api/google-drive/callback", context.request.url).toString();
  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({
      code,
      client_id: context.env.GOOGLE_CLIENT_ID,
      client_secret: context.env.GOOGLE_CLIENT_SECRET || "",
      redirect_uri: redirectUri,
      grant_type: "authorization_code"
    })
  });
  const tokenData = await tokenResponse.json().catch(() => ({})) as GoogleTokenPayload;
  if (!tokenResponse.ok || !tokenData.access_token) {
    console.error("[Google Drive] OAuth token exchange failed.", tokenData.error || tokenResponse.status);
    return redirect(context.request, "error", returnTo);
  }
  const profileResponse = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
    headers: { Authorization: "Bearer " + tokenData.access_token, Accept: "application/json" }
  });
  const profile = await profileResponse.json().catch(() => ({})) as { email?: string; verified_email?: boolean };
  if (!profileResponse.ok || !profile.email || profile.verified_email === false) return redirect(context.request, "error", returnTo);

  const previous = await getDriveConnection(context.env, user.id);
  const encrypted = tokenData.refresh_token
    ? await encryptDriveRefreshToken(context.env, tokenData.refresh_token)
    : previous?.refresh_token_encrypted || "";
  if (!encrypted) return redirect(context.request, "reauthorise", returnTo);
  let folderId = previous?.folder_id || null;
  if (!folderId) folderId = await createDriveFolder(context.env, encrypted);
  await context.env.DB.prepare(
    "INSERT INTO google_drive_connections (user_id, google_email, refresh_token_encrypted, folder_id, created_at, updated_at) VALUES (?, ?, ?, ?, unixepoch(), unixepoch()) ON CONFLICT(user_id) DO UPDATE SET google_email = excluded.google_email, refresh_token_encrypted = excluded.refresh_token_encrypted, folder_id = COALESCE(google_drive_connections.folder_id, excluded.folder_id), updated_at = unixepoch()"
  ).bind(user.id, profile.email.toLowerCase(), encrypted, folderId).run();
  return redirect(context.request, "connected", returnTo);
};

/**
 * GIS popup authorisation endpoint.
 * The browser receives an OAuth code in a popup callback and posts it here.
 * Google recommends validating both the same-origin Origin and the
 * X-Requested-With header for this popup code flow.
 */
export const onRequestPost = async (context: AppContext) => {
  const requestOrigin = new URL(context.request.url).origin;
  const origin = context.request.headers.get("Origin");
  if (!origin || origin !== requestOrigin ||
      context.request.headers.get("X-Requested-With") !== "XmlHttpRequest") {
    return json({ error: "This Google Drive authorisation request could not be verified. Please retry from ClerkMe." }, 403);
  }
  if (!context.env.GOOGLE_CLIENT_ID || !context.env.GOOGLE_CLIENT_SECRET || !context.env.GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY) {
    return json({ error: "Google Drive connection is not fully configured on ClerkMe." }, 503);
  }

  const user = await requireUser(context);
  if (isResponse(user)) return user;

  let body: { code?: string };
  try {
    body = await context.request.json() as { code?: string };
  } catch {
    return json({ error: "Google returned an invalid authorisation response." }, 400);
  }
  const code = typeof body.code === "string" ? body.code.trim() : "";
  if (!code || code.length > 4096) {
    return json({ error: "Google did not return a valid authorisation code. Please try again." }, 400);
  }

  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({
      code,
      client_id: context.env.GOOGLE_CLIENT_ID,
      client_secret: context.env.GOOGLE_CLIENT_SECRET,
      redirect_uri: requestOrigin,
      grant_type: "authorization_code"
    })
  });
  const tokenData = await tokenResponse.json().catch(() => ({})) as GoogleTokenPayload;
  if (!tokenResponse.ok || !tokenData.access_token) {
    const providerError = tokenData.error || "token_exchange_failed";
    console.error("[Google Drive] Popup token exchange failed.", providerError, tokenResponse.status);
    const message = providerError === "redirect_uri_mismatch"
      ? "Google rejected ClerkMe's website origin. The Google OAuth client must include https://clerkme.com.ng under Authorised JavaScript origins (and www.clerkme.com.ng if that host is used)."
      : providerError === "invalid_grant"
        ? "Google rejected this temporary authorisation code. Please close the popup and try again."
        : "Google could not complete the Drive permission exchange. Check the Google OAuth app configuration and try again.";
    return json({ error: message, providerCode: providerError }, 400);
  }

  const profileResponse = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
    headers: { Authorization: "Bearer " + tokenData.access_token, Accept: "application/json" }
  });
  const profile = await profileResponse.json().catch(() => ({})) as { email?: string; verified_email?: boolean };
  if (!profileResponse.ok || !profile.email || profile.verified_email === false) {
    console.error("[Google Drive] Could not verify the authorised Google account.", profileResponse.status);
    return json({ error: "ClerkMe could not verify the Google account that approved Drive access." }, 400);
  }

  const previous = await getDriveConnection(context.env, user.id);
  const previousMatchesAuthorisedAccount = previous?.google_email.toLowerCase() === profile.email.toLowerCase();
  const encrypted = tokenData.refresh_token
    ? await encryptDriveRefreshToken(context.env, tokenData.refresh_token)
    : previousMatchesAuthorisedAccount ? previous?.refresh_token_encrypted || "" : "";
  if (!encrypted) {
    return json({
      error: "Google did not issue ongoing Drive access. This can happen when ClerkMe was authorised before. Remove ClerkMe from your Google Account's third-party connections, then connect Drive once more."
    }, 409);
  }

  // Store the refresh token before any optional setup. The worker creates
  // the recordings folder lazily when the user first saves a recording.
  await context.env.DB.prepare(
    "INSERT INTO google_drive_connections (user_id, google_email, refresh_token_encrypted, folder_id, created_at, updated_at) VALUES (?, ?, ?, ?, unixepoch(), unixepoch()) ON CONFLICT(user_id) DO UPDATE SET google_email = excluded.google_email, refresh_token_encrypted = excluded.refresh_token_encrypted, folder_id = COALESCE(google_drive_connections.folder_id, excluded.folder_id), updated_at = unixepoch()"
  ).bind(user.id, profile.email.toLowerCase(), encrypted, previous?.folder_id || null).run();

  return json({ connected: true, email: profile.email.toLowerCase() });
};
