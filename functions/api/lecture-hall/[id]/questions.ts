import { json, requireUser, isResponse, validSameOrigin, type AppContext } from "../../../_lib/auth";

const validQuestionId = (value: unknown) => typeof value === "string" && /^[a-f0-9-]{36}$/i.test(value);

export const onRequestGet = async (context: AppContext) => {
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const id = context.params.id || "";
  const member = await context.env.DB.prepare(
    "SELECT s.owner_id, a.user_id FROM lecture_sessions s LEFT JOIN lecture_attendance a ON a.lecture_id = s.id AND a.user_id = ? WHERE s.id = ? AND (s.owner_id = ? OR a.user_id = ?) LIMIT 1"
  ).bind(user.id, id, user.id, user.id).first<{ owner_id: string; user_id: string | null }>();
  if (!member) return json({ error: "Join this lecture to view its questions." }, 403);
  const result = await context.env.DB.prepare(
    "SELECT q.id, q.user_id, q.display_name, q.question, q.status, q.created_at, q.updated_at, q.pinned_at, " +
    "(SELECT COUNT(*) FROM lecture_live_question_votes v WHERE v.question_id = q.id) AS upvote_count, " +
    "EXISTS (SELECT 1 FROM lecture_live_question_votes v WHERE v.question_id = q.id AND v.user_id = ?) AS has_voted " +
    "FROM lecture_live_questions q WHERE q.lecture_id = ? " +
    "ORDER BY CASE WHEN q.pinned_at IS NOT NULL THEN 0 ELSE 1 END, CASE q.status WHEN 'open' THEN 0 ELSE 1 END, upvote_count DESC, q.created_at ASC LIMIT 100"
  ).bind(user.id, id).all<Record<string, unknown>>();
  return json({
    questions: result.results.map(question => ({
      ...question,
      is_pinned: Boolean(question.pinned_at),
      has_voted: Boolean(question.has_voted),
      upvote_count: Number(question.upvote_count || 0)
    })),
    isLecturer: member.owner_id === user.id
  });
};

export const onRequestPost = async (context: AppContext) => {
  if (!validSameOrigin(context.request)) return json({ error: "Invalid request origin." }, 403);
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const id = context.params.id || "";
  const member = await context.env.DB.prepare(
    "SELECT lecture_id FROM lecture_attendance WHERE lecture_id = ? AND user_id = ? LIMIT 1"
  ).bind(id, user.id).first<{ lecture_id: string }>();
  if (!member) return json({ error: "Join the lecture before interacting with its questions." }, 403);
  let body: Record<string, unknown>;
  try { body = await context.request.json() as Record<string, unknown>; }
  catch { return json({ error: "Enter a question first." }, 400); }

  if (body.action === "vote") {
    const questionId = body.id;
    if (!validQuestionId(questionId)) return json({ error: "Choose a valid question to vote for." }, 400);
    const question = await context.env.DB.prepare(
      "SELECT id FROM lecture_live_questions WHERE id = ? AND lecture_id = ? AND status = 'open' LIMIT 1"
    ).bind(questionId, id).first<{ id: string }>();
    if (!question) return json({ error: "This question is no longer open for votes." }, 409);
    const existing = await context.env.DB.prepare(
      "SELECT question_id FROM lecture_live_question_votes WHERE question_id = ? AND user_id = ? LIMIT 1"
    ).bind(questionId, user.id).first<{ question_id: string }>();
    if (existing) {
      await context.env.DB.prepare(
        "DELETE FROM lecture_live_question_votes WHERE question_id = ? AND user_id = ?"
      ).bind(questionId, user.id).run();
    } else {
      await context.env.DB.prepare(
        "INSERT OR IGNORE INTO lecture_live_question_votes (question_id, user_id) VALUES (?, ?)"
      ).bind(questionId, user.id).run();
    }
    const count = await context.env.DB.prepare(
      "SELECT COUNT(*) AS total FROM lecture_live_question_votes WHERE question_id = ?"
    ).bind(questionId).first<{ total: number }>();
    return json({ ok: true, hasVoted: !existing, upvoteCount: Number(count?.total || 0) });
  }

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
  const questionId = body.id;
  if (!validQuestionId(questionId)) return json({ error: "Choose a valid question." }, 400);
  const question = await context.env.DB.prepare(
    "SELECT id FROM lecture_live_questions WHERE id = ? AND lecture_id = ? LIMIT 1"
  ).bind(questionId, id).first<{ id: string }>();
  if (!question) return json({ error: "This question could not be found in the lecture." }, 404);

  if (typeof body.pinned === "boolean") {
    if (body.pinned) {
      await context.env.DB.prepare(
        "UPDATE lecture_live_questions SET pinned_at = NULL, updated_at = unixepoch() WHERE lecture_id = ? AND id != ?"
      ).bind(id, questionId).run();
      await context.env.DB.prepare(
        "UPDATE lecture_live_questions SET pinned_at = COALESCE(pinned_at, unixepoch()), updated_at = unixepoch() WHERE id = ? AND lecture_id = ?"
      ).bind(questionId, id).run();
    } else {
      await context.env.DB.prepare(
        "UPDATE lecture_live_questions SET pinned_at = NULL, updated_at = unixepoch() WHERE id = ? AND lecture_id = ?"
      ).bind(questionId, id).run();
    }
    return json({ ok: true, pinned: body.pinned });
  }

  const status = body.status === "answered" ? "answered" : body.status === "dismissed" ? "dismissed" : "";
  if (!status) return json({ error: "Choose a valid question action." }, 400);
  await context.env.DB.prepare(
    "UPDATE lecture_live_questions SET status = ?, updated_at = unixepoch() WHERE id = ? AND lecture_id = ?"
  ).bind(status, questionId, id).run();
  return json({ ok: true });
};
