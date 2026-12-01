import { json, requireUser, isResponse, validSameOrigin, sha256, type AppContext } from "../../../_lib/auth";
import { createRealtimeKitWebinarParticipantToken } from "../../../_lib/realtimekit";

const clean = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";

export const onRequestPost = async (context: AppContext) => {
  if (!validSameOrigin(context.request)) return json({ error: "Invalid request origin." }, 403);
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const id = context.params.id || "";
  if (!/^[a-f0-9-]{36}$/i.test(id)) return json({ error: "This lecture could not be found." }, 404);

  let inviteToken = "";
  try {
    const body = await context.request.json() as Record<string, unknown>;
    inviteToken = clean(body.inviteToken, 128);
  } catch {}

  const session = await context.env.DB.prepare(
    "SELECT id, owner_id, realtimekit_meeting_id, title, status, starts_at, ends_at, max_participants, visibility FROM lecture_sessions WHERE id = ? LIMIT 1"
  ).bind(id).first<{
    id: string; owner_id: string; realtimekit_meeting_id: string; title: string; status: string;
    starts_at: number; ends_at: number; max_participants: number; visibility: string;
  }>();
  if (!session) return json({ error: "This lecture could not be found." }, 404);
  if (session.status === "ended" || session.status === "cancelled") return json({ error: "This lecture has ended or was cancelled." }, 410);
  const now = Math.floor(Date.now() / 1000);
  if (now < session.starts_at - 10 * 60) return json({ error: "This lecture opens ten minutes before its scheduled start." }, 409);
  if (now > session.ends_at + 30 * 60) return json({ error: "The scheduled lecture time has passed." }, 410);

  const isPresenter = session.owner_id === user.id;
  let existing = await context.env.DB.prepare(
    "SELECT participant_role FROM lecture_attendance WHERE lecture_id = ? AND user_id = ? LIMIT 1"
  ).bind(id, user.id).first<{ participant_role: "presenter" | "viewer" }>();

  if (!isPresenter && !existing && session.visibility !== "public") {
    const invite = inviteToken && /^[a-f0-9]{64}$/i.test(inviteToken)
      ? await sha256(inviteToken.toLowerCase())
      : "";
    const stored = await context.env.DB.prepare(
      "SELECT invite_token_hash FROM lecture_sessions WHERE id = ? LIMIT 1"
    ).bind(id).first<{ invite_token_hash: string }>();
    if (!invite || invite !== stored?.invite_token_hash) {
      return json({ error: "A valid lecture invitation is required to join this private session." }, 403);
    }
  }

  const role = isPresenter ? "presenter" : "viewer";
  let token: string;
  try {
    token = await createRealtimeKitWebinarParticipantToken(context.env, session.realtimekit_meeting_id, {
      userId: user.id,
      name: user.name || "ClerkME student",
      isPresenter,
      expiresAt: Math.min(session.ends_at + 1800, now + 4 * 60 * 60)
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Participant token could not be created.";
    console.error("[Lecture Hall] Participant token failed.", { lectureId: id, detail: detail.slice(0, 180) });
    return json({ error: /CLOUDFLARE_API_TOKEN|secure RealtimeKit credential/i.test(detail)
      ? "The Lecture Hall's secure RealtimeKit connection is not configured."
      : "ClerkME could not prepare your lecture access. Please try again." }, 502);
  }

  if (!existing) {
    const inserted = await context.env.DB.prepare(`
      INSERT OR IGNORE INTO lecture_attendance
        (lecture_id, user_id, participant_role, first_joined_at, last_joined_at, active_since, join_count)
      SELECT ?, ?, ?, ?, ?, ?, 1
      WHERE (SELECT COUNT(*) FROM lecture_attendance WHERE lecture_id = ?) < (
        SELECT max_participants FROM lecture_sessions WHERE id = ?
      )
    `).bind(id, user.id, role, now, now, now, id, id).run() as { meta?: { changes?: number } };
    if (!inserted?.meta?.changes) {
      return json({ error: "This lecture has reached its 100-person capacity." }, 409);
    }
  } else {
    await context.env.DB.prepare(
      "UPDATE lecture_attendance SET last_joined_at = ?, active_since = ?, join_count = join_count + 1 WHERE lecture_id = ? AND user_id = ?"
    ).bind(now, now, id, user.id).run();
  }

  await context.env.DB.prepare(
    "UPDATE lecture_sessions SET status = CASE WHEN status = 'scheduled' THEN 'live' ELSE status END, updated_at = unixepoch() WHERE id = ?"
  ).bind(id).run();

  return json({
    authToken: token,
    meetingId: session.realtimekit_meeting_id,
    title: session.title,
    role,
    expiresAt: Math.min(session.ends_at + 1800, now + 4 * 60 * 60)
  });
};