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
  let board: Record<string, unknown> = {};
  try { const parsed = JSON.parse(allowed.board_state); if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) board = parsed as Record<string, unknown>; } catch { board = { pages: [], activePageId: "" }; }
  const writers = Array.isArray(board.writers) ? board.writers.filter((id): id is string => typeof id === "string") : [];
  const isOwner = allowed.owner_id === user.id;
  return json({ board, version: allowed.board_version, canEdit: isOwner || writers.includes(user.id), boardWriters: isOwner ? writers : [] });
};

export const onRequestPatch = async (context: AppContext) => {
  if (!validSameOrigin(context.request)) return json({ error: "Invalid request origin." }, 403);
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const id = context.params.id || "";
  if (!/^[a-f0-9-]{36}$/i.test(id)) return json({ error: "This lecture could not be found." }, 404);
  const session = await context.env.DB.prepare(
    "SELECT id, owner_id, board_state FROM lecture_sessions WHERE id = ? AND status IN ('scheduled','live') LIMIT 1"
  ).bind(id).first<{ id: string; owner_id: string; board_state: string }>();
  if (!session) return json({ error: "This lecture is no longer active." }, 404);
  let currentBoard: Record<string, unknown> = {};
  try { const parsed = JSON.parse(session.board_state); if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) currentBoard = parsed as Record<string, unknown>; } catch {}
  const writers = Array.isArray(currentBoard.writers) ? currentBoard.writers.filter((value): value is string => typeof value === "string") : [];
  const isOwner = session.owner_id === user.id;
  if (!isOwner && !writers.includes(user.id)) return json({ error: "The lecturer has not enabled writing access for your account." }, 403);

  const declaredLength = Number(context.request.headers.get("Content-Length") || 0);
  if (declaredLength > 1_000_000) return json({ error: "The whiteboard update is too large." }, 413);
  let body: Record<string, unknown>;
  try { body = await context.request.json() as Record<string, unknown>; }
  catch { return json({ error: "Invalid whiteboard data." }, 400); }
  if (!body.board || typeof body.board !== "object" || Array.isArray(body.board)) return json({ error: "Invalid whiteboard data." }, 400);
  const incomingBoard = body.board as Record<string, unknown>;
  const boardText = JSON.stringify({ ...incomingBoard, writers });
  if (boardText.length > 800_000) return json({ error: "The whiteboard has reached its current size limit. Clear older marks before continuing." }, 413);
  await context.env.DB.prepare(
    "UPDATE lecture_sessions SET board_state = ?, board_version = board_version + 1, updated_at = unixepoch() WHERE id = ?"
  ).bind(boardText, id).run();
  const updated = await context.env.DB.prepare(
    "SELECT board_version FROM lecture_sessions WHERE id = ? LIMIT 1"
  ).bind(id).first<{ board_version: number }>();
  return json({ ok: true, version: updated?.board_version || 1 });
};

export const onRequestPost = async (context: AppContext) => {
  if (!validSameOrigin(context.request)) return json({ error: "Invalid request origin." }, 403);
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const id = context.params.id || "";
  if (!/^[a-f0-9-]{36}$/i.test(id)) return json({ error: "This lecture could not be found." }, 404);
  const session = await context.env.DB.prepare(
    "SELECT id, board_state FROM lecture_sessions WHERE id = ? AND owner_id = ? AND status IN ('scheduled','live') LIMIT 1"
  ).bind(id, user.id).first<{ id: string; board_state: string }>();
  if (!session) return json({ error: "Only the lecturer can manage whiteboard access." }, 403);

  let body: Record<string, unknown>;
  try { body = await context.request.json() as Record<string, unknown>; }
  catch { return json({ error: "Invalid access request." }, 400); }
  const targetUserId = typeof body.userId === "string" ? body.userId.trim() : "";
  const action = body.action === "grant" ? "grant" : body.action === "revoke" ? "revoke" : "";
  if (!targetUserId || targetUserId === user.id || !action) return json({ error: "Select a valid student and access action." }, 400);
  const attendee = await context.env.DB.prepare(
    "SELECT user_id FROM lecture_attendance WHERE lecture_id = ? AND user_id = ? AND participant_role != 'presenter' LIMIT 1"
  ).bind(id, targetUserId).first<{ user_id: string }>();
  if (!attendee) return json({ error: "This student has not joined the lecture." }, 404);

  let board: Record<string, unknown> = {};
  try { const parsed = JSON.parse(session.board_state); if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) board = parsed as Record<string, unknown>; } catch {}
  const current = Array.isArray(board.writers) ? board.writers.filter((value): value is string => typeof value === "string") : [];
  const writers = action === "grant" ? Array.from(new Set([...current, targetUserId])) : current.filter(value => value !== targetUserId);
  const boardText = JSON.stringify({ ...board, writers });
  await context.env.DB.prepare(
    "UPDATE lecture_sessions SET board_state = ?, board_version = board_version + 1, updated_at = unixepoch() WHERE id = ? AND owner_id = ?"
  ).bind(boardText, id, user.id).run();
  return json({ ok: true, boardWriters: writers });
};
