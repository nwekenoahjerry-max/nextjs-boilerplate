-- Extend the shared Google Drive recording pipeline to Study Rooms.
ALTER TABLE study_rooms ADD COLUMN recording_id TEXT;
ALTER TABLE study_rooms ADD COLUMN recording_status TEXT NOT NULL DEFAULT 'not_recorded';
ALTER TABLE study_rooms ADD COLUMN recording_file_id TEXT;
ALTER TABLE study_rooms ADD COLUMN recording_web_view_link TEXT;
ALTER TABLE study_rooms ADD COLUMN recording_file_name TEXT;
ALTER TABLE study_rooms ADD COLUMN recording_size_bytes INTEGER;
ALTER TABLE study_rooms ADD COLUMN recording_duration_seconds INTEGER;
ALTER TABLE study_rooms ADD COLUMN recording_download_url TEXT;
ALTER TABLE study_rooms ADD COLUMN recording_error TEXT;
ALTER TABLE study_rooms ADD COLUMN recording_started_at INTEGER;
ALTER TABLE study_rooms ADD COLUMN recording_completed_at INTEGER;

ALTER TABLE google_drive_oauth_states ADD COLUMN return_to TEXT NOT NULL DEFAULT 'lecture-hall';

CREATE TABLE IF NOT EXISTS study_room_recording_access (
  room_id TEXT NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK(status IN ('shared','failed')),
  error TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL DEFAULT 0,
  shared_at INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (room_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_study_room_recording_access_user
  ON study_room_recording_access(user_id, status);

CREATE TABLE IF NOT EXISTS study_room_recording_jobs (
  id TEXT PRIMARY KEY,
  recording_id TEXT NOT NULL UNIQUE,
  room_id TEXT NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
  download_url TEXT NOT NULL,
  file_size_bytes INTEGER NOT NULL,
  duration_seconds INTEGER,
  output_file_name TEXT,
  source_expires_at INTEGER,
  status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','processing','retry','sharing','completed','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL DEFAULT (unixepoch()),
  locked_until INTEGER,
  last_error TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_study_room_recording_jobs_ready
  ON study_room_recording_jobs(status, next_attempt_at, created_at);
