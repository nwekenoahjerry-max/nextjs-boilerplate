import { json, requireUser, isResponse, validSameOrigin, type AppContext } from "../../_lib/auth";

export const onRequestGet = async (context: AppContext) => {
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  if (user.role !== "admin") return json({ error: "Administrator access is required." }, 403);
  const result = await context.env.DB.prepare(
    "SELECT i.user_id, p.full_name, p.email, i.is_active, i.created_at, g.full_name AS granted_by_name FROM lecture_instructors i JOIN student_profiles p ON p.id = i.user_id JOIN student_profiles g ON g.id = i.granted_by ORDER BY i.created_at DESC LIMIT 200"
  ).all<Record<string, unknown>>();
  return json({ instructors: result.results });
};

export const onRequestPost = async (context: AppContext) => {
  if (!validSameOrigin(context.request)) return json({ error: "Invalid request origin." }, 403);
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  if (user.role !== "admin") return json({ error: "Only a ClerkME administrator can grant lecturer access." }, 403);
  let body: Record<string, unknown>;
  try { body = await context.request.json() as Record<string, unknown>; }
  catch { return json({ error: "Enter a valid student email address." }, 400); }
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase().slice(0, 254) : "";
  const active = body.active !== false;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "Enter a valid student email address." }, 400);
  const student = await context.env.DB.prepare(
    "SELECT id, full_name, email FROM student_profiles WHERE lower(email) = ? LIMIT 1"
  ).bind(email).first<{ id: string; full_name: string; email: string }>();
  if (!student) return json({ error: "No ClerkME account was found for that email. Ask the student to register and verify their account first." }, 404);
  await context.env.DB.prepare(
    "INSERT INTO lecture_instructors (user_id, granted_by, is_active) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET granted_by = excluded.granted_by, is_active = excluded.is_active, updated_at = unixepoch()"
  ).bind(student.id, user.id, active ? 1 : 0).run();
  return json({ ok: true, instructor: { user_id: student.id, full_name: student.full_name, email: student.email, is_active: active } });
};