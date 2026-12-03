"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject
} from "react";

export type MeetingLayoutMode = "study-room" | "lecture-hall";

export const StageCanvas = forwardRef<HTMLElement, {
  children?: ReactNode;
  className?: string;
  label: string;
  mode?: MeetingLayoutMode;
  preJoin?: boolean;
}>(({ children, className = "", label, mode = "study-room", preJoin = false }, ref) => (
  <section
    ref={ref}
    className={`meeting-stage-canvas ${className}`.trim()}
    aria-label={label}
    data-meeting-mode={mode}
    data-prejoin={preJoin ? "true" : "false"}
  >
    {children}
  </section>
));
StageCanvas.displayName = "StageCanvas";

export function FloatingControlDock({
  children,
  className = "",
  label = "Meeting controls",
  compact = false
}: {
  children: ReactNode;
  className?: string;
  label?: string;
  compact?: boolean;
}) {
  return (
    <nav
      className={`meeting-floating-dock ${compact ? "is-compact" : ""} ${className}`.trim()}
      aria-label={label}
      data-meeting-control-dock
    >
      {children}
    </nav>
  );
}

export function GreenRoomLobby({
  children,
  mode,
  title,
  subtitle,
  roleLabel,
  status = "Ready to join",
  preJoin = true,
  className = ""
}: {
  children: ReactNode;
  mode: MeetingLayoutMode;
  title: string;
  subtitle: string;
  roleLabel: string;
  status?: string;
  preJoin?: boolean;
  className?: string;
}) {
  return (
    <section className={`meeting-green-room meeting-green-room--${mode} ${preJoin ? "is-prejoin" : "is-live"} ${className}`.trim()} data-prejoin={preJoin ? "true" : "false"} aria-label={preJoin ? "Pre-join lobby" : "Meeting stage"}>
      <div className="meeting-green-room__card">
        <div className="meeting-green-room__brand">
          <span className="meeting-green-room__brand-mark" aria-hidden="true">C</span>
          <span>CLERKME</span>
          <span className="meeting-green-room__brand-divider" />
          <span>{mode === "lecture-hall" ? "LECTURE HALL" : "STUDY ROOM"}</span>
        </div>
        <div className="meeting-green-room__intro">
          <span className="meeting-green-room__status"><i aria-hidden="true" />{status}</span>
          <h2>{title}</h2>
          <p>{subtitle}</p>
          <span className="meeting-green-room__role">{roleLabel}</span>
        </div>
        <div className="meeting-green-room__devices">{children}</div>
        {preJoin && <p className="meeting-green-room__privacy">
          Your camera and microphone stay under your control. You can change either one before joining.
        </p>}
      </div>
    </section>
  );
}

export function MobileBottomSheet({
  open,
  onClose,
  title,
  eyebrow,
  children,
  className = "",
  initialSnap = "peek",
  closeLabel = "Close panel"
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  eyebrow?: string;
  children: ReactNode;
  className?: string;
  initialSnap?: "peek" | "expanded";
  closeLabel?: string;
}) {
  const headingId = useId();
  const [expanded, setExpanded] = useState(initialSnap === "expanded");
  const pointerStartY = useRef<number | null>(null);
  const pointerDeltaY = useRef(0);
  useEffect(() => {
    if (!open) return;
    setExpanded(initialSnap === "expanded");
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose, initialSnap]);

  const onHandlePointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    pointerStartY.current = event.clientY;
    pointerDeltaY.current = 0;
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onHandlePointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (pointerStartY.current === null) return;
    pointerDeltaY.current = event.clientY - pointerStartY.current;
  };
  const onHandlePointerUp = () => {
    const delta = pointerDeltaY.current;
    pointerStartY.current = null;
    pointerDeltaY.current = 0;
    if (delta > 82) onClose();
    else if (delta < -36) setExpanded(true);
    else if (delta > 34 && expanded) setExpanded(false);
  };

  if (!open) return null;

  return (
    <div
      className="meeting-sheet-backdrop"
      data-open="true"
      onMouseDown={event => {
        if (event.target === event.currentTarget) onClose();
      }}
      onTouchMove={event => {
        if (event.target === event.currentTarget) event.preventDefault();
      }}
    >
      <section
        className={`meeting-mobile-sheet ${expanded ? "is-expanded" : "is-peek"} ${className}`.trim()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        data-meeting-sheet
      >
        <button
          className="meeting-mobile-sheet__handle"
          type="button"
          aria-label="Drag to expand or close panel"
          onPointerDown={onHandlePointerDown}
          onPointerMove={onHandlePointerMove}
          onPointerUp={onHandlePointerUp}
          onPointerCancel={onHandlePointerUp}
        >
          <span />
        </button>
        <header className="meeting-mobile-sheet__header">
          <div>
            {eyebrow && <span className="meeting-mobile-sheet__eyebrow">{eyebrow}</span>}
            <h2 id={headingId}>{title}</h2>
          </div>
          <button type="button" className="meeting-mobile-sheet__close" onClick={onClose} aria-label={closeLabel}>×</button>
        </header>
        <div className="meeting-mobile-sheet__body">{children}</div>
      </section>
    </div>
  );
}

