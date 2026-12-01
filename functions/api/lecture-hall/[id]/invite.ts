import { json, requireUser, isResponse, validSameOrigin, sha256, type AppContext } from "../../../_lib/auth";

const makeToken = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");

export const onRequestPost = async (context: AppContext) => {
  if (!validSameOrigin(context.request)) return json({ error: "Invalid request origin." }, 403);
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const id = context.params.id || "";
  const session = await context.env.DB.prepare(
    "SELECT id, title, visibility, ends_at FROM lecture_sessions WHERE id = ? AND owner_id = ? LIMIT 1"
  ).bind(id, user.id).first<{ id: string; title: string; visibility: string; ends_at: number }>();
  if (!session) return json({ error: "Only the lecturer can renew this invitation." }, 403);
  if (session.visibility !== "invite") return json({ error: "This lecture is public and does not need a private invitation." }, 409);
  if (session.ends_at < Math.floor(Date.now() / 1000)) return json({ error: "This lecture has already ended." }, 410);
  const token = makeToken();
  await context.env.DB.prepare(
    "UPDATE lecture_sessions SET invite_token_hash = ?, updated_at = unixepoch() WHERE id = ? AND owner_id = ?"
  ).bind(await sha256(token), id, user.id).run();
  const origin = new URL(context.request.url).origin;
  const inviteUrl = origin + "/?open=lecture-hall&lecture=" + encodeURIComponent(id) + "&invite=" + encodeURIComponent(token);
  return json({ inviteUrl, title: session.title });
};