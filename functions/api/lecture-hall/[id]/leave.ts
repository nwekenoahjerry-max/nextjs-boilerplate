import { json, requireUser, isResponse, validSameOrigin, type AppContext } from "../../../_lib/auth";

export const onRequestPost = async (context: AppContext) => {
  if (!validSameOrigin(context.request)) return json({ error: "Invalid request origin." }, 403);
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const id = context.params.id || "";
  if (!/^[a-f0-9-]{36}$/i.test(id)) return json({ error: "This lecture could not be found." }, 404);
  const result = await context.env.DB.prepare(
    "UPDATE lecture_attendance SET attended_seconds = attended_seconds + CASE WHEN active_since IS NULL THEN 0 ELSE MAX(0, unixepoch() - active_since) END, last_left_at = unixepoch(), active_since = NULL WHERE lecture_id = ? AND user_id = ?"
  ).bind(id, user.id).run() as { meta?: { changes?: number } };
  if (!result?.meta?.changes) return json({ error: "You are not registered as a participant in this lecture." }, 404);
  return json({ ok: true });
};