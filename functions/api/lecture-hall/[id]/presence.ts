import { json, requireUser, isResponse, validSameOrigin, type AppContext } from "../../../_lib/auth";

export const onRequestPost = async (context: AppContext) => {
  if (!validSameOrigin(context.request)) return json({ error: "Invalid request origin." }, 403);
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const id = context.params.id || "";
  if (!/^[a-f0-9-]{36}$/i.test(id)) return json({ error: "This lecture could not be found." }, 404);
  const now = Math.floor(Date.now() / 1000);
  const result = await context.env.DB.prepare(`
    UPDATE lecture_attendance
    SET first_joined_at = COALESCE(first_joined_at, ?),
        last_joined_at = ?,
        join_count = CASE WHEN active_since IS NULL THEN join_count + 1 ELSE join_count END,
        active_since = COALESCE(active_since, ?)
    WHERE lecture_id = ? AND user_id = ?
      AND EXISTS (SELECT 1 FROM lecture_sessions s WHERE s.id = ? AND s.status IN ('scheduled','live'))
  `).bind(now, now, now, id, user.id, id).run() as { meta?: { changes?: number } };
  if (!result?.meta?.changes) return json({ error: "Your attendance could not be started. Rejoin the lecture." }, 409);
  // Only a presenter who has actually joined the RealtimeKit room may switch
  // the session to live; requesting a token is not proof that media connected.
  await context.env.DB.prepare(
    "UPDATE lecture_sessions SET status = 'live', updated_at = unixepoch() WHERE id = ? AND owner_id = ? AND status = 'scheduled'"
  ).bind(id, user.id).run();
  return json({ ok: true });
};