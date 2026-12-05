import { json, requireUser, isResponse, validSameOrigin, sha256, type AppContext } from "../_lib/auth";
import { createRealtimeKitMeeting, checkRealtimeKitConnection } from "../_lib/realtimekit";

const clean = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";
const makeToken = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");

export const onRequestGet = async (context: AppContext) => {
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const now = Math.floor(Date.now() / 1000);
  await context.env.DB.prepare(
    "UPDATE lecture_sessions SET status = 'ended', ended_at = COALESCE(ended_at, ends_at), updated_at = unixepoch() WHERE status IN ('scheduled','live') AND ends_at < ?"
  ).bind(now - 1800).run();

  const result = await context.env.DB.prepare(`
    SELECT s.id, s.owner_id, s.title, s.description, s.topic, s.visibility, s.status,
      s.starts_at, s.ends_at, s.timezone, s.max_participants, s.created_at,
      s.recording_status, s.recording_file_name, CASE WHEN s.recording_file_id IS NOT NULL THEN NULL ELSE s.recording_expires_at END AS recording_expires_at,
      CASE
        WHEN EXISTS (
          SELECT 1 FROM lecture_recording_segments seg
          WHERE seg.lecture_id = s.id AND (
            (seg.status = 'ready' AND seg.recording_expires_at > unixepoch())
            OR EXISTS (
              SELECT 1 FROM recording_drive_copies cp
              WHERE cp.recording_type = 'lecture' AND cp.recording_id = seg.recording_id
                AND cp.user_id = s.owner_id AND cp.status = 'completed'
            )
          )
        ) AND (s.owner_id = ? OR EXISTS (
          SELECT 1 FROM lecture_attendance a2
          WHERE a2.lecture_id = s.id AND a2.user_id = ? AND a2.first_joined_at IS NOT NULL
        ))
          THEN '/api/lecture-hall/' || s.id || '/recording-file?segment=' || (
            SELECT seg.recording_id FROM lecture_recording_segments seg
            WHERE seg.lecture_id = s.id AND (
              (seg.status = 'ready' AND seg.recording_expires_at > unixepoch())
              OR EXISTS (
                SELECT 1 FROM recording_drive_copies cp
                WHERE cp.recording_type = 'lecture' AND cp.recording_id = seg.recording_id
                  AND cp.user_id = s.owner_id AND cp.status = 'completed'
              )
            )
            ORDER BY seg.segment_number ASC LIMIT 1
          )
        WHEN ((s.recording_r2_key IS NOT NULL AND s.recording_expires_at > unixepoch()) OR s.recording_file_id IS NOT NULL)
          AND (s.owner_id = ? OR EXISTS (
            SELECT 1 FROM lecture_attendance a2
            WHERE a2.lecture_id = s.id AND a2.user_id = ? AND a2.first_joined_at IS NOT NULL
          ))
          THEN '/api/lecture-hall/' || s.id || '/recording-file'
        WHEN s.recording_r2_key IS NULL AND s.recording_file_id IS NULL AND (s.owner_id = ? OR EXISTS (
          SELECT 1 FROM lecture_recording_access ra
          WHERE ra.lecture_id = s.id AND ra.user_id = ? AND ra.status = 'shared'
        )) THEN s.recording_web_view_link
        ELSE NULL
      END AS recording_url,
      (SELECT c.status FROM recording_drive_copies c WHERE c.recording_type = 'lecture' AND c.recording_id = s.recording_id AND c.user_id = ? LIMIT 1) AS recording_drive_copy_status,
      (SELECT c.drive_web_view_link FROM recording_drive_copies c WHERE c.recording_type = 'lecture' AND c.recording_id = s.recording_id AND c.user_id = ? LIMIT 1) AS recording_drive_copy_url,
      p.full_name AS lecturer_name,
      CASE WHEN s.owner_id = ? THEN 'presenter' ELSE 'viewer' END AS member_role,
      CASE WHEN s.owner_id = ? OR EXISTS (
        SELECT 1 FROM lecture_attendance mine WHERE mine.lecture_id = s.id AND mine.user_id = ?
      ) THEN 1 ELSE 0 END AS is_member,
      (SELECT COUNT(*) FROM lecture_attendance a WHERE a.lecture_id = s.id) AS participant_count,
      (SELECT COUNT(*) FROM lecture_attendance a WHERE a.lecture_id = s.id AND a.active_since IS NOT NULL) AS live_count
    FROM lecture_sessions s
    JOIN student_profiles p ON p.id = s.owner_id
    WHERE s.owner_id = ? OR EXISTS (
      SELECT 1 FROM lecture_attendance mine
      WHERE mine.lecture_id = s.id AND mine.user_id = ?
        AND (s.status IN ('scheduled','live') OR mine.first_joined_at IS NOT NULL)
    ) OR (s.visibility = 'public' AND s.status IN ('scheduled','live'))
    ORDER BY CASE s.status WHEN 'live' THEN 0 WHEN 'scheduled' THEN 1 ELSE 2 END, s.starts_at DESC
    LIMIT 80
  `).bind(user.id, user.id, user.id, user.id, user.id, user.id, user.id, user.id, user.id, user.id, user.id, user.id, user.id).all<Record<string, unknown>>();

  let presetsReady = false;
  if (context.env.CLOUDFLARE_API_TOKEN?.trim()) {
    try { await checkRealtimeKitConnection(context.env); presetsReady = true; } catch { presetsReady = false; }
  }
  return json({
    sessions: result.results,
    canCreate: true,
    providerReady: presetsReady
  });
};

