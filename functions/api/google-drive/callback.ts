import { cookieHeader, isResponse, requireUser, sha256, type AppContext } from "../../_lib/auth";
import { createDriveFolder, encryptDriveRefreshToken, getDriveConnection } from "../../_lib/google-drive";
import { verifyGoogleIdToken } from "../auth/google";
type GoogleTokenPayload = { access_token?: string; refresh_token?: string; id_token?: string; scope?: string; error?: string; error_description?: string };
const STATE_COOKIE = "__Host-clerkme_google_login_state";
const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
const CLEAR_STATE_COOKIE = STATE_COOKIE + "=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0";
const randomHex = (bytes: number) => Array.from(crypto.getRandomValues(new Uint8Array(bytes)), byte => byte.toString(16).padStart(2, "0")).join("");
const cookieValue = (request: Request, name: string) => {
  const prefix = name + "=";
  return (request.headers.get("Cookie") || "").split(";").map(part => part.trim()).find(part => part.startsWith(prefix))?.slice(prefix.length) || "";
};
const redirect = (request: Request, state: string, returnTo: string = "lecture-hall") => Response.redirect(new URL("/?open=" + (returnTo === "rooms" ? "rooms" : "lecture-hall") + "&drive=" + encodeURIComponent(state), request.url).toString(), 302);
const redirectGoogleLogin = (request: Request, status: "error" | "cancelled" = "error") => {
  const headers = new Headers({ Location: new URL("/login?google=" + status, request.url).toString() });
  headers.append("Set-Cookie", CLEAR_STATE_COOKIE);
  return new Response(null, { status: 302, headers });
};
const finishGoogleLogin = (request: Request, sessionToken: string) => {
  const headers = new Headers({ Location: new URL("/?welcome=1", request.url).toString() });
  headers.append("Set-Cookie", cookieHeader(sessionToken, 60 * 60 * 24 * 7));
  headers.append("Set-Cookie", CLEAR_STATE_COOKIE);
  return new Response(null, { status: 302, headers });
};

async function completeGoogleLogin(context: AppContext, code: string, driveRequested: boolean) {
  const request = context.request;
  const env = context.env;
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return redirectGoogleLogin(request);
  const ipHash = await sha256("google-auth:" + (request.headers.get("CF-Connecting-IP") || "unknown"));
  await env.DB.prepare("INSERT INTO auth_rate_limits (bucket_hash, hits, window_started_at) VALUES (?, 1, unixepoch()) ON CONFLICT(bucket_hash) DO UPDATE SET hits = CASE WHEN window_started_at <= unixepoch() - 900 THEN 1 ELSE hits + 1 END, window_started_at = CASE WHEN window_started_at <= unixepoch() - 900 THEN unixepoch() ELSE window_started_at END").bind(ipHash).run();
  const rate = await env.DB.prepare("SELECT hits FROM auth_rate_limits WHERE bucket_hash = ?").bind(ipHash).first<{ hits: number }>();
  if ((rate?.hits || 0) > 20) return redirectGoogleLogin(request);
  const redirectUri = new URL("/api/google-drive/callback", request.url).toString();
  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: redirectUri, grant_type: "authorization_code" })
  });
  const tokenData = await tokenResponse.json().catch(() => ({})) as GoogleTokenPayload;
  if (!tokenResponse.ok || !tokenData.access_token || !tokenData.id_token) {
    console.error("[Google sign-in] OAuth code exchange failed.", tokenData.error || tokenResponse.status);
    return redirectGoogleLogin(request);
  }
  const claims = await verifyGoogleIdToken(tokenData.id_token, env.GOOGLE_CLIENT_ID);
  if (!claims?.sub || !claims.email) return redirectGoogleLogin(request);
  const email = claims.email.toLowerCase();
  const linked = await env.DB.prepare("SELECT user_id FROM google_identities WHERE google_sub = ?").bind(claims.sub).first<{ user_id: string }>();
  let userId = linked?.user_id;
  if (!userId) {
    const existing = await env.DB.prepare("SELECT id FROM student_profiles WHERE email = ? COLLATE NOCASE").bind(email).first<{ id: string }>();
    userId = existing?.id || crypto.randomUUID();
    if (!existing) {
      await env.DB.prepare("INSERT INTO student_profiles (id, email, password_salt, password_hash, full_name, school, level, country, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, unixepoch(), unixepoch())")
        .bind(userId, email, randomHex(16), randomHex(32), claims.name || "ClerkMe user", "", "", "").run();
    }
    await env.DB.prepare("INSERT INTO google_identities (google_sub, user_id, created_at) VALUES (?, ?, unixepoch())").bind(claims.sub, userId).run();
  }
  await env.DB.prepare("UPDATE student_profiles SET email_verified_at = COALESCE(email_verified_at, unixepoch()), last_seen_at = unixepoch(), updated_at = unixepoch() WHERE id = ?").bind(userId).run();

  // Keep an existing manually connected Drive account; do not silently replace it.
  const grantedScopes = (tokenData.scope || "").split(" ");
  if (driveRequested && grantedScopes.includes(DRIVE_SCOPE)) {
    const previous = await getDriveConnection(env, userId);
    const sameDriveAccount = !previous || previous.google_email.toLowerCase() === email;
    const encrypted = sameDriveAccount ? (tokenData.refresh_token ? await encryptDriveRefreshToken(env, tokenData.refresh_token) : previous?.refresh_token_encrypted || "") : "";
    if (encrypted && sameDriveAccount) {
      let folderId = previous?.folder_id || null;
      if (!folderId) {
        try { folderId = await createDriveFolder(env, encrypted); }
        catch (error) { console.error("[Google sign-in] Drive folder setup deferred.", error instanceof Error ? error.message : "Unknown error"); }
      }
      await env.DB.prepare("INSERT INTO google_drive_connections (user_id, google_email, refresh_token_encrypted, folder_id, created_at, updated_at) VALUES (?, ?, ?, ?, unixepoch(), unixepoch()) ON CONFLICT(user_id) DO UPDATE SET google_email = excluded.google_email, refresh_token_encrypted = excluded.refresh_token_encrypted, folder_id = COALESCE(google_drive_connections.folder_id, excluded.folder_id), updated_at = unixepoch()").bind(userId, email, encrypted, folderId).run();
    }
  }
  const sessionToken = randomHex(32);
  const sessionHash = await sha256(sessionToken);
  await env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, unixepoch() + 604800, unixepoch())").bind(sessionHash, userId).run();
  return finishGoogleLogin(request, sessionToken);
}

