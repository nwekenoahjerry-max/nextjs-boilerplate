import { json, requireUser, isResponse, sha256, type AppContext } from "../../_lib/auth";

export const onRequestPost = async (context: AppContext) => {
  const user = await requireUser(context);
  if (isResponse(user)) return user;

  const authorization = context.request.headers.get("Authorization") || "";
  const match = authorization.match(/^Bearer\\s+(.+)$/i);
  if (!match?.[1]) return json({ error: "A mobile session token is required." }, 400);

  const tokenHash = await sha256(match[1]);
  await context.env.DB.prepare(
    "DELETE FROM sessions WHERE token_hash = ? AND user_id = ?",
  ).bind(tokenHash, user.id).run();

  return json({ ok: true });
};
