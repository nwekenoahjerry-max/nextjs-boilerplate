CREATE TABLE IF NOT EXISTS study_rooms (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  realtimekit_meeting_id TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  room_type TEXT NOT NULL DEFAULT 'study_group' CHECK (room_type IN ('study_group','lecture','journal_club','revision')),
  visibility TEXT NOT NULL DEFAULT 'invite' CHECK (visibility IN ('invite','unlisted')),
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','live','ended','cancelled')),
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Africa/Lagos',
  max_participants INTEGER NOT NULL DEFAULT 25 CHECK (max_participants BETWEEN 2 AND 100),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  ended_at INTEGER
);

CREATE TABLE IF NOT EXISTS study_room_members (
  room_id TEXT NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'participant' CHECK (role IN ('host','participant')),
  joined_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (room_id, user_id)
);

CREATE TABLE IF NOT EXISTS study_room_invites (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  created_by TEXT NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  max_uses INTEGER NOT NULL DEFAULT 25 CHECK (max_uses BETWEEN 1 AND 100),
  uses INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_study_rooms_owner_status
  ON study_rooms(owner_id, status, starts_at DESC);
CREATE INDEX IF NOT EXISTS idx_study_rooms_schedule
  ON study_rooms(status, starts_at);
CREATE INDEX IF NOT EXISTS idx_study_room_members_user
  ON study_room_members(user_id, room_id);
CREATE INDEX IF NOT EXISTS idx_study_room_invites_active
  ON study_room_invites(room_id, revoked_at, expires_at);
