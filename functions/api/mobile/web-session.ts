import {
  cookieHeader,
  json,
  requireUser,
  isResponse,
  sha256,
  type AppContext,
} from "../../_lib/auth";

export const onRequestGet = async (context: AppContext) => {
  const authorization = context.request.headers.get("Authorization") || "";
  const match = authorization.match(/^Bearer\\s+(.+)$/i);
  if (!match?.[1]) {
    return json({ error: "A mobile session is required to open the learning workspace." }, 401);
  }

  const token = match[1].trim();
  const user = await requireUser(context);
  if (isResponse(user)) return user;

  const session = await context.env.DB.prepare(
    "SELECT expires_at FROM sessions WHERE token_hash = ? AND user_id = ? LIMIT 1",
  ).bind(await sha256(token), user.id).first<{ expires_at: number }>();
  if (!session) return json({ error: "Your mobile session has expired. Please sign in again." }, 401);

  const maxAge = Math.max(1, session.expires_at - Math.floor(Date.now() / 1000));
  return new Response(null, {
    status: 302,
    headers: {
      "Location": new URL("/", context.request.url).toString(),
      "Set-Cookie": cookieHeader(token, maxAge),
      "Cache-Control": "no-store",
    },
  });
};