export const onRequestGet = async (context: AppContext) => {
  const request = context.request;
  const env = context.env;
  const url = new URL(request.url);
  const state = url.searchParams.get("state") || "";
  const loginCookie = cookieValue(request, STATE_COOKIE).split(".");
  if (state && /^[a-f0-9]{64}$/i.test(state) && loginCookie[0] === state && (loginCookie[1] === "drive" || loginCookie[1] === "identity")) {
    if (url.searchParams.get("error") === "access_denied") return redirectGoogleLogin(request, "cancelled");
    const code = url.searchParams.get("code") || "";
    if (!code) return redirectGoogleLogin(request);
    try { return await completeGoogleLogin(context, code, loginCookie[1] === "drive"); }
    catch (error) {
      console.error("[Google sign-in] Callback failed.", error instanceof Error ? error.message : "Unknown error");
      return redirectGoogleLogin(request);
    }
  }

  // Email/password users retain the existing one-time Drive-linking path.
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const code = url.searchParams.get("code") || "";
  if (!state || !/^[a-f0-9]{64}$/i.test(state) || !code) return redirect(request, "error");
  const stored = await env.DB.prepare("SELECT state_hash, return_to FROM google_drive_oauth_states WHERE state_hash = ? AND user_id = ? AND expires_at > unixepoch() LIMIT 1").bind(await sha256(state), user.id).first<{ state_hash: string; return_to: string }>();
  if (!stored) return redirect(request, "expired");
  const returnTo = stored.return_to === "rooms" ? "rooms" : "lecture-hall";
  await env.DB.prepare("DELETE FROM google_drive_oauth_states WHERE state_hash = ?").bind(stored.state_hash).run();
  const redirectUri = new URL("/api/google-drive/callback", request.url).toString();
  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET || "", redirect_uri: redirectUri, grant_type: "authorization_code" })
  });
  const tokenData = await tokenResponse.json().catch(() => ({})) as GoogleTokenPayload;
  if (!tokenResponse.ok || !tokenData.access_token) {
    console.error("[Google Drive] OAuth token exchange failed.", tokenData.error || tokenResponse.status);
    return redirect(request, "error", returnTo);
  }
  const profileResponse = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
    headers: { Authorization: "Bearer " + tokenData.access_token, Accept: "application/json" }
  });
  const profile = await profileResponse.json().catch(() => ({})) as { email?: string; verified_email?: boolean };
  if (!profileResponse.ok || !profile.email || profile.verified_email === false) return redirect(request, "error", returnTo);
  const previous = await getDriveConnection(env, user.id);
  const encrypted = tokenData.refresh_token ? await encryptDriveRefreshToken(env, tokenData.refresh_token) : previous?.refresh_token_encrypted || "";
  if (!encrypted) return redirect(request, "reauthorise", returnTo);
  let folderId = previous?.folder_id || null;
  if (!folderId) folderId = await createDriveFolder(env, encrypted);
  await env.DB.prepare("INSERT INTO google_drive_connections (user_id, google_email, refresh_token_encrypted, folder_id, created_at, updated_at) VALUES (?, ?, ?, ?, unixepoch(), unixepoch()) ON CONFLICT(user_id) DO UPDATE SET google_email = excluded.google_email, refresh_token_encrypted = excluded.refresh_token_encrypted, folder_id = COALESCE(google_drive_connections.folder_id, excluded.folder_id), updated_at = unixepoch()").bind(user.id, profile.email.toLowerCase(), encrypted, folderId).run();
  return redirect(request, "connected", returnTo);
};