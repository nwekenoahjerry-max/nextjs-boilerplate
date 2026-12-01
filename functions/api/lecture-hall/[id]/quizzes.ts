import { json, requireUser, isResponse, validSameOrigin, type AppContext } from "../../../_lib/auth";

type Option = { id: string; text: string };
type Question = { id: string; prompt: string; options: Option[] };

export const onRequestGet = async (context: AppContext) => {
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const lectureId = context.params.id || "";
  const member = await context.env.DB.prepare(
    "SELECT s.owner_id, a.user_id FROM lecture_sessions s LEFT JOIN lecture_attendance a ON a.lecture_id = s.id AND a.user_id = ? WHERE s.id = ? AND (s.owner_id = ? OR a.user_id = ?) LIMIT 1"
  ).bind(user.id, lectureId, user.id, user.id).first<{ owner_id: string; user_id: string | null }>();
  if (!member) return json({ error: "Join this lecture to view its quizzes." }, 403);

  const quiz = await context.env.DB.prepare(
    "SELECT id, title, duration_minutes, status, questions_json, starts_at, ends_at FROM lecture_quizzes WHERE lecture_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1"
  ).bind(lectureId).first<{ id: string; title: string; duration_minutes: number; status: string; questions_json: string; starts_at: number; ends_at: number }>();
  if (!quiz) return json({ quiz: null });
  const attempt = await context.env.DB.prepare(
    "SELECT score, total_questions, submitted_at FROM lecture_quiz_attempts WHERE quiz_id = ? AND user_id = ? LIMIT 1"
  ).bind(quiz.id, user.id).first<{ score: number; total_questions: number; submitted_at: number }>();
  let questions: Question[] = [];
  try { questions = JSON.parse(quiz.questions_json) as Question[]; } catch {}
  return json({
    quiz: {
      id: quiz.id, title: quiz.title, durationMinutes: quiz.duration_minutes,
      status: quiz.status, questions, startsAt: quiz.starts_at, endsAt: quiz.ends_at,
      submitted: Boolean(attempt),
      result: attempt ? { score: attempt.score, total: attempt.total_questions, submittedAt: attempt.submitted_at } : null,
      isLecturer: member.owner_id === user.id,
      expired: Math.floor(Date.now() / 1000) > quiz.ends_at
    }
  });
};

export const onRequestPost = async (context: AppContext) => {
  if (!validSameOrigin(context.request)) return json({ error: "Invalid request origin." }, 403);
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const lectureId = context.params.id || "";
  const session = await context.env.DB.prepare(
    "SELECT id, owner_id, status FROM lecture_sessions WHERE id = ? LIMIT 1"
  ).bind(lectureId).first<{ id: string; owner_id: string; status: string }>();
  if (!session) return json({ error: "This lecture could not be found." }, 404);
  if (session.owner_id !== user.id) return json({ error: "Only the lecturer can create a live quiz." }, 403);
  if (session.status === "ended" || session.status === "cancelled") return json({ error: "This lecture is closed." }, 409);

  let body: Record<string, unknown>;
  try { body = await context.request.json() as Record<string, unknown>; }
  catch { return json({ error: "Enter valid quiz details." }, 400); }
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 100) : "";
  const prompt = typeof body.prompt === "string" ? body.prompt.trim().slice(0, 800) : "";
  const rawOptions = Array.isArray(body.options) ? body.options : [];
  const options = rawOptions.slice(0, 6).map((item, index) => ({
    id: "option-" + (index + 1),
    text: typeof item === "string" ? item.trim().slice(0, 240) : ""
  })).filter(option => option.text);
  const correctIndex = Number(body.correctIndex);
  const durationMinutes = Number.isInteger(body.durationMinutes) ? Math.max(1, Math.min(30, Number(body.durationMinutes))) : 5;
  if (title.length < 3 || prompt.length < 5 || options.length < 2 || correctIndex < 0 || correctIndex >= options.length) {
    return json({ error: "Add a title, a question, at least two options and a valid correct answer." }, 400);
  }

  const id = crypto.randomUUID();
  const now = Math.floor(Date.now() / 1000);
  const questions: Question[] = [{ id: crypto.randomUUID(), prompt, options }];
  const answerKey = [{ questionId: questions[0].id, optionId: options[correctIndex].id }];
  await context.env.DB.prepare(
    "UPDATE lecture_quizzes SET status = 'closed', updated_at = unixepoch() WHERE lecture_id = ? AND status = 'active'"
  ).bind(lectureId).run();
  await context.env.DB.prepare(
    "INSERT INTO lecture_quizzes (id, lecture_id, created_by, title, duration_minutes, status, questions_json, answer_key_json, starts_at, ends_at) VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)"
  ).bind(id, lectureId, user.id, title, durationMinutes, JSON.stringify(questions), JSON.stringify(answerKey), now, now + durationMinutes * 60).run();
  return json({ ok: true, quiz: { id, title, durationMinutes, questions, startsAt: now, endsAt: now + durationMinutes * 60 } }, 201);
};