import { json, requireUser, isResponse, validSameOrigin, type AppContext } from "../_lib/auth";
import { createRealtimeKitMeeting } from "../_lib/realtimekit";

const clean = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";
const makeToken = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");

export const onRequestGet = async (context: AppContext) => {
  const user = await requireUser(context);
  if (isResponse(user)) return user;
  const now = Math.floor(Date.now() / 1000);
  await context.env.DB.prepare(
    "UPDATE study_rooms SET status = 'ended', ended_at = COALESCE(ended_at, ends_at), updated_at = unixepoch() WHERE status IN ('scheduled','live') AND ends_at < ?"
  ).bind(now - 1800).run();
  const result = await context.env.DB.prepare(
    "SELECT r.id, r.owner_id, r.title, r.description, r.room_type, r.visibility, r.status, r.starts_at, r.ends_at, r.timezone, r.max_participants, r.created_at, r.recording_status, r.recording_file_name, CASE WHEN r.recording_file_id IS NOT NULL THEN NULL ELSE r.recording_expires_at END AS recording_expires_at, " +
    "CASE WHEN EXISTS (SELECT 1 FROM study_room_recording_segments seg WHERE seg.room_id = r.id AND ((seg.status = 'ready' AND seg.recording_expires_at > unixepoch()) OR EXISTS (SELECT 1 FROM recording_drive_copies cp WHERE cp.recording_type = 'study_room' AND cp.recording_id = seg.recording_id AND cp.user_id = r.owner_id AND cp.status = 'completed'))) AND (r.owner_id = m.user_id OR m.joined_at IS NOT NULL) THEN '/api/study-rooms/' || r.id || '/recording-file?segment=' || (SELECT seg.recording_id FROM study_room_recording_segments seg WHERE seg.room_id = r.id AND ((seg.status = 'ready' AND seg.recording_expires_at > unixepoch()) OR EXISTS (SELECT 1 FROM recording_drive_copies cp WHERE cp.recording_type = 'study_room' AND cp.recording_id = seg.recording_id AND cp.user_id = r.owner_id AND cp.status = 'completed')) ORDER BY seg.segment_number ASC LIMIT 1) " +
    "WHEN ((r.recording_r2_key IS NOT NULL AND r.recording_expires_at > unixepoch()) OR r.recording_file_id IS NOT NULL) AND (r.owner_id = m.user_id OR m.joined_at IS NOT NULL) THEN '/api/study-rooms/' || r.id || '/recording-file' " +
    "WHEN r.recording_r2_key IS NULL AND r.recording_file_id IS NULL AND (r.owner_id = m.user_id OR EXISTS (SELECT 1 FROM study_room_recording_access ra WHERE ra.room_id = r.id AND ra.user_id = m.user_id AND ra.status = 'shared')) THEN r.recording_web_view_link ELSE NULL END AS recording_url, " +
    "(SELECT c.status FROM recording_drive_copies c WHERE c.recording_type = 'study_room' AND c.recording_id = r.recording_id AND c.user_id = m.user_id LIMIT 1) AS recording_drive_copy_status, " +
    "(SELECT c.drive_web_view_link FROM recording_drive_copies c WHERE c.recording_type = 'study_room' AND c.recording_id = r.recording_id AND c.user_id = m.user_id LIMIT 1) AS recording_drive_copy_url, " +
    "(SELECT json_group_array(json_object('recordingId', seg.recording_id, 'segmentNumber', seg.segment_number, 'status', seg.status, 'fileName', seg.recording_file_name, 'durationSeconds', seg.duration_seconds, 'expiresAt', seg.recording_expires_at, 'hasR2Copy', CASE WHEN seg.recording_r2_key IS NOT NULL THEN 1 ELSE 0 END, 'hostDriveStatus', (SELECT cp.status FROM recording_drive_copies cp WHERE cp.recording_type = 'study_room' AND cp.recording_id = seg.recording_id AND cp.user_id = r.owner_id LIMIT 1))) FROM study_room_recording_segments seg WHERE seg.room_id = r.id AND (r.owner_id = m.user_id OR m.joined_at IS NOT NULL)) AS recording_segments_json, " +
    "p.full_name AS host_name, m.role AS member_role, (SELECT COUNT(*) FROM study_room_members total WHERE total.room_id = r.id) AS participant_count " +
    "FROM study_rooms r JOIN study_room_members m ON m.room_id = r.id JOIN student_profiles p ON p.id = r.owner_id WHERE m.user_id = ? " +
    "ORDER BY CASE r.status WHEN 'live' THEN 0 WHEN 'scheduled' THEN 1 ELSE 2 END, r.starts_at DESC LIMIT 60"
  ).bind(user.id).all<Record<string, unknown>>();
  const rooms = result.results.map(room => {
    let segments: Array<Record<string, unknown>> = [];
    try {
      const parsed = typeof room.recording_segments_json === "string" ? JSON.parse(room.recording_segments_json) : [];
      if (Array.isArray(parsed)) segments = parsed;
    } catch {}
    const readySegments = segments.filter(segment =>
      Boolean(segment.recordingId) && (
        (segment.status === "ready" && Boolean(segment.hasR2Copy) && Number(segment.expiresAt || 0) > now)
        || segment.hostDriveStatus === "completed"
      )
    );
    return {
      ...room,
      recording_segments: readySegments.map(segment => ({
        ...segment,
        watchUrl: "/api/study-rooms/" + encodeURIComponent(String(room.id)) + "/recording-file?segment=" + encodeURIComponent(String(segment.recordingId)),
        downloadUrl: "/api/study-rooms/" + encodeURIComponent(String(room.id)) + "/recording-file?segment=" + encodeURIComponent(String(segment.recordingId)) + "&download=1"
      })),
      recording_segments_json: undefined
    };
  });
  return json({
    rooms,
    providerReady: Boolean(context.env.CLOUDFLARE_API_TOKEN?.trim())
  });
};

