import { requireUser, isResponse, sha256, type AppContext } from "../../_lib/auth";

const randomState = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");

export const onRequestGet = async (context: AppContext) => {
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  if (!context.env.GOOGLE_CLIENT_ID || !context.env.GOOGLE_CLIENT_SECRET || !context.env.GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY) {
    return new Response("Google Drive connection is not configured yet. Complete the Google OAuth and encryption settings first.", { status: 503 });
  }
  const returnTo = new URL(context.request.url).searchParams.get("returnTo") === "rooms" ? "rooms" : "lecture-hall";
  const state = randomState();
  await context.env.DB.prepare("DELETE FROM google_drive_oauth_states WHERE expires_at < unixepoch()").run();
  await context.env.DB.prepare(
    "INSERT INTO google_drive_oauth_states (state_hash, user_id, return_to, expires_at, created_at) VALUES (?, ?, ?, unixepoch() + 600, unixepoch())"
  ).bind(await sha256(state), user.id, returnTo).run();

  const requestUrl = new URL(context.request.url);
  const oauthOrigin = requestUrl.hostname.toLowerCase() === "www.clerkme.com.ng" ? "https://clerkme.com.ng" : requestUrl.origin;
  const redirectUri = new URL("/api/google-drive/callback", oauthOrigin).toString();
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", context.env.GOOGLE_CLIENT_ID);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email https://www.googleapis.com/auth/drive.file");
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("login_hint", user.email);
  url.searchParams.set("include_granted_scopes", "true");
  url.searchParams.set("state", state);
  return Response.redirect(url.toString(), 302);
};