export function MeetingStatusPill({
  tone = "neutral",
  children,
  pulse = false,
  className = ""
}: {
  tone?: "neutral" | "live" | "warning" | "danger" | "info";
  children: ReactNode;
  pulse?: boolean;
  className?: string;
}) {
  return (
    <span className={`meeting-status-pill is-${tone} ${pulse ? "has-pulse" : ""} ${className}`.trim()} role="status">
      <i aria-hidden="true" />{children}
    </span>
  );
}

export function MeetingDataSaverToggle({
  enabled,
  onChange,
  disabled = false
}: {
  enabled: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={`meeting-data-saver ${enabled ? "is-enabled" : ""}`}
      aria-pressed={enabled}
      onClick={() => onChange(!enabled)}
      disabled={disabled}
      title="Stop receiving remote camera video while keeping audio and shared screens"
    >
      <span className="meeting-data-saver__icon" aria-hidden="true">◌</span>
      <span><strong>{enabled ? "Audio + Slides Only" : "Data Saver"}</strong><small>{enabled ? "Camera streams paused" : "Reduce incoming video data"}</small></span>
      <span className="meeting-data-saver__switch" aria-hidden="true"><i /></span>
    </button>
  );
}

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

export type MeetingShortcutHandlers = {
  onMuteToggle?: () => void;
  onCameraToggle?: () => void;
  onRaiseHand?: () => void;
  onChatToggle?: () => void;
  onPushToTalkStart?: () => void;
  onPushToTalkEnd?: () => void;
};

export function useMeetingKeyboardShortcuts(
  active: boolean,
  handlers: MeetingShortcutHandlers
) {
  const handlersRef = useRef(handlers);
  useEffect(() => { handlersRef.current = handlers; }, [handlers]);
  const pushToTalkActive = useRef(false);

  useEffect(() => {
    if (!active) return;
    const isTypingTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      return Boolean(target.closest("input, textarea, select, [contenteditable='true'], [role='textbox']"));
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || isTypingTarget(event.target)) return;
      const key = event.key.toLowerCase();
      if (event.code === "Space") {
        event.preventDefault();
        if (!event.repeat && !pushToTalkActive.current && handlersRef.current.onPushToTalkStart) {
          pushToTalkActive.current = true;
          handlersRef.current.onPushToTalkStart();
        }
        return;
      }
      if (event.repeat) return;
      if (key === "m") handlersRef.current.onMuteToggle?.();
      else if (key === "v") handlersRef.current.onCameraToggle?.();
      else if (key === "h") handlersRef.current.onRaiseHand?.();
      else if (key === "c") handlersRef.current.onChatToggle?.();
    };
    const onKeyUp = (event: globalThis.KeyboardEvent) => {
      if (event.code !== "Space" || !pushToTalkActive.current) return;
      pushToTalkActive.current = false;
      handlersRef.current.onPushToTalkEnd?.();
    };
    const onBlur = () => {
      if (!pushToTalkActive.current) return;
      pushToTalkActive.current = false;
      handlersRef.current.onPushToTalkEnd?.();
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      if (pushToTalkActive.current) handlersRef.current.onPushToTalkEnd?.();
      pushToTalkActive.current = false;
    };
  }, [active]);
}

export function useMeetingControlAutoHide(active: boolean, targetRef: RefObject<HTMLElement | null>, delay = 4000) {
  const resetRef = useRef<number | null>(null);
  const [hidden, setHidden] = useState(false);
  const scheduleHide = useCallback(() => {
    if (resetRef.current !== null) window.clearTimeout(resetRef.current);
    setHidden(false);
    if (!active) return;
    resetRef.current = window.setTimeout(() => setHidden(true), delay);
  }, [active, delay]);

  useEffect(() => {
    if (!active) {
      setHidden(false);
      return;
    }
    const target = targetRef.current;
    if (!target) return;
    const events: Array<keyof HTMLElementEventMap> = ["pointermove", "pointerdown", "touchstart", "focusin"];
    events.forEach(event => target.addEventListener(event, scheduleHide, { passive: true }));
    scheduleHide();
    return () => {
      events.forEach(event => target.removeEventListener(event, scheduleHide));
      if (resetRef.current !== null) window.clearTimeout(resetRef.current);
    };
  }, [active, targetRef, scheduleHide]);

  return { controlsHidden: hidden, revealControls: scheduleHide };
}