export const onRequestPost = async (context: AppContext) => {
  if (!validSameOrigin(context.request)) return json({ error: "Invalid request origin." }, 403);
  const user = await requireUser(context);
  if (isResponse(user)) return user;

  let body: Record<string, unknown>;
  try {
    const parsed = await context.request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return json({ error: "Enter valid room details." }, 400);
    body = parsed as Record<string, unknown>;
  } catch {
    return json({ error: "Enter valid room details." }, 400);
  }

  const title = clean(body.title, 90);
  const description = clean(body.description, 300);
  const allowedTypes = ["study_group", "lecture", "journal_club", "revision"];
  const roomType = typeof body.roomType === "string" && allowedTypes.includes(body.roomType) ? body.roomType : "study_group";
  const startsAtValue = typeof body.startsAt === "string" ? Date.parse(body.startsAt) : NaN;
  const startsAtMs = Number.isFinite(startsAtValue) ? startsAtValue : Date.now() + 5 * 60 * 1000;
  const timezone = clean(body.timezone, 64) || "Africa/Lagos";
  try { new Intl.DateTimeFormat("en-GB", { timeZone: timezone }).format(new Date(startsAtMs)); }
  catch { return json({ error: "Choose a valid time zone for this room." }, 400); }
  const durationMinutes = Number.isInteger(body.durationMinutes) ? Number(body.durationMinutes) : 60;
  const maxParticipants = Number.isInteger(body.maxParticipants) ? Number(body.maxParticipants) : 25;
  if (title.length < 3) return json({ error: "Give your room a title of at least three characters." }, 400);
  if (startsAtMs < Date.now() - 60_000 || startsAtMs > Date.now() + 90 * 24 * 60 * 60 * 1000) {
    return json({ error: "Choose a start time between now and the next 90 days." }, 400);
  }
  if (durationMinutes < 15 || durationMinutes > 240) return json({ error: "Room duration must be between 15 and 240 minutes." }, 400);
  if (maxParticipants < 2 || maxParticipants > 100) return json({ error: "Choose a room capacity between 2 and 100 students." }, 400);

  const id = crypto.randomUUID();
  const inviteToken = makeToken();
  const inviteHash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(inviteToken));
  const tokenHash = Array.from(new Uint8Array(inviteHash), byte => byte.toString(16).padStart(2, "0")).join("");
  const startsAt = Math.floor(startsAtMs / 1000);
  const endsAt = startsAt + durationMinutes * 60;
  const expiresAt = endsAt + 24 * 60 * 60;

  try {
    const meetingId = await createRealtimeKitMeeting(context.env, title);
    await context.env.DB.prepare(
      "INSERT INTO study_rooms (id, owner_id, realtimekit_meeting_id, title, description, room_type, status, starts_at, ends_at, timezone, max_participants) VALUES (?, ?, ?, ?, ?, ?, 'scheduled', ?, ?, ?, ?)"
    ).bind(id, user.id, meetingId, title, description, roomType, startsAt, endsAt, timezone, maxParticipants).run();
    await context.env.DB.prepare(
      "INSERT INTO study_room_members (room_id, user_id, role) VALUES (?, ?, 'host')"
    ).bind(id, user.id).run();
    await context.env.DB.prepare(
      "INSERT INTO study_room_invites (id, room_id, token_hash, created_by, max_uses, expires_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).bind(crypto.randomUUID(), id, tokenHash, user.id, maxParticipants - 1, expiresAt).run();

    const origin = new URL(context.request.url).origin;
    const inviteUrl = origin + "/?open=rooms&room=" + encodeURIComponent(id) + "&invite=" + inviteToken;
    return json({
      room: {
        id, title, description, room_type: roomType, status: "scheduled",
        starts_at: startsAt, ends_at: endsAt, timezone,
        max_participants: maxParticipants, member_role: "host", host_name: user.name,
        participant_count: 1
      },
      inviteUrl
    }, 201);
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Room creation failed.";
    console.error("[Study Rooms] Room creation failed.", { roomId: id, stage: "create-meeting-or-save-room", detail: detail.slice(0, 220) });
    if (/CLOUDFLARE_API_TOKEN.*missing|production secret is missing/i.test(detail)) {
      return json({ error: "The secure RealtimeKit API token is missing from the production environment. Ask the ClerkME administrator to add CLOUDFLARE_API_TOKEN as a Pages secret, then redeploy.", code: "REALTIMEKIT_TOKEN_MISSING" }, 503);
    }
    if (/RealtimeKit API request failed \(HTTP (401|403)/i.test(detail)) {
      return json({ error: "Cloudflare rejected ClerkME's RealtimeKit API token. Check that it is valid and has Account → Realtime → Realtime Admin permission for the ClerkME account.", code: "REALTIMEKIT_TOKEN_REJECTED" }, 503);
    }
    if (/did not respond within 15 seconds|timed out/i.test(detail)) {
      return json({ error: "Cloudflare RealtimeKit did not respond within 15 seconds. No room was confirmed as created. Please retry once your connection is stable.", code: "REALTIMEKIT_TIMEOUT" }, 504);
    }
    if (/RealtimeKit API request failed \(HTTP 429/i.test(detail)) {
      return json({ error: "Cloudflare RealtimeKit is rate-limiting room creation. Please wait briefly and try again.", code: "REALTIMEKIT_RATE_LIMITED" }, 429);
    }
    return json({ error: "Room creation failed: " + detail.slice(0, 220), code: "STUDY_ROOM_CREATE_FAILED" }, 502);
  }
};