export const onRequestPost = async (context: AppContext) => {
  if (!validSameOrigin(context.request)) return json({ error: "Invalid request origin." }, 403);
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  let body: Record<string, unknown>;
  try {
    const parsed = await context.request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return json({ error: "Enter valid lecture details." }, 400);
    body = parsed as Record<string, unknown>;
  } catch {
    return json({ error: "Enter valid lecture details." }, 400);
  }

  const title = clean(body.title, 100);
  const description = clean(body.description, 500);
  const topic = clean(body.topic, 100);
  const startsAtValue = typeof body.startsAt === "string" ? Date.parse(body.startsAt) : NaN;
  const startsAtMs = Number.isFinite(startsAtValue) ? startsAtValue : Date.now() + 5 * 60_000;
  const timezone = clean(body.timezone, 64) || "Africa/Lagos";
  const durationMinutes = Number.isInteger(body.durationMinutes) ? Number(body.durationMinutes) : 60;
  const maxParticipants = Number.isInteger(body.maxParticipants) ? Number(body.maxParticipants) : 100;
  const visibility = body.visibility === "public" ? "public" : "invite";
  try { new Intl.DateTimeFormat("en-GB", { timeZone: timezone }).format(new Date(startsAtMs)); }
  catch { return json({ error: "Choose a valid time zone for this lecture." }, 400); }

  if (title.length < 3) return json({ error: "Give the lecture a title of at least three characters." }, 400);
  if (startsAtMs < Date.now() - 60_000 || startsAtMs > Date.now() + 90 * 24 * 60 * 60 * 1000) {
    return json({ error: "Choose a start time between now and the next 90 days." }, 400);
  }
  if (durationMinutes < 15 || durationMinutes > 240) return json({ error: "Lecture duration must be between 15 and 240 minutes." }, 400);
  if (maxParticipants < 2 || maxParticipants > 100) return json({ error: "The Lecture Hall supports up to 100 participants in this release." }, 400);

  if (!context.env.CLOUDFLARE_API_TOKEN?.trim()) {
    return json({ error: "The secure RealtimeKit connection is not configured yet. Ask the ClerkME administrator to complete the server setup." }, 503);
  }

  const id = crypto.randomUUID();
  const inviteToken = makeToken();
  const tokenHash = await sha256(inviteToken);
  const startsAt = Math.floor(startsAtMs / 1000);
  const endsAt = startsAt + durationMinutes * 60;

  try {
    await checkRealtimeKitConnection(context.env);
    const meetingId = await createRealtimeKitMeeting(context.env, title);
    await context.env.DB.prepare(
      "INSERT INTO lecture_sessions (id, owner_id, realtimekit_meeting_id, title, description, topic, visibility, status, starts_at, ends_at, timezone, max_participants, invite_token_hash) VALUES (?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?, ?, ?, ?)"
    ).bind(id, user.id, meetingId, title, description, topic, visibility, startsAt, endsAt, timezone, maxParticipants, tokenHash).run();
    await context.env.DB.prepare(
      "INSERT INTO lecture_attendance (lecture_id, user_id, participant_role) VALUES (?, ?, 'presenter')"
    ).bind(id, user.id).run();

    const origin = new URL(context.request.url).origin;
    const inviteUrl = origin + "/?open=lecture-hall&lecture=" + encodeURIComponent(id) + "&invite=" + encodeURIComponent(inviteToken);
    return json({
      session: {
        id, title, description, topic, visibility, status: "scheduled",
        starts_at: startsAt, ends_at: endsAt, timezone,
        max_participants: maxParticipants, member_role: "presenter",
        participant_count: 1, live_count: 0, lecturer_name: user.name
      },
      inviteUrl
    }, 201);
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Lecture creation failed.";
    console.error("[Lecture Hall] Creation failed.", { lectureId: id, detail: detail.slice(0, 220) });
    if (/RealtimeKit API request failed \(HTTP (401|403)/i.test(detail)) {
      return json({ error: "Cloudflare rejected ClerkME's RealtimeKit credential. Verify its Realtime Admin permission." , code: "REALTIMEKIT_TOKEN_REJECTED" }, 503);
    }
    if (/RealtimeKit API request failed \(HTTP 429/i.test(detail)) {
      return json({ error: "RealtimeKit is temporarily rate-limiting lecture creation. Please try again shortly.", code: "REALTIMEKIT_RATE_LIMITED" }, 429);
    }
    return json({ error: "The lecture could not be created. Please try again.", code: "LECTURE_CREATE_FAILED" }, 502);
  }
};