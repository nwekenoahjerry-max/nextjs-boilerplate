CREATE TABLE IF NOT EXISTS study_room_cohosts (
  room_id TEXT NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  promoted_by TEXT NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (room_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_study_room_cohosts_user
  ON study_room_cohosts(user_id, room_id);
