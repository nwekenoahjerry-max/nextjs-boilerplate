import { json, requireUser, isResponse, validSameOrigin, type AppContext } from "../../../../../_lib/auth";

type AnswerKey = { questionId: string; optionId: string };

export const onRequestPost = async (context: AppContext) => {
  if (!validSameOrigin(context.request)) return json({ error: "Invalid request origin." }, 403);
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const lectureId = context.params.id || "";
  const quizId = context.params.quizId || "";
  const member = await context.env.DB.prepare(
    "SELECT user_id FROM lecture_attendance WHERE lecture_id = ? AND user_id = ? LIMIT 1"
  ).bind(lectureId, user.id).first<{ user_id: string }>();
  if (!member) return json({ error: "Join the lecture before submitting its quiz." }, 403);

  const quiz = await context.env.DB.prepare(
    "SELECT id, questions_json, answer_key_json, status, ends_at FROM lecture_quizzes WHERE id = ? AND lecture_id = ? LIMIT 1"
  ).bind(quizId, lectureId).first<{ id: string; questions_json: string; answer_key_json: string; status: string; ends_at: number }>();
  if (!quiz || quiz.status !== "active") return json({ error: "This quiz is no longer accepting answers." }, 410);
  if (Math.floor(Date.now() / 1000) > quiz.ends_at) return json({ error: "The quiz time has ended. Your answers were not submitted." }, 410);

  const existing = await context.env.DB.prepare(
    "SELECT score, total_questions, submitted_at FROM lecture_quiz_attempts WHERE quiz_id = ? AND user_id = ? LIMIT 1"
  ).bind(quizId, user.id).first<{ score: number; total_questions: number; submitted_at: number }>();
  if (existing) return json({ ok: true, alreadySubmitted: true, result: { score: existing.score, total: existing.total_questions, submittedAt: existing.submitted_at } });

  let body: Record<string, unknown>;
  try { body = await context.request.json() as Record<string, unknown>; }
  catch { return json({ error: "Invalid quiz answers." }, 400); }
  const answers = body.answers && typeof body.answers === "object" && !Array.isArray(body.answers)
    ? body.answers as Record<string, unknown> : {};
  let answerKey: AnswerKey[] = [];
  let questions: Array<{ id: string }> = [];
  try {
    answerKey = JSON.parse(quiz.answer_key_json) as AnswerKey[];
    questions = JSON.parse(quiz.questions_json) as Array<{ id: string }>;
  } catch { return json({ error: "The quiz could not be scored. Contact the lecturer." }, 500); }
  const score = answerKey.reduce((total, item) => total + (answers[item.questionId] === item.optionId ? 1 : 0), 0);
  const submittedAt = Math.floor(Date.now() / 1000);
  const attemptId = crypto.randomUUID();
  const inserted = await context.env.DB.prepare(
    "INSERT OR IGNORE INTO lecture_quiz_attempts (id, quiz_id, lecture_id, user_id, answers_json, score, total_questions, submitted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(attemptId, quizId, lectureId, user.id, JSON.stringify(answers), score, questions.length, submittedAt).run() as { meta?: { changes?: number } };
  const final = await context.env.DB.prepare(
    "SELECT score, total_questions, submitted_at FROM lecture_quiz_attempts WHERE quiz_id = ? AND user_id = ? LIMIT 1"
  ).bind(quizId, user.id).first<{ score: number; total_questions: number; submitted_at: number }>();
  if (!final || !inserted?.meta?.changes && !final) return json({ error: "Your quiz could not be submitted. Please retry." }, 500);
  return json({ ok: true, result: { score: final.score, total: final.total_questions, submittedAt: final.submitted_at } });
};