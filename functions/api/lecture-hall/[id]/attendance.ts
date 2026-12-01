import { json, requireUser, isResponse, type AppContext } from "../../../_lib/auth";

export const onRequestGet = async (context: AppContext) => {
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const id = context.params.id || "";
  const session = await context.env.DB.prepare(
    "SELECT id FROM lecture_sessions WHERE id = ? AND owner_id = ? LIMIT 1"
  ).bind(id, user.id).first<{ id: string }>();
  if (!session) return json({ error: "Only the lecturer can view the attendance register." }, 403);
  const result = await context.env.DB.prepare(`
    SELECT a.user_id, p.full_name, a.participant_role, a.first_joined_at, a.last_joined_at,
      a.attended_seconds + CASE WHEN a.active_since IS NULL THEN 0 ELSE MAX(0, unixepoch() - a.active_since) END AS attended_seconds,
      a.join_count, a.active_since
    FROM lecture_attendance a
    JOIN student_profiles p ON p.id = a.user_id
    WHERE a.lecture_id = ?
    ORDER BY CASE a.participant_role WHEN 'presenter' THEN 0 ELSE 1 END, a.first_joined_at ASC
    LIMIT 100
  `).bind(id).all<Record<string, unknown>>();
  return json({ attendees: result.results });
};