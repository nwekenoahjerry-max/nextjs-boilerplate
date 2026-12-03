-- Additive Q&A engagement fields. Existing lecture questions and attendance
-- are preserved; votes remain tied to the existing question and member records.
ALTER TABLE lecture_live_questions ADD COLUMN pinned_at INTEGER;

CREATE TABLE IF NOT EXISTS lecture_live_question_votes (
  question_id TEXT NOT NULL REFERENCES lecture_live_questions(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (question_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_lecture_question_votes_question
  ON lecture_live_question_votes(question_id, created_at);
