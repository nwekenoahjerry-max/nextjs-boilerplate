-- Private Google Drive connections and the lecture recording delivery pipeline.
ALTER TABLE lecture_sessions ADD COLUMN recording_id TEXT;
ALTER TABLE lecture_sessions ADD COLUMN recording_status TEXT NOT NULL DEFAULT 'not_recorded';
ALTER TABLE lecture_sessions ADD COLUMN recording_file_id TEXT;
ALTER TABLE lecture_sessions ADD COLUMN recording_web_view_link TEXT;
ALTER TABLE lecture_sessions ADD COLUMN recording_file_name TEXT;
ALTER TABLE lecture_sessions ADD COLUMN recording_size_bytes INTEGER;
ALTER TABLE lecture_sessions ADD COLUMN recording_duration_seconds INTEGER;
ALTER TABLE lecture_sessions ADD COLUMN recording_download_url TEXT;
ALTER TABLE lecture_sessions ADD COLUMN recording_error TEXT;
ALTER TABLE lecture_sessions ADD COLUMN recording_started_at INTEGER;
ALTER TABLE lecture_sessions ADD COLUMN recording_completed_at INTEGER;

CREATE TABLE IF NOT EXISTS google_drive_connections (
  user_id TEXT PRIMARY KEY REFERENCES student_profiles(id) ON DELETE CASCADE,
  google_email TEXT NOT NULL,
  refresh_token_encrypted TEXT NOT NULL,
  folder_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS google_drive_oauth_states (
  state_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_google_drive_oauth_states_expiry ON google_drive_oauth_states(expires_at);

CREATE TABLE IF NOT EXISTS lecture_recording_access (
  lecture_id TEXT NOT NULL REFERENCES lecture_sessions(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK(status IN ('shared','failed')),
  error TEXT,
  shared_at INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (lecture_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_lecture_recording_access_user ON lecture_recording_access(user_id, status);

CREATE TABLE IF NOT EXISTS realtimekit_webhook_events (
  delivery_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  received_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS lecture_recording_jobs (
  id TEXT PRIMARY KEY,
  recording_id TEXT NOT NULL UNIQUE,
  lecture_id TEXT NOT NULL REFERENCES lecture_sessions(id) ON DELETE CASCADE,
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
CREATE INDEX IF NOT EXISTS idx_lecture_recording_jobs_ready
  ON lecture_recording_jobs(status, next_attempt_at, created_at);

ALTER TABLE lecture_recording_access ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE lecture_recording_access ADD COLUMN next_attempt_at INTEGER NOT NULL DEFAULT 0;
