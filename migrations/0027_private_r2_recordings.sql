-- Move live-session recordings to private ClerkME R2 storage with a strict 7-day access window.
-- Google Drive becomes an optional per-user permanent copy, not a prerequisite for recording.

ALTER TABLE lecture_sessions ADD COLUMN recording_r2_key TEXT;
ALTER TABLE lecture_sessions ADD COLUMN recording_expires_at INTEGER;
ALTER TABLE study_rooms ADD COLUMN recording_r2_key TEXT;
ALTER TABLE study_rooms ADD COLUMN recording_expires_at INTEGER;

CREATE TABLE IF NOT EXISTS recording_drive_copies (
  id TEXT PRIMARY KEY,
  recording_type TEXT NOT NULL CHECK(recording_type IN ('lecture','study_room')),
  recording_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','processing','retry','completed','failed')),
  drive_file_id TEXT,
  drive_web_view_link TEXT,
  error TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL DEFAULT (unixepoch()),
  locked_until INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE(recording_type, recording_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_recording_drive_copies_ready
  ON recording_drive_copies(status, next_attempt_at, created_at);
CREATE INDEX IF NOT EXISTS idx_recording_drive_copies_user
  ON recording_drive_copies(recording_type, recording_id, user_id, status);
