import { json, requireUser, isResponse, validSameOrigin, type AppContext } from "../../../_lib/auth";

export const onRequestGet = async (context: AppContext) => {
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const id = context.params.id || "";
  if (!/^[a-f0-9-]{36}$/i.test(id)) return json({ error: "This lecture could not be found." }, 404);
  const allowed = await context.env.DB.prepare(
    "SELECT s.board_state, s.board_version, s.owner_id FROM lecture_sessions s LEFT JOIN lecture_attendance a ON a.lecture_id = s.id AND a.user_id = ? WHERE s.id = ? AND (s.owner_id = ? OR a.user_id = ?) LIMIT 1"
  ).bind(user.id, id, user.id, user.id).first<{ board_state: string; board_version: number; owner_id: string }>();
  if (!allowed) return json({ error: "Join this lecture before viewing its blackboard." }, 403);
  let board: unknown = null;
  try { board = JSON.parse(allowed.board_state); } catch { board = { pages: [], activePageId: "" }; }
  return json({ board, version: allowed.board_version, canEdit: allowed.owner_id === user.id });
};

export const onRequestPatch = async (context: AppContext) => {
  if (!validSameOrigin(context.request)) return json({ error: "Invalid request origin." }, 403);
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const id = context.params.id || "";
  if (!/^[a-f0-9-]{36}$/i.test(id)) return json({ error: "This lecture could not be found." }, 404);
  const session = await context.env.DB.prepare(
    "SELECT id FROM lecture_sessions WHERE id = ? AND owner_id = ? AND status IN ('scheduled','live') LIMIT 1"
  ).bind(id, user.id).first<{ id: string }>();
  if (!session) return json({ error: "Only the lecturer can edit this blackboard." }, 403);

  const declaredLength = Number(context.request.headers.get("Content-Length") || 0);
  if (declaredLength > 1_000_000) return json({ error: "The blackboard update is too large." }, 413);
  let body: Record<string, unknown>;
  try { body = await context.request.json() as Record<string, unknown>; }
  catch { return json({ error: "Invalid blackboard data." }, 400); }
  if (!body.board || typeof body.board !== "object" || Array.isArray(body.board)) return json({ error: "Invalid blackboard data." }, 400);
  const boardText = JSON.stringify(body.board);
  if (boardText.length > 800_000) return json({ error: "The blackboard has reached its current size limit. Clear older marks before continuing." }, 413);
  await context.env.DB.prepare(
    "UPDATE lecture_sessions SET board_state = ?, board_version = board_version + 1, updated_at = unixepoch() WHERE id = ? AND owner_id = ?"
  ).bind(boardText, id, user.id).run();
  const updated = await context.env.DB.prepare(
    "SELECT board_version FROM lecture_sessions WHERE id = ? LIMIT 1"
  ).bind(id).first<{ board_version: number }>();
  return json({ ok: true, version: updated?.board_version || 1 });
};