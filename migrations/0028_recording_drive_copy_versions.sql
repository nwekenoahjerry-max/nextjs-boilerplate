-- Associate each optional Drive copy with the exact RealtimeKit recording version.
-- A session may be recorded again; this prevents a copy job from binding to the newer video by mistake.
ALTER TABLE recording_drive_copies ADD COLUMN session_id TEXT;
CREATE INDEX IF NOT EXISTS idx_recording_drive_copies_session
  ON recording_drive_copies(recording_type, session_id, user_id, status);
