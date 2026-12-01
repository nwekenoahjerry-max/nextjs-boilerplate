CREATE TABLE IF NOT EXISTS lecture_instructors (
  user_id TEXT PRIMARY KEY REFERENCES student_profiles(id) ON DELETE CASCADE,
  granted_by TEXT NOT NULL REFERENCES student_profiles(id) ON DELETE RESTRICT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS lecture_sessions (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  realtimekit_meeting_id TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  topic TEXT NOT NULL DEFAULT '',
  visibility TEXT NOT NULL DEFAULT 'invite' CHECK (visibility IN ('invite','public')),
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','live','ended','cancelled')),
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Africa/Lagos',
  max_participants INTEGER NOT NULL DEFAULT 100 CHECK (max_participants BETWEEN 2 AND 100),
  invite_token_hash TEXT NOT NULL UNIQUE,
  board_state TEXT NOT NULL DEFAULT '{"pages":[{"id":"page-1","title":"Page 1","strokes":[]}],"activePageId":"page-1"}',
  board_version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  ended_at INTEGER
);

CREATE TABLE IF NOT EXISTS lecture_attendance (
  lecture_id TEXT NOT NULL REFERENCES lecture_sessions(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  participant_role TEXT NOT NULL DEFAULT 'viewer' CHECK (participant_role IN ('presenter','viewer')),
  first_joined_at INTEGER,
  last_joined_at INTEGER,
  last_left_at INTEGER,
  active_since INTEGER,
  attended_seconds INTEGER NOT NULL DEFAULT 0,
  join_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (lecture_id, user_id)
);

CREATE TABLE IF NOT EXISTS lecture_quizzes (
  id TEXT PRIMARY KEY,
  lecture_id TEXT NOT NULL REFERENCES lecture_sessions(id) ON DELETE CASCADE,
  created_by TEXT NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL DEFAULT 5 CHECK (duration_minutes BETWEEN 1 AND 30),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('draft','active','closed')),
  questions_json TEXT NOT NULL,
  answer_key_json TEXT NOT NULL,
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS lecture_quiz_attempts (
  id TEXT PRIMARY KEY,
  quiz_id TEXT NOT NULL REFERENCES lecture_quizzes(id) ON DELETE CASCADE,
  lecture_id TEXT NOT NULL REFERENCES lecture_sessions(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  answers_json TEXT NOT NULL,
  score INTEGER NOT NULL DEFAULT 0,
  total_questions INTEGER NOT NULL,
  submitted_at INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE (quiz_id, user_id)
);

CREATE TABLE IF NOT EXISTS lecture_live_questions (
  id TEXT PRIMARY KEY,
  lecture_id TEXT NOT NULL REFERENCES lecture_sessions(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  question TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','answered','dismissed')),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_lecture_sessions_owner_status
  ON lecture_sessions(owner_id, status, starts_at DESC);
CREATE INDEX IF NOT EXISTS idx_lecture_sessions_schedule
  ON lecture_sessions(status, starts_at);
CREATE INDEX IF NOT EXISTS idx_lecture_attendance_user
  ON lecture_attendance(user_id, lecture_id);
CREATE INDEX IF NOT EXISTS idx_lecture_attendance_lecture
  ON lecture_attendance(lecture_id, participant_role);
CREATE INDEX IF NOT EXISTS idx_lecture_quizzes_active
  ON lecture_quizzes(lecture_id, status, starts_at);
CREATE INDEX IF NOT EXISTS idx_lecture_quiz_attempts_user
  ON lecture_quiz_attempts(user_id, quiz_id);
CREATE INDEX IF NOT EXISTS idx_lecture_questions_session
  ON lecture_live_questions(lecture_id, status, created_at DESC);