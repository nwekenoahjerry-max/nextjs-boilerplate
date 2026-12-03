import { json, requireUser, isResponse, validSameOrigin, type AppContext } from "../../../_lib/auth";

export const onRequestGet = async (context: AppContext) => {
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const id = context.params.id || "";
  const member = await context.env.DB.prepare(
    "SELECT s.owner_id, a.user_id FROM lecture_sessions s LEFT JOIN lecture_attendance a ON a.lecture_id = s.id AND a.user_id = ? WHERE s.id = ? AND (s.owner_id = ? OR a.user_id = ?) LIMIT 1"
  ).bind(user.id, id, user.id, user.id).first<{ owner_id: string; user_id: string | null }>();
  if (!member) return json({ error: "Join this lecture to view its questions." }, 403);
  const result = await context.env.DB.prepare(
    "SELECT q.id, q.user_id, q.display_name, q.question, q.status, q.created_at, q.updated_at FROM lecture_live_questions q WHERE q.lecture_id = ? ORDER BY CASE q.status WHEN 'open' THEN 0 ELSE 1 END, q.created_at ASC LIMIT 100"
  ).bind(id).all<Record<string, unknown>>();
  return json({ questions: result.results, isLecturer: member.owner_id === user.id });
};

export const onRequestPost = async (context: AppContext) => {
  if (!validSameOrigin(context.request)) return json({ error: "Invalid request origin." }, 403);
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const id = context.params.id || "";
  const member = await context.env.DB.prepare(
    "SELECT lecture_id FROM lecture_attendance WHERE lecture_id = ? AND user_id = ? LIMIT 1"
  ).bind(id, user.id).first<{ lecture_id: string }>();
  if (!member) return json({ error: "Join the lecture before asking a question." }, 403);
  let body: Record<string, unknown>;
  try { body = await context.request.json() as Record<string, unknown>; }
  catch { return json({ error: "Enter a question first." }, 400); }
  const question = typeof body.question === "string" ? body.question.trim().slice(0, 500) : "";
  if (question.length < 4) return json({ error: "Write a little more so the lecturer can understand your question." }, 400);
  const count = await context.env.DB.prepare(
    "SELECT COUNT(*) AS total FROM lecture_live_questions WHERE lecture_id = ? AND user_id = ? AND created_at > unixepoch() - 600"
  ).bind(id, user.id).first<{ total: number }>();
  if (Number(count?.total || 0) >= 5) return json({ error: "Please wait a few minutes before sending another question." }, 429);
  const questionId = crypto.randomUUID();
  await context.env.DB.prepare(
    "INSERT INTO lecture_live_questions (id, lecture_id, user_id, display_name, question) VALUES (?, ?, ?, ?, ?)"
  ).bind(questionId, id, user.id, user.name || "ClerkME student", question).run();
  return json({ ok: true, id: questionId }, 201);
};

export const onRequestPatch = async (context: AppContext) => {
  if (!validSameOrigin(context.request)) return json({ error: "Invalid request origin." }, 403);
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const id = context.params.id || "";
  const session = await context.env.DB.prepare(
    "SELECT id FROM lecture_sessions WHERE id = ? AND owner_id = ? LIMIT 1"
  ).bind(id, user.id).first<{ id: string }>();
  if (!session) return json({ error: "Only the lecturer can moderate questions." }, 403);
  let body: Record<string, unknown>;
  try { body = await context.request.json() as Record<string, unknown>; }
  catch { return json({ error: "Invalid question action." }, 400); }
  const questionId = typeof body.id === "string" ? body.id : "";
  const status = body.status === "answered" ? "answered" : body.status === "dismissed" ? "dismissed" : "";
  if (!questionId || !status) return json({ error: "Choose a valid question action." }, 400);
  await context.env.DB.prepare(
    "UPDATE lecture_live_questions SET status = ?, updated_at = unixepoch() WHERE id = ? AND lecture_id = ?"
  ).bind(status, questionId, id).run();
  return json({ ok: true });
};