"use client";

import type { FormEvent } from "react";
import "./meeting-primitives.css";

export type MeetingQuestion = {
  id: string;
  user_id: string;
  display_name: string;
  question: string;
  status: "open" | "answered" | "dismissed";
  created_at: number;
  updated_at?: number;
  upvote_count?: number;
  has_voted?: boolean;
  is_pinned?: boolean;
};

export function LectureQAManager({
  questions,
  isLecturer,
  draft,
  onDraftChange,
  onSubmit,
  onVote,
  onModerate,
  onPin,
  submitting = false,
  busyId = ""
}: {
  questions: MeetingQuestion[];
  isLecturer: boolean;
  draft?: string;
  onDraftChange?: (value: string) => void;
  onSubmit?: (event: FormEvent<HTMLFormElement>) => void;
  onVote?: (question: MeetingQuestion) => void;
  onModerate?: (question: MeetingQuestion, status: "answered" | "dismissed") => void;
  onPin?: (question: MeetingQuestion) => void;
  submitting?: boolean;
  busyId?: string;
}) {
  const orderedQuestions = [...questions].sort((a, b) =>
    Number(Boolean(b.is_pinned)) - Number(Boolean(a.is_pinned))
    || Number(b.upvote_count || 0) - Number(a.upvote_count || 0)
    || a.created_at - b.created_at
  );

  return (
    <section className="meeting-qa-manager" aria-label="Lecture questions and answers">
      <header className="meeting-qa-manager__intro">
        <div><span>CLASS DISCUSSION</span><h2>Questions &amp; answers</h2></div>
        <span className="meeting-qa-manager__count">{questions.filter(item => item.status === "open").length} open</span>
      </header>
      {!isLecturer && onSubmit && (
        <form className="meeting-qa-manager__ask" onSubmit={onSubmit}>
          <label className="sr-only" htmlFor="lecture-question-draft">Ask the lecturer a question</label>
          <input id="lecture-question-draft" value={draft || ""} onChange={event => onDraftChange?.(event.target.value)} maxLength={500} placeholder="Ask the lecturer a question…" required />
          <button type="submit" disabled={submitting || (draft || "").trim().length < 4}>{submitting ? "Sending…" : "Send"}</button>
        </form>
      )}
      <div className="meeting-qa-manager__list" aria-live="polite">
        {orderedQuestions.length === 0 ? (
          <div className="meeting-qa-manager__empty"><span aria-hidden="true">?</span><strong>No questions yet</strong><p>Questions from the class will appear here.</p></div>
        ) : orderedQuestions.map(item => (
          <article key={item.id} className={`meeting-qa-card ${item.is_pinned ? "is-pinned" : ""} ${item.status !== "open" ? "is-closed" : ""}`}>
            <div className="meeting-qa-card__top">
              <div><strong>{item.display_name}</strong><time dateTime={new Date(item.created_at * 1000).toISOString()}>{new Date(item.created_at * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</time></div>
              <span className={item.status === "open" ? "is-open" : "is-closed"}>{item.is_pinned ? "Pinned" : item.status === "open" ? "Needs answer" : item.status}</span>
            </div>
            <p>{item.question}</p>
            <div className="meeting-qa-card__actions">
              <button type="button" className={item.has_voted ? "is-voted" : ""} onClick={() => onVote?.(item)} disabled={isLecturer || !onVote || busyId === item.id} aria-pressed={Boolean(item.has_voted)} aria-label={`Upvote question by ${item.display_name}; ${item.upvote_count || 0} votes`}>▲ <span>{item.upvote_count || 0}</span></button>
              {isLecturer && <>
                <button type="button" onClick={() => onPin?.(item)} disabled={!onPin || busyId === item.id}>{item.is_pinned ? "Unpin" : "Pin to stage"}</button>
                {item.status === "open" && <button type="button" onClick={() => onModerate?.(item, "answered")} disabled={!onModerate || busyId === item.id}>Mark answered</button>}
                {item.status === "open" && <button type="button" className="is-muted" onClick={() => onModerate?.(item, "dismissed")} disabled={!onModerate || busyId === item.id}>Dismiss</button>}
              </>}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
