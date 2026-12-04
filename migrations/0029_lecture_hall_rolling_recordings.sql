-- Server-managed rolling recording segments for Lecture Hall and Study Rooms.
ALTER TABLE study_rooms ADD COLUMN recording_auto_continue INTEGER NOT NULL DEFAULT 0;
ALTER TABLE study_rooms ADD COLUMN recording_rotation_locked_until INTEGER NOT NULL DEFAULT 0;
ALTER TABLE lecture_sessions ADD COLUMN recording_auto_continue INTEGER NOT NULL DEFAULT 0;
ALTER TABLE lecture_sessions ADD COLUMN recording_rotation_locked_until INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS lecture_recording_segments (
  recording_id TEXT PRIMARY KEY,
  lecture_id TEXT NOT NULL REFERENCES lecture_sessions(id) ON DELETE CASCADE,
  segment_number INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'recording',
  started_at INTEGER NOT NULL,
  stopped_at INTEGER,
  completed_at INTEGER,
  output_file_name TEXT,
  recording_file_name TEXT,
  file_size_bytes INTEGER,
  duration_seconds INTEGER,
  download_url TEXT,
  source_expires_at INTEGER,
  recording_r2_key TEXT,
  recording_expires_at INTEGER,
  recording_error TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE(lecture_id, segment_number)
);
CREATE INDEX IF NOT EXISTS idx_lecture_recording_segments_lecture
  ON lecture_recording_segments(lecture_id, segment_number);

-- Keep the Study Room segment schema available in fresh environments too.
CREATE TABLE IF NOT EXISTS study_room_recording_segments (
  recording_id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
  segment_number INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'recording',
  started_at INTEGER NOT NULL,
  stopped_at INTEGER,
  completed_at INTEGER,
  output_file_name TEXT,
  recording_file_name TEXT,
  file_size_bytes INTEGER,
  duration_seconds INTEGER,
  download_url TEXT,
  source_expires_at INTEGER,
  recording_r2_key TEXT,
  recording_expires_at INTEGER,
  recording_error TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE(room_id, segment_number)
);
CREATE INDEX IF NOT EXISTS idx_study_room_recording_segments_room
  ON study_room_recording_segments(room_id, segment_number);
