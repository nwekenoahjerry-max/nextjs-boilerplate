"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type PointerEvent } from "react";
import { authoriseGoogleDrive, loadGoogleIdentityServices } from "../components/google-drive-auth";
import { extractStudyFile, STUDY_FILE_ACCEPT } from "../lib/file-text";
import { friendlyMeetingError, loadRealtimeKit, showClerkMeConfirm } from "./study-rooms";
import "./lecture-hall.css";

type LectureSession = {
  id: string; owner_id: string; title: string; description: string; topic: string;
  visibility: "invite" | "public"; status: "scheduled" | "live" | "ended" | "cancelled";
  starts_at: number; ends_at: number; timezone: string; max_participants: number;
  lecturer_name: string; member_role: "presenter" | "viewer";
  participant_count: number; live_count: number; is_member: number | boolean;
  recording_status?: string; recording_file_name?: string | null; recording_expires_at?: number | null;
  recording_url?: string | null; recording_drive_copy_status?: string | null; recording_drive_copy_url?: string | null;
};
type JoinSession = { authToken: string; meetingId: string; title: string; role: "presenter" | "viewer"; lectureId: string; expiresAt: number };
type Stroke = { id: string; color: string; width: number; erase?: boolean; points: [number, number][] };
type BoardState = { pages: { id: string; title: string; strokes: Stroke[] }[]; activePageId: string; writers?: string[] };
type RealtimeKitParticipantLike = {
  id?: string; userId?: string; customParticipantId?: string; custom_participant_id?: string;
  name?: string; stageStatus?: string; audioEnabled?: boolean; videoEnabled?: boolean;
  disableAudio?: () => Promise<unknown> | unknown; disableVideo?: () => Promise<unknown> | unknown;
};
type RealtimeKitStore = {
  get: (key: string) => unknown;
  getAll?: () => Record<string, unknown>;
  set: (key: string, value: unknown, broadcast?: boolean, notify?: boolean) => Promise<unknown> | unknown;
  subscribe: (key: string, callback: () => void) => void;
  unsubscribe: (key: string, callback: () => void) => void;
};
type LiveQuestion = { id: string; user_id: string; display_name: string; question: string; status: "open" | "answered" | "dismissed"; created_at: number };
type Quiz = { id: string; title: string; durationMinutes: number; status: string; questions: { id: string; prompt: string; options: { id: string; text: string }[] }[]; startsAt: number; endsAt: number; submitted: boolean; result: { score: number; total: number; submittedAt: number } | null; isLecturer: boolean; expired: boolean };
type Attendee = { user_id: string; full_name: string; participant_role: string; first_joined_at: number; last_joined_at: number; attended_seconds: number; join_count: number; active_since: number | null };
type MeetingLike = {
  join?: () => Promise<unknown>;
  leave?: () => Promise<unknown> | unknown;
  self?: {
    id?: string; name?: string; roomJoined?: boolean; roomState?: string;
    videoEnabled?: boolean; audioEnabled?: boolean;
    setName?: (name: string) => Promise<unknown> | unknown;
    enableVideo?: () => Promise<unknown> | unknown;
    disableVideo?: () => Promise<unknown> | unknown;
    enableAudio?: () => Promise<unknown> | unknown;
    disableAudio?: () => Promise<unknown> | unknown;
    addListener?: (event: "roomJoined" | "roomLeft", handler: (payload?: { state?: string }) => void) => void;
    removeListener?: (event: "roomJoined" | "roomLeft", handler: (payload?: { state?: string }) => void) => void;
    on?: (event: "roomJoined" | "roomLeft", handler: (payload?: { state?: string }) => void) => void;
    off?: (event: "roomJoined" | "roomLeft", handler: (payload?: { state?: string }) => void) => void;
  };
  meta?: { socketState?: string | { state?: string }; socketConnectionState?: string | { state?: string }; on?: (event: "socketConnectionUpdate", handler: (payload: { state?: string }) => void) => void; off?: (event: "socketConnectionUpdate", handler: (payload: { state?: string }) => void) => void };
  stage?: {
    status?: string; stageStatus?: string;
    join?: () => Promise<unknown> | unknown; leave?: () => Promise<unknown> | unknown;
    grantAccess?: (userIds: string[]) => Promise<unknown> | unknown;
    kick?: (userIds: string[]) => Promise<unknown> | unknown;
    on?: (event: string, handler: (payload?: unknown) => void) => void;
    off?: (event: string, handler: (payload?: unknown) => void) => void;
  };
  participants?: {
    toArray?: () => RealtimeKitParticipantLike[];
    joined?: { get: (id: string) => RealtimeKitParticipantLike | undefined };
    broadcastMessage?: (type: string, payload: unknown) => void;
    on?: (event: string, handler: (message: { type?: string; payload?: { emoji?: string; peerId?: string } }) => void) => void;
    off?: (event: string, handler: (message: { type?: string; payload?: { emoji?: string; peerId?: string } }) => void) => void;
  };
  stores?: { create?: (name: string) => Promise<unknown> | unknown; stores?: { get: (name: string) => RealtimeKitStore | undefined } };
};
type ProviderElement = HTMLElement & { meeting?: MeetingLike; showSetupScreen?: boolean; mode?: string };
const DEFAULT_BOARD: BoardState = { pages: [{ id: "page-1", title: "Page 1", strokes: [] }], activePageId: "page-1" };

function localDateTimeInput(date: Date) {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}
function dateLabel(timestamp: number, timezone = "Africa/Lagos") {
  try {
    return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: timezone }).format(new Date(timestamp * 1000));
  } catch { return new Date(timestamp * 1000).toLocaleString("en-GB"); }
}
function formatDuration(seconds: number) {
  const mins = Math.max(0, Math.floor(seconds / 60));
  return mins < 60 ? mins + " min" : Math.floor(mins / 60) + " hr " + (mins % 60) + " min";
}
function jsonHeaders() { return { "Accept": "application/json", "Content-Type": "application/json" }; }
async function fetchJson(url: string, init: RequestInit = {}, timeoutMs = 15_000) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, credentials: "same-origin", cache: "no-store", signal: controller.signal });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.code === "DRIVE_NOT_CONNECTED"
      ? "Google Drive is not connected yet. Approve the Google Drive popup and retry."
      : data.error || "ClerkME could not complete that action.");
    return data;
  } catch (error) {
    if (controller.signal.aborted) throw new Error("The request took too long. Check your connection and try again.");
    throw error;
  } finally { window.clearTimeout(timer); }
}

function visibleDialogControls(dialog: HTMLElement) {
  const selector = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])';
  return Array.from(dialog.querySelectorAll<HTMLElement>(selector)).filter(element => element.getClientRects().length > 0);
}
function trapDialogTab(event: KeyboardEvent, dialog: HTMLElement | null) {
  if (event.key !== "Tab" || !dialog) return;
  const controls = visibleDialogControls(dialog);
  if (!controls.length) {
    event.preventDefault();
    dialog.focus();
    return;
  }
  const first = controls[0];
  const last = controls[controls.length - 1];
  const active = document.activeElement;
  if (event.shiftKey && (active === first || active === dialog || !dialog.contains(active))) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (active === last || active === dialog || !dialog.contains(active))) {
    event.preventDefault();
    first.focus();
  }
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timeout = window.setTimeout(() => reject(new Error(message)), timeoutMs);
    promise.then(value => { window.clearTimeout(timeout); resolve(value); }).catch(error => { window.clearTimeout(timeout); reject(error); });
  });
}
function guardBrokenVideoElements(root: HTMLElement) {
  const observers: MutationObserver[] = [];
  const observed = new WeakSet<Node>();
  const wired = new WeakSet<HTMLVideoElement>();
  const wireVideo = (video: HTMLVideoElement) => {
    if (wired.has(video)) return;
    wired.add(video);
    const hideFailedFrame = () => {
      if (!video.error) return;
      video.dataset.clerkmeVideoError = "true";
      video.style.setProperty("visibility", "hidden", "important");
      video.setAttribute("aria-hidden", "true");
    };
    const restoreRecoveredFrame = () => {
      if (video.videoWidth <= 0 || video.videoHeight <= 0) return;
      delete video.dataset.clerkmeVideoError;
      video.style.removeProperty("visibility");
      video.removeAttribute("aria-hidden");
    };
    video.addEventListener("error", hideFailedFrame);
    video.addEventListener("loadeddata", restoreRecoveredFrame);
    if (video.error) hideFailedFrame();
  };
  const inspect = (node: Node) => {
    if (node instanceof HTMLVideoElement) wireVideo(node);
    if (!(node instanceof Element || node instanceof DocumentFragment)) return;
    if (node instanceof Element && node.shadowRoot) observe(node.shadowRoot);
    node.querySelectorAll("*").forEach(element => {
      if (element instanceof HTMLVideoElement) wireVideo(element);
      if (element.shadowRoot) observe(element.shadowRoot);
    });
  };
  const observe = (target: Node) => {
    if (observed.has(target)) return;
    observed.add(target);
    const observer = new MutationObserver(records => {
      records.forEach(record => record.addedNodes.forEach(inspect));
    });
    observer.observe(target, { childList: true, subtree: true });
    observers.push(observer);
    inspect(target);
  };
  observe(root);
  return () => observers.forEach(observer => observer.disconnect());
}

function lectureMeetingStateLabel(state: string) {
  switch (state) {
    case "setup": return "READY TO JOIN";
    case "joined": return "LIVE";
    case "waiting": return "WAITING FOR LECTURER";
    case "disconnected": return "RECONNECTING";
    case "ended": return "ENDED";
    case "error": return "CONNECTION ISSUE";
    default: return "CONNECTING";
  }
}
function currentPage(board: BoardState) {
  return board.pages.find(page => page.id === board.activePageId) || board.pages[0] || { id: "page-1", title: "Page 1", strokes: [] };
}
function drawStroke(context: CanvasRenderingContext2D, stroke: Stroke, width: number, height: number) {
  if (!stroke.points.length) return;
  context.save();
  context.lineCap = "round";
  context.lineJoin = "round";
  context.lineWidth = stroke.width;
  context.strokeStyle = stroke.color;
  context.globalCompositeOperation = stroke.erase ? "destination-out" : "source-over";
  context.beginPath();
  context.moveTo(stroke.points[0][0] * width, stroke.points[0][1] * height);
  for (let i = 1; i < stroke.points.length; i++) context.lineTo(stroke.points[i][0] * width, stroke.points[i][1] * height);
  if (stroke.points.length === 1) {
    const [x, y] = stroke.points[0];
    context.lineTo(x * width + 0.1, y * height + 0.1);
  }
  context.stroke();
  context.restore();
}

export default function LectureHall({ userName, isActive = true }: { userName: string; isActive?: boolean }) {
  const [sessions, setSessions] = useState<LectureSession[]>([]);
  const [sessionSearch, setSessionSearch] = useState("");
  const [sessionStatusFilter, setSessionStatusFilter] = useState<"all" | "live" | "upcoming" | "past">("all");
  const [selectedPastLectureId, setSelectedPastLectureId] = useState("");
  const [loading, setLoading] = useState(true);
  const [canCreate, setCanCreate] = useState(false);
  const [providerReady, setProviderReady] = useState(false);
  const [driveConnected, setDriveConnected] = useState(false);
  const [driveEmail, setDriveEmail] = useState("");
  const [driveClientId, setDriveClientId] = useState("");
  const [driveAccountEmail, setDriveAccountEmail] = useState("");
  const [driveAuthReady, setDriveAuthReady] = useState(false);
  const [driveLoading, setDriveLoading] = useState(false);
  const [recordingStatus, setRecordingStatus] = useState("not_recorded");
  const [recordingUrl, setRecordingUrl] = useState("");
  const [recordingSegments, setRecordingSegments] = useState<Array<{ recordingId: string; segmentNumber: number; status: string; fileName: string; durationSeconds: number | null; watchUrl: string; downloadUrl: string }>>([]);
  const [recordingDownloadUrl, setRecordingDownloadUrl] = useState("");
  const [recordingExpiresAt, setRecordingExpiresAt] = useState<number | null>(null);
  const [recordingDriveCopyStatus, setRecordingDriveCopyStatus] = useState("not_requested");
  const [recordingDriveCopyUrl, setRecordingDriveCopyUrl] = useState("");
  const [recordingDriveCopyError, setRecordingDriveCopyError] = useState("");
  const [hostDriveSaved, setHostDriveSaved] = useState(false);
  const [hostDriveStatus, setHostDriveStatus] = useState("not_connected");
  const [hostDriveUrl, setHostDriveUrl] = useState("");
  const [hostDriveError, setHostDriveError] = useState("");
  const [recordingPlayback, setRecordingPlayback] = useState<{ title: string; url: string; downloadUrl: string; segments?: Array<{ url: string; downloadUrl: string; durationSeconds?: number | null }>; activeIndex?: number } | null>(null);
  const playbackVideoRef = useRef<HTMLVideoElement>(null);
  const playbackHistoryRef = useRef(false);
  const lectureNavigationRef = useRef(false);
  const openRecordingPlayback = useCallback((details: { title: string; url: string; downloadUrl: string; segments?: Array<{ url: string; downloadUrl: string; durationSeconds?: number | null }> }) => {
    if (!playbackHistoryRef.current) {
      const currentState = window.history.state && typeof window.history.state === "object" ? window.history.state : {};
      window.history.pushState({ ...currentState, clerkmeLecturePlayer: true }, "", window.location.href);
      playbackHistoryRef.current = true;
    }
    setRecordingPlayback({ ...details, activeIndex: 0 });
  }, []);
  const closeRecordingPlayback = useCallback(() => {
    if (playbackHistoryRef.current && window.history.state?.clerkmeLecturePlayer) {
      window.history.back();
    } else {
      playbackHistoryRef.current = false;
      setRecordingPlayback(null);
    }
  }, []);
  useEffect(() => {
    if (!recordingPlayback || (recordingPlayback.activeIndex || 0) === 0) return;
    const video = playbackVideoRef.current;
    if (video) void video.play().catch(() => undefined);
  }, [recordingPlayback?.activeIndex, recordingPlayback]);
  const [recordingFileName, setRecordingFileName] = useState("");
  const [recordingError, setRecordingError] = useState("");
  const [recordingBusy, setRecordingBusy] = useState(false);
  const recordingToolbarButtonRef = useRef<HTMLButtonElement>(null);
  const [driveCopyBusyId, setDriveCopyBusyId] = useState("");
  useEffect(() => {
    if (!recordingPlayback) return;
    const previousOverflow = document.body.style.overflow;
    const previousOverscroll = document.body.style.overscrollBehavior;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.style.overflow = "hidden";
    document.body.style.overscrollBehavior = "contain";
    const dialog = document.querySelector<HTMLElement>("[data-lecture-hall-dialog]");
    const controls = dialog ? visibleDialogControls(dialog) : [];
    (controls[0] || dialog)?.focus();
    const onPopState = () => {
      if (window.history.state?.clerkmeLecturePlayer) return;
      playbackHistoryRef.current = false;
      setRecordingPlayback(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeRecordingPlayback();
        return;
      }
      trapDialogTab(event, dialog);
    };
    window.addEventListener("popstate", onPopState);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.body.style.overscrollBehavior = previousOverscroll;
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("keydown", onKeyDown);
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [recordingPlayback, closeRecordingPlayback]);
  const [pageError, setPageError] = useState("");
  const [notice, setNotice] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const creatingRef = useRef(creating);
  creatingRef.current = creating;
  const [createTitle, setCreateTitle] = useState("");
  const [createTopic, setCreateTopic] = useState("");
  const [createDescription, setCreateDescription] = useState("");
  const [createStart, setCreateStart] = useState(() => localDateTimeInput(new Date(Date.now() + 5 * 60_000)));
  const [createDuration, setCreateDuration] = useState("60");
  const [createCapacity, setCreateCapacity] = useState("100");
  const [createVisibility, setCreateVisibility] = useState<"invite" | "public">("invite");
  const [inviteDialog, setInviteDialog] = useState(false);
  const [inviteUrl, setInviteUrl] = useState("");
  const [inviteTitle, setInviteTitle] = useState("");
  const [copyMessage, setCopyMessage] = useState("");
  const [joinBusyId, setJoinBusyId] = useState("");
  const [pendingJoin, setPendingJoin] = useState<{ id: string; title: string; role: "presenter" | "viewer" } | null>(null);
  const [joinSession, setJoinSession] = useState<JoinSession | null>(null);
  const [meetingState, setMeetingState] = useState<"loading" | "setup" | "joined" | "waiting" | "disconnected" | "ended" | "error">("loading");
  const [meetingError, setMeetingError] = useState("");
  const [meetingBusy, setMeetingBusy] = useState(false);
  const [activeTab, setActiveTab] = useState<"stage" | "notes" | "quiz" | "questions" | "people">("notes");
  const [lectureNotes, setLectureNotes] = useState("");
  const [notesSaved, setNotesSaved] = useState(true);
  const [toolsOpen, setToolsOpen] = useState(true);
  const [presentationMode, setPresentationMode] = useState<"screen" | "whiteboard">("screen");
  const [canEditBoard, setCanEditBoard] = useState(false);
  const [boardWriterIds, setBoardWriterIds] = useState<string[]>([]);
  const [boardWriterBusyId, setBoardWriterBusyId] = useState("");
  const [stageJoining, setStageJoining] = useState(false);
  const [stageJoined, setStageJoined] = useState(false);
  const [presenterVideoReady, setPresenterVideoReady] = useState(false);
  const [stageInvitedIds, setStageInvitedIds] = useState<string[]>([]);
  const [stageActionBusyId, setStageActionBusyId] = useState("");

  useEffect(() => {
    if (!joinSession?.lectureId) {
      setLectureNotes("");
      setNotesSaved(true);
      return;
    }
    const key = "clerkme:lecture-hall:notes:" + joinSession.lectureId;
    try {
      setLectureNotes(window.localStorage.getItem(key) || "");
      setNotesSaved(true);
    } catch {
      setNotesSaved(false);
    }
  }, [joinSession?.lectureId]);

  useEffect(() => {
    if (!joinSession?.lectureId) return;
    const key = "clerkme:lecture-hall:notes:" + joinSession.lectureId;
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(key, lectureNotes);
        setNotesSaved(true);
      } catch {
        setNotesSaved(false);
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [joinSession?.lectureId, lectureNotes]);
  const [board, setBoard] = useState<BoardState>(DEFAULT_BOARD);
  const [boardVersion, setBoardVersion] = useState(0);
  const [boardRevision, setBoardRevision] = useState(0);
  const [boardStatus, setBoardStatus] = useState("Saved");
  const [boardTool, setBoardTool] = useState<"pen" | "highlighter" | "eraser">("pen");
  const [boardColour, setBoardColour] = useState("#173b70");
  const [attendees, setAttendees] = useState<Attendee[]>([]);
  const [attendeesLoading, setAttendeesLoading] = useState(false);
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [quizLoading, setQuizLoading] = useState(false);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, string>>({});
  const [quizSubmitting, setQuizSubmitting] = useState(false);
  const quizSubmittingRef = useRef(quizSubmitting);
  quizSubmittingRef.current = quizSubmitting;

  const [quizCreateOpen, setQuizCreateOpen] = useState(false);
  useEffect(() => {
    if (!createOpen && !inviteDialog && !quizCreateOpen) return;
    const previousOverflow = document.body.style.overflow;
    const previousOverscroll = document.body.style.overscrollBehavior;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.style.overflow = "hidden";
    document.body.style.overscrollBehavior = "contain";
    const dialog = document.querySelector<HTMLElement>("[data-lecture-hall-dialog]");
    const controls = dialog ? visibleDialogControls(dialog) : [];
    (controls[0] || dialog)?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (quizCreateOpen && !quizSubmittingRef.current) setQuizCreateOpen(false);
        else if (inviteDialog) setInviteDialog(false);
        else if (createOpen && !creatingRef.current) setCreateOpen(false);
        return;
      }
      trapDialogTab(event, dialog);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.body.style.overscrollBehavior = previousOverscroll;
      window.removeEventListener("keydown", onKeyDown);
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [createOpen, inviteDialog, quizCreateOpen]);

  const [quizTitle, setQuizTitle] = useState("Quick knowledge check");
  const [quizPrompt, setQuizPrompt] = useState("");
  const [quizOptions, setQuizOptions] = useState(["", "", "", ""]);
  const [quizCorrect, setQuizCorrect] = useState("0");
  const [quizDuration, setQuizDuration] = useState("5");
  const [aiQuizSource, setAiQuizSource] = useState("");
  const [aiQuizFileName, setAiQuizFileName] = useState("");
  const [aiQuizFileBusy, setAiQuizFileBusy] = useState(false);
  const [aiQuizSourceNotice, setAiQuizSourceNotice] = useState("");
  const [aiQuizUnit, setAiQuizUnit] = useState("general-medicine");
  const [aiQuizBusy, setAiQuizBusy] = useState(false);
  const [questions, setQuestions] = useState<LiveQuestion[]>([]);
  const [questionDraft, setQuestionDraft] = useState("");
  const [questionBusy, setQuestionBusy] = useState(false);
  const [hostBusy, setHostBusy] = useState(false);
  const meetingMountRef = useRef<HTMLDivElement>(null);
  const aiQuizFileInputRef = useRef<HTMLInputElement>(null);
  const meetingRef = useRef<MeetingLike | null>(null);
  const presenterStageJoinRef = useRef<(() => Promise<void>) | null>(null);
  const presentationStoreRef = useRef<RealtimeKitStore | null>(null);
  const providerRef = useRef<ProviderElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const activeStrokeRef = useRef<Stroke | null>(null);
  const localBoardRevisionRef = useRef(0);

  const readAiQuizMaterial = async (file: File) => {
    if (!file || aiQuizFileBusy) return;
    setAiQuizFileBusy(true);
    setMeetingError("");
    setAiQuizSourceNotice("");
    try {
      const extracted = await extractStudyFile(file);
      const source = extracted.text.trim();
      if (source.length < 250) {
        throw new Error("This material contains fewer than 250 readable characters. Choose a fuller document or paste additional lecture notes.");
      }
      const sourceLimit = 42_000;
      setAiQuizSource(source.slice(0, sourceLimit));
      setAiQuizFileName(extracted.name);
      setAiQuizSourceNotice(source.length > sourceLimit
        ? extracted.name + " has been read. The question writer will use the first 42,000 characters; split a longer document into smaller sections for more precise coverage."
        : extracted.name + " is ready. " + source.length.toLocaleString() + " characters of source text have been extracted.");
    } catch (error) {
      setAiQuizFileName("");
      setAiQuizSourceNotice("");
      setMeetingError(error instanceof Error ? error.message : "ClerkMe could not read this teaching material.");
    } finally {
      setAiQuizFileBusy(false);
    }
  };

  const changePresentationMode = async (mode: "screen" | "whiteboard") => {
    if (joinSession?.role !== "presenter") return;
    setPresentationMode(mode);
    const store = presentationStoreRef.current;
    if (store) {
      try { await Promise.resolve(store.set("mode", mode, true, true)); }
      catch (error) { console.warn("[ClerkME Lecture Hall] Presentation mode could not sync.", error); }
    }
  };

  const findRtkParticipant = (appUserId: string) => {
    const participants = meetingRef.current?.participants?.toArray?.() || [];
    return participants.find(participant =>
      participant.userId === appUserId ||
      participant.customParticipantId === appUserId ||
      participant.custom_participant_id === appUserId ||
      participant.id === appUserId
    );
  };

  const inviteStudentToStage = async (appUserId: string) => {
    if (!appUserId || joinSession?.role !== "presenter" || stageActionBusyId) return;
    const participant = findRtkParticipant(appUserId);
    const userId = String(participant?.userId || appUserId);
    const stage = meetingRef.current?.stage;
    if (!stage?.grantAccess) {
      setMeetingError("The lecturer's stage invitation control is unavailable. Please retry.");
      return;
    }
    setStageActionBusyId(appUserId);
    try {
      await Promise.resolve(stage.grantAccess([userId]));
      setStageInvitedIds(current => current.includes(appUserId) ? current : [...current, appUserId]);
      setNotice("Speaking and camera access invited for the selected student. They can join the stage and control their own devices.");
    } catch (error) {
      console.error("[ClerkME Lecture Hall] Student stage invitation failed.", error);
      setMeetingError("The student could not be invited to speak. Please try again.");
    } finally {
      setStageActionBusyId("");
    }
  };

  const removeStudentFromStage = async (appUserId: string) => {
    if (!appUserId || joinSession?.role !== "presenter" || stageActionBusyId) return;
    const participant = findRtkParticipant(appUserId);
    const userId = String(participant?.userId || appUserId);
    const stage = meetingRef.current?.stage;
    if (!stage?.kick) {
      setMeetingError("The lecturer's stage moderation control is unavailable. Please retry.");
      return;
    }
    setStageActionBusyId(appUserId);
    try {
      await Promise.resolve(stage.kick([userId]));
      setStageInvitedIds(current => current.filter(id => id !== appUserId));
      setNotice("The student has been removed from the speaking stage.");
    } catch (error) {
      console.error("[ClerkME Lecture Hall] Could not remove student from stage.", error);
      setMeetingError("The student could not be removed from the speaking stage.");
    } finally {
      setStageActionBusyId("");
    }
  };

  const joinStageDirectly = async () => {
    if (joinSession?.role !== "viewer" || stageJoining) return;
    const stage = meetingRef.current?.stage;
    if (stageJoined ? !stage?.leave : !stage?.join) {
      setMeetingError("The speaking stage is unavailable right now. Please try again.");
      return;
    }
    setStageJoining(true);
    setMeetingError("");
    try {
      await Promise.resolve(stageJoined ? stage?.leave?.() : stage?.join?.());
      setStageJoined(!stageJoined);
      setNotice(stageJoined
        ? "You have left the speaking stage. You can still follow the lecture."
        : "You are on the stage. You can turn your microphone and camera on or off using the controls.");
    } catch (error) {
      console.warn("[ClerkME Lecture Hall] Student stage action failed.", error);
      setMeetingError("You could not update your speaking-stage access. Please try again.");
    } finally {
      setStageJoining(false);
    }
  };

  const toggleBoardWriter = async (userId: string, allow: boolean) => {
    if (!joinSession || joinSession.role !== "presenter" || !userId || boardWriterBusyId) return;
    setBoardWriterBusyId(userId);
    try {
      await fetchJson("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId) + "/board", {
        method: "POST", headers: jsonHeaders(), body: JSON.stringify({ action: allow ? "grant" : "revoke", userId })
      });
      setBoardWriterIds(current => allow ? (current.includes(userId) ? current : [...current, userId]) : current.filter(id => id !== userId));
      setNotice(allow ? "Whiteboard writing access granted." : "Whiteboard writing access removed.");
    } catch (error) {
      setMeetingError(error instanceof Error ? error.message : "Whiteboard access could not be updated.");
    } finally { setBoardWriterBusyId(""); }
  };

  const loadSessions = useCallback(async () => {
    setLoading(true);
    setPageError("");
    try {
      const data = await fetchJson("/api/lecture-hall");
      setSessions(Array.isArray(data.sessions) ? data.sessions as LectureSession[] : []);
      setCanCreate(Boolean(data.canCreate));
      setProviderReady(Boolean(data.providerReady));
    } catch (error) { setPageError(error instanceof Error ? error.message : "Your lectures could not be loaded."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void loadSessions(); }, [loadSessions]);

  // Warm the meeting engine while the user browses the lecture list. This moves
  // CDN downloads and custom-element registration out of the critical Join path.
  useEffect(() => {
    if (!isActive || !providerReady || joinSession || pendingJoin) return;
    const timer = window.setTimeout(() => {
      void loadRealtimeKit().catch(error => {
        console.warn("[ClerkME Lecture Hall] Background meeting preload did not complete.", error);
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [isActive, providerReady, joinSession, pendingJoin]);

  const refreshSessionsSilently = useCallback(async () => {
    if (!isActive || joinSession || document.visibilityState !== "visible") return;
    try {
      const data = await fetchJson("/api/lecture-hall");
      setSessions(Array.isArray(data.sessions) ? data.sessions as LectureSession[] : []);
      setCanCreate(Boolean(data.canCreate));
      setProviderReady(Boolean(data.providerReady));
    } catch {
      // Keep the last known list visible during a temporary network failure.
    }
  }, [isActive, joinSession]);
  const sessionListVisibleRef = useRef(isActive && !joinSession);
  useEffect(() => {
    const listVisible = isActive && !joinSession;
    if (listVisible && !sessionListVisibleRef.current) void refreshSessionsSilently();
    sessionListVisibleRef.current = listVisible;
    if (!listVisible) return;
    const refreshWhenVisible = () => { void refreshSessionsSilently(); };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") refreshWhenVisible();
    };
    const interval = window.setInterval(refreshWhenVisible, 20_000);
    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [isActive, joinSession, refreshSessionsSilently]);

  const loadDriveStatus = useCallback(async () => {
    setDriveLoading(true);
    try {
      const data = await fetchJson("/api/google-drive/status");
      setDriveConnected(Boolean(data.connected));
      setDriveEmail(typeof data.email === "string" ? data.email : "");
      setDriveClientId(typeof data.clientId === "string" ? data.clientId : "");
      setDriveAccountEmail(typeof data.accountEmail === "string" ? data.accountEmail : "");
    } catch {
      // A status request can fail while the user is offline. Keep the last
      // confirmed connection so transient errors do not trigger needless reauthorisation.
    } finally {
      setDriveLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void loadGoogleIdentityServices().then(() => {
      if (active) setDriveAuthReady(true);
    }).catch(() => {
      if (active) setDriveAuthReady(false);
    });
    return () => { active = false; };
  }, []);

  const beginGoogleDriveAuthorisation = () => {
    if (driveConnected) return null;
    if (!driveClientId) throw new Error("Google Drive configuration is still loading. Please try again in a moment.");
    if (!driveAuthReady) throw new Error("Google's secure authorisation window is still loading. Please try again in a moment.");
    return authoriseGoogleDrive(driveClientId, driveAccountEmail);
  };

  // Lecture Hall and Study Rooms share one host-owned Drive connection.
  // Refresh whenever this persistent workspace becomes active so a Drive
  // connection made from Study Rooms is picked up without reconnecting.
  useEffect(() => {
    if (isActive) void loadDriveStatus();
  }, [isActive, loadDriveStatus]);

  useEffect(() => {
    const url = new URL(window.location.href);
    const result = url.searchParams.get("drive");
    if (!result) return;
    setNotice(
      result === "connected" ? "Google Drive is connected for both Study Rooms and Lecture Hall. Recordings will use the same ClerkME Lecture Recordings folder."
        : result === "reauthorise" ? "Google did not return ongoing recording permission. Re-authorise ClerkME's recording storage access once, then retry."
        : result === "expired" ? "The Google Drive connection attempt expired. Please try again."
        : "Recording storage could not be enabled. Please try again."
    );
    url.searchParams.delete("drive");
    window.history.replaceState({}, "", url.pathname + url.search + url.hash);
  }, []);

  useEffect(() => {
    if (!joinSession) {
      setRecordingStatus("not_recorded");
      setRecordingUrl("");
      setRecordingSegments([]);
      setRecordingDownloadUrl("");
      setRecordingExpiresAt(null);
      setRecordingDriveCopyStatus("not_requested");
      setRecordingDriveCopyUrl("");
      setRecordingDriveCopyError("");
      setHostDriveSaved(false);
      setHostDriveStatus("not_connected");
      setHostDriveUrl("");
      setHostDriveError("");
      setRecordingFileName("");
      setRecordingError("");
      return;
    }
    let active = true;
    const refresh = async () => {
      try {
        const data = await fetchJson("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId) + "/recording");
        if (!active) return;
        const recording = data.recording || {};
        setRecordingStatus(typeof recording.status === "string" ? recording.status : "not_recorded");
        setRecordingUrl(typeof recording.watchUrl === "string" ? recording.watchUrl : "");
        setRecordingSegments(Array.isArray(recording.segments) ? recording.segments.filter((segment: any) => segment && typeof segment.watchUrl === "string" && segment.watchUrl).map((segment: any) => ({
          recordingId: String(segment.recordingId || ""), segmentNumber: Number(segment.segmentNumber) || 0,
          status: String(segment.status || "ready"), fileName: String(segment.fileName || ""),
          durationSeconds: typeof segment.durationSeconds === "number" ? segment.durationSeconds : null,
          watchUrl: String(segment.watchUrl), downloadUrl: String(segment.downloadUrl || "")
        })) : []);
        setRecordingDownloadUrl(typeof recording.downloadUrl === "string" ? recording.downloadUrl : "");
        setRecordingExpiresAt(typeof recording.expiresAt === "number" ? recording.expiresAt : null);
        setRecordingDriveCopyStatus(typeof recording.driveCopyStatus === "string" ? recording.driveCopyStatus : "not_requested");
        setRecordingDriveCopyUrl(typeof recording.driveCopyUrl === "string" ? recording.driveCopyUrl : "");
        const nextDriveCopyError = typeof recording.driveCopyError === "string" ? recording.driveCopyError : "";
        setRecordingDriveCopyError(nextDriveCopyError);
         setHostDriveSaved(Boolean(recording.hostDriveSaved));
         setHostDriveStatus(typeof recording.hostDriveStatus === "string" ? recording.hostDriveStatus : "not_connected");
         setHostDriveUrl(typeof recording.hostDriveUrl === "string" ? recording.hostDriveUrl : "");
         setHostDriveError(typeof recording.hostDriveError === "string" ? recording.hostDriveError : "");
        if (/authorisation has expired or was revoked/i.test(nextDriveCopyError)) {
          setDriveConnected(false);
        }
        setRecordingFileName(typeof recording.fileName === "string" ? recording.fileName : "");
        setRecordingError(typeof recording.error === "string" ? recording.error : "");
      } catch {
        if (active) setRecordingError("Recording status could not be refreshed.");
      }
    };
    void refresh();
    const interval = window.setInterval(() => void refresh(), 8000);
    return () => { active = false; window.clearInterval(interval); };
  }, [joinSession]);

  const watchLectureRecording = async (lectureId: string, title: string) => {
    try {
      const data = await fetchJson("/api/lecture-hall/" + encodeURIComponent(lectureId) + "/recording");
      const recording = data.recording || {};
      const segments = Array.isArray(recording.segments) ? recording.segments.filter((segment: any) => segment && typeof segment.watchUrl === "string" && segment.watchUrl).map((segment: any) => ({
        url: String(segment.watchUrl), downloadUrl: String(segment.downloadUrl || ""),
        durationSeconds: typeof segment.durationSeconds === "number" ? segment.durationSeconds : null
      })) : [];
      const url = segments[0]?.url || (typeof recording.watchUrl === "string" ? recording.watchUrl : "");
      if (!url) throw new Error("This recording is still being saved. Please try again shortly.");
      openRecordingPlayback({ title, url, downloadUrl: segments[0]?.downloadUrl || String(recording.downloadUrl || ""), segments });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The recording could not be opened.");
    }
  };

  const connectHostGoogleDrive = async () => {
    if (joinSession?.role !== "presenter") return;
    setDriveLoading(true);
    try {
      const authorisation = beginGoogleDriveAuthorisation();
      if (authorisation) {
        const connected = await authorisation;
        setDriveConnected(true);
        setDriveEmail(connected.email);
      }
      await loadDriveStatus();
      setNotice("The lecturer's Google Drive is connected. Finished lectures will be copied there after the presenter explicitly starts and stops a recording.");
    } catch (error) {
      setRecordingError(error instanceof Error ? error.message : "The host's Google Drive could not be connected.");
    } finally {
      setDriveLoading(false);
    }
  };

  const setLectureRecording = async (action: "start" | "stop" | "save-to-drive") => {

    if (!joinSession || (joinSession.role !== "presenter" && action !== "save-to-drive") || recordingBusy) return;
    if (action === "start" && !(await showClerkMeConfirm("Start recording this lecture? Please confirm that all participants have been informed and have had the opportunity to object. Recording starts only after the presenter presses Record and confirms; joining the lecture never starts it. ClerkMe will create a private playback copy first. If the lecturer has connected Google Drive, ClerkMe automatically saves the finished recording to the lecturer's Drive. Students who joined can watch in ClerkMe without connecting their own Drive. If Drive is not connected, the ClerkMe copy is kept for seven days so the lecturer can connect and save it."))) return;
    setRecordingBusy(true);
    setRecordingError("");
    try {
      // requestCode() is invoked immediately from this click handler, so the
      // browser can open Google's small consent popup without leaving ClerkMe.
      const driveAuthorisation = action === "save-to-drive" ? beginGoogleDriveAuthorisation() : null;
      if (driveAuthorisation) {
        const connected = await driveAuthorisation;
        setDriveConnected(true);
        setDriveEmail(connected.email);
        setNotice("Google Drive is connected. ClerkMe can now save your recording copy.");
      }
      const data = await fetchJson("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId) + "/recording", {
        method: "POST",
        headers: jsonHeaders(),
        body: JSON.stringify({ action })
      }, 30_000);
      if (action === "save-to-drive") {
        setRecordingDriveCopyStatus(data.status || "queued");
        if (typeof data.driveCopyUrl === "string") setRecordingDriveCopyUrl(data.driveCopyUrl);
      } else {
        setRecordingStatus(typeof data.status === "string" ? data.status : (action === "start" ? "recording" : "uploading"));
      }
      const refreshed = await fetchJson("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId) + "/recording");
      const recording = refreshed.recording || {};
      setRecordingStatus(typeof recording.status === "string" ? recording.status : "not_recorded");
        setRecordingUrl(typeof recording.watchUrl === "string" ? recording.watchUrl : "");
      setRecordingSegments(Array.isArray(recording.segments) ? recording.segments.filter((segment: any) => segment && typeof segment.watchUrl === "string" && segment.watchUrl).map((segment: any) => ({
        recordingId: String(segment.recordingId || ""), segmentNumber: Number(segment.segmentNumber) || 0,
        status: String(segment.status || "ready"), fileName: String(segment.fileName || ""),
        durationSeconds: typeof segment.durationSeconds === "number" ? segment.durationSeconds : null,
        watchUrl: String(segment.watchUrl), downloadUrl: String(segment.downloadUrl || "")
      })) : []);
      setRecordingDownloadUrl(typeof recording.downloadUrl === "string" ? recording.downloadUrl : "");
      setRecordingExpiresAt(typeof recording.expiresAt === "number" ? recording.expiresAt : null);
      setRecordingDriveCopyStatus(typeof recording.driveCopyStatus === "string" ? recording.driveCopyStatus : "not_requested");
      setRecordingDriveCopyUrl(typeof recording.driveCopyUrl === "string" ? recording.driveCopyUrl : "");
      setRecordingDriveCopyError(typeof recording.driveCopyError === "string" ? recording.driveCopyError : "");
      setRecordingFileName(typeof recording.fileName === "string" ? recording.fileName : "");
      setRecordingError(typeof recording.error === "string" ? recording.error : "");
      setNotice(action === "start"
        ? "Lecture recording has started."
        : action === "stop"
          ? "Recording stopped. ClerkMe is saving it to private temporary storage. It will be available to joined students for seven days."
          : data.status === "completed"
            ? "A permanent copy is already available in your Google Drive."
            : "Your Google Drive copy has been queued. It will appear here when the transfer finishes.");
    } catch (error) {
      setRecordingError(error instanceof Error ? error.message : "The recording action could not be completed.");
    } finally {
      setRecordingBusy(false);
    }
  };

  useEffect(() => {
    const button = recordingToolbarButtonRef.current;
    if (!joinSession || joinSession.role !== "presenter" || !button) return;
    const active = recordingStatus === "recording";
    const pending = recordingStatus === "uploading" || recordingStatus === "sharing";
    button.disabled = recordingBusy || pending || (recordingStatus === "ready" && !active) || meetingState !== "joined";
    button.dataset.recordingActive = String(active);
    button.classList.toggle("is-recording", active);
    button.setAttribute("aria-pressed", String(active));
    button.setAttribute("aria-label",
      recordingBusy ? "Updating lecture recording" :
      pending ? "Saving lecture recording" :
      active ? "Stop lecture recording" : "Start lecture recording"
    );
    button.title = active ? "Stop recording" : "Start recording after informing participants";
    const label = button.parentElement?.querySelector<HTMLElement>("[data-lecture-record-label]");
    if (label) label.textContent = recordingBusy ? "Updating…" : pending ? "Saving…" : active ? "Stop" : "Record";
  }, [joinSession, meetingState, recordingStatus, recordingBusy]);

  const saveLectureRecordingToDrive = async (lectureId: string) => {
    if (!lectureId || driveCopyBusyId) return;
    setDriveCopyBusyId(lectureId);
    try {
      const driveAuthorisation = beginGoogleDriveAuthorisation();
      if (driveAuthorisation) {
        const connected = await driveAuthorisation;
        setDriveConnected(true);
        setDriveEmail(connected.email);
      }
      const data = await fetchJson("/api/lecture-hall/" + encodeURIComponent(lectureId) + "/recording", {
        method: "POST",
        headers: jsonHeaders(),
        body: JSON.stringify({ action: "save-to-drive" })
      }, 30_000);
      setSessions(current => current.map(session => session.id === lectureId ? {
        ...session,
        recording_drive_copy_status: data.status || "queued",
        recording_drive_copy_url: data.driveCopyUrl || session.recording_drive_copy_url || null
      } : session));
      setNotice(data.status === "completed" ? "A permanent copy is already available in your Google Drive." : "Your Drive copy has been queued. It will appear here when the transfer finishes.");
    } catch (error) {
      setPageError(error instanceof Error ? error.message : "The recording could not be copied to Google Drive.");
    } finally {
      setDriveCopyBusyId("");
    }
  };

  useEffect(() => {
    if (!isActive || joinSession) return;
    const url = new URL(window.location.href);
    const lectureId = url.searchParams.get("lecture");
    if (!lectureId) return;
    const invite = url.searchParams.get("invite") || "";
    url.searchParams.delete("open");
    url.searchParams.delete("lecture");
    url.searchParams.delete("invite");
    window.history.replaceState({}, "", url.pathname + url.search + url.hash);
    void joinLecture(lectureId, invite);
    // joinLecture is stable for the current mounted component.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActive, joinSession]);

  const showInvite = (title: string, url: string) => {
    setInviteTitle(title);
    setInviteUrl(url);
    setCopyMessage("");
    setInviteDialog(true);
  };

  const createLecture = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (creating) return;
    setCreating(true); setPageError(""); setNotice("");
    try {
      const data = await fetchJson("/api/lecture-hall", {
        method: "POST", headers: jsonHeaders(),
        body: JSON.stringify({
          title: createTitle, topic: createTopic, description: createDescription,
          startsAt: new Date(createStart).toISOString(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Africa/Lagos",
          durationMinutes: Number(createDuration), maxParticipants: Number(createCapacity), visibility: createVisibility
        })
      }, 25_000);
      setCreateOpen(false);
      setCreateTitle(""); setCreateTopic(""); setCreateDescription("");
      setNotice("Your lecture is ready. Share the invitation link with the class.");
      showInvite(data.session?.title || "ClerkME lecture", data.inviteUrl || "");
      await loadSessions();
    } catch (error) { setPageError(error instanceof Error ? error.message : "The lecture could not be created."); }
    finally { setCreating(false); }
  };

  async function joinLecture(lectureId: string, inviteToken = "") {
    if (!lectureId || joinBusyId || pendingJoin) return;
    const selected = sessions.find(item => item.id === lectureId);
    const role = selected?.member_role === "presenter" ? "presenter" : "viewer";
    setJoinBusyId(lectureId);
    setToolsOpen(true);
    setActiveTab("notes");
    setPendingJoin({ id: lectureId, title: selected?.title || "ClerkME Lecture", role });
    setPageError(""); setMeetingError(""); setNotice("");
    setMeetingBusy(true); setMeetingState("loading");
    try {
      const data = await fetchJson("/api/lecture-hall/" + encodeURIComponent(lectureId) + "/join", {
        method: "POST", headers: jsonHeaders(), body: JSON.stringify(inviteToken ? { inviteToken } : {})
      }, 25_000);
      setJoinSession({
        authToken: data.authToken, meetingId: data.meetingId, title: data.title || selected?.title || "ClerkME Lecture",
        role: data.role === "presenter" ? "presenter" : "viewer", lectureId, expiresAt: Number(data.expiresAt) || Date.now() + 60 * 60_000
      });
      setPendingJoin(null);
      setActiveTab("stage");
      // Do not wait for a second full session-list request before opening the room.
      // The list refreshes when the user returns to the Lecture Hall.
    } catch (error) {
      setPendingJoin(null);
      setMeetingBusy(false);
      setMeetingState("loading");
      setPageError(error instanceof Error ? error.message : "ClerkME could not join this lecture.");
    } finally { setJoinBusyId(""); }
  }

  const renewInvite = async (session: LectureSession) => {
    try {
      const data = await fetchJson("/api/lecture-hall/" + encodeURIComponent(session.id) + "/invite", {
        method: "POST", headers: jsonHeaders(), body: "{}"
      });
      showInvite(data.title || session.title, data.inviteUrl || "");
    } catch (error) { setPageError(error instanceof Error ? error.message : "The invitation link could not be created."); }
  };

  const leaveLecture = useCallback(async () => {
    const active = joinSession;
    const meeting = meetingRef.current;
    meetingRef.current = null;
    try { await meeting?.leave?.(); } catch {}
    if (active) {
      try {
        await fetch("/api/lecture-hall/" + encodeURIComponent(active.lectureId) + "/leave", {
          method: "POST", credentials: "same-origin", keepalive: true, headers: { "Accept": "application/json" }
        });
      } catch {}
    }
    setJoinSession(null); setMeetingState("loading"); setMeetingError(""); setMeetingBusy(false);
    setPresentationMode("screen"); setCanEditBoard(false); setBoardWriterIds([]); setStageJoining(false); setStageJoined(false); setPresenterVideoReady(false); setStageInvitedIds([]); setStageActionBusyId("");
    providerRef.current = null;
    meetingMountRef.current?.replaceChildren();
    await loadSessions();
  }, [joinSession, loadSessions]);

  const backToLectureHall = useCallback(() => {
    if (lectureNavigationRef.current && window.history.state?.clerkmeLectureId === joinSession?.lectureId) {
      window.history.back();
    } else {
      void leaveLecture();
    }
  }, [joinSession, leaveLecture]);

  useEffect(() => {
    if (!joinSession) return;
    const currentState = window.history.state && typeof window.history.state === "object" ? window.history.state : {};
    window.history.pushState({ ...currentState, clerkmeLectureId: joinSession.lectureId }, "", window.location.href);
    lectureNavigationRef.current = true;
    const onPopState = () => {
      if (window.history.state?.clerkmeLectureId === joinSession.lectureId) return;
      lectureNavigationRef.current = false;
      void leaveLecture();
    };
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("popstate", onPopState);
      if (lectureNavigationRef.current && window.history.state?.clerkmeLectureId === joinSession.lectureId) {
        const nextState = { ...(window.history.state || {}) };
        delete nextState.clerkmeLectureId;
        window.history.replaceState(nextState, "", window.location.href);
      }
      lectureNavigationRef.current = false;
    };
  }, [joinSession, leaveLecture]);


  useEffect(() => {
    if (!joinSession || !meetingMountRef.current) return;
    let cancelled = false;
    let meeting: MeetingLike | null = null;
    let provider: ProviderElement | null = null;
    let content: HTMLDivElement | null = null;
    let setupButton: HTMLButtonElement | null = null;
    let setupBusy = false;
    let renderedState: "setup" | "waiting" | "joined" | "ended" | "" = "";
    let roomJoinedHandler: ((payload?: { state?: string }) => void) | null = null;
    let roomLeftHandler: ((payload?: { state?: string }) => void) | null = null;
    let stateHandler: ((event: Event) => void) | null = null;
    let socketHandler: ((payload: { state?: string }) => void) | null = null;
    let moreMenuCleanup: (() => void) | null = null;
    let fullscreenCleanup: (() => void) | null = null;
    let videoGuardCleanup: (() => void) | null = null;
    let stageGridCleanup: (() => void) | null = null;
    let presentationStoreHandler: (() => void) | null = null;
    let stageStatusUpdateHandler: ((payload?: unknown) => void) | null = null;
    let stageInviteAcceptedHandler: ((payload?: unknown) => void) | null = null;
    let clientErrorHandler: ((event: Event) => void) | null = null;
    let presenterStageJoinPromise: Promise<void> | null = null;

    const updateSetupStatus = (message: string) => {
      // The pre-join action lives outside the RealtimeKit provider so it
      // remains visible even if the provider fails to render its light DOM.
      const status = meetingMountRef.current?.querySelector(".lecture-hall-prejoin-overlay [data-lecture-setup-status]");
      if (status) status.textContent = message;
    };
    const updateSetupError = (message: string) => {
      const status = content?.querySelector("[data-lecture-setup-status]");
      if (status) status.textContent = message ? friendlyMeetingError(message, "join") : "";
    };

    // Keep the setup screen responsive even when RealtimeKit's optional
    // display-name update is slow. The Study Room deliberately treats this
    // as best-effort so it cannot prevent meeting.join() from running.
    const getSocketConnectionState = () => {
      const meta = meeting?.meta;
      const socketState = meta?.socketState;
      const currentState = typeof socketState === "string" ? socketState : socketState?.state;
      const alternateState = meta?.socketConnectionState;
      return String(
        currentState
        || (typeof alternateState === "string" ? alternateState : alternateState?.state)
        || "connecting"
      ).toLowerCase();
    };

    // Webinar presenters join the meeting first, then explicitly join the
    // speaking stage. Without this second step they can appear connected while
    // publishing no camera or microphone feed to the audience.
    const ensurePresenterOnStage = (): Promise<void> => {
      if (joinSession.role !== "presenter") return Promise.resolve();
      if (!meeting?.stage) {
        setMeetingError("The lecture connected, but its speaking stage is unavailable. Please reconnect.");
        setPresenterVideoReady(false);
        return Promise.resolve();
      }
      if (presenterStageJoinPromise) return presenterStageJoinPromise;

      const stage = meeting.stage;
      const status = String(stage.status || stage.stageStatus || "").toUpperCase();
      const joinStage = status === "ON_STAGE"
        ? Promise.resolve()
        : typeof stage.join === "function"
          ? Promise.resolve(stage.join())
          : Promise.reject(new Error("The webinar stage does not expose a join action."));

      setStageJoining(true);
      setPresenterVideoReady(false);
      presenterStageJoinPromise = withTimeout(
        joinStage,
        25_000,
        "The lecture connected, but the camera stage did not finish opening."
      ).then(async () => {
        setStageJoined(true);
        // Webinar stage access and camera publication are separate controls.
        // Start the lecturer's camera after the user explicitly enters the
        // lecture; keep the microphone muted until they enable it themselves.
        if (!meeting?.self?.videoEnabled) {
          if (typeof meeting?.self?.enableVideo !== "function") {
            throw new Error("The camera control is unavailable in this browser.");
          }
          await withTimeout(
            Promise.resolve(meeting.self.enableVideo()),
            15_000,
            "The camera did not start. Check your browser's camera permission."
          );
        }
        // A resolved enableVideo() call is the authoritative success signal;
        // the videoEnabled snapshot can update one event-loop tick later.
        setPresenterVideoReady(true);
        setMeetingError("");
      }).catch(error => {
        console.warn("[ClerkME Lecture Hall] Presenter stage or camera could not initialise.", error);
        setPresenterVideoReady(false);
        setMeetingError(friendlyMeetingError(error, "join") || "Your lecture is open, but your camera has not started. Check camera permission and select Connect camera to retry.");
      }).finally(() => {
        setStageJoining(false);
        presenterStageJoinPromise = null;
      });
      return presenterStageJoinPromise;
    };
    presenterStageJoinRef.current = ensurePresenterOnStage;
    const renderSetup = () => {
      const mount = meetingMountRef.current;
      if (!content || !meeting || !mount) return;
      if (renderedState === "setup" && mount.querySelector(".lecture-hall-prejoin-overlay")) return;
      renderedState = "setup";
      mount.querySelector(".lecture-hall-prejoin-overlay")?.remove();
      // Keep the RealtimeKit provider's content clear while the independent
      // ClerkMe entry overlay sits above it as a sibling in the mount.
      content.replaceChildren();

      // Keep the entry action independent of RealtimeKit's setup-screen
      // component. In a webinar, the participant first joins the room, then
      // the presenter joins the stage and enables the camera. A device preview
      // must never block the signalling/session join.
      const wrap = document.createElement("section");
      wrap.className = "lecture-hall-device-setup lecture-hall-prejoin-overlay";
      const copy = document.createElement("div");
      copy.className = "lecture-hall-setup-copy";
      const eyebrow = document.createElement("span");
      eyebrow.textContent = "VIRTUAL LECTURE HALL";
      const heading = document.createElement("h2");
      heading.textContent = joinSession.role === "presenter" ? "Your lecture room is ready" : "Your class is ready";
      const description = document.createElement("p");
      description.textContent = joinSession.role === "presenter"
        ? "Enter the room first. ClerkMe will then connect you to the lecturer stage and request camera access. Your microphone stays muted until you turn it on."
        : "Enter as a viewer. You can watch the lecturer, use class tools and join the speaking stage when you need to contribute.";
      copy.append(eyebrow, heading, description);

      const status = document.createElement("div");
      status.dataset.lectureSetupStatus = "true";
      status.className = "lecture-hall-setup-status";
      status.setAttribute("role", "status");
      status.setAttribute("aria-live", "polite");
      status.textContent = "Preparing the secure lecture connection…";

      setupButton = document.createElement("button");
      setupButton.type = "button";
      setupButton.className = "lecture-hall-join-button";
      setupButton.textContent = joinSession.role === "presenter" ? "Start lecture" : "Join lecture";
      setupButton.setAttribute("aria-label", joinSession.role === "presenter" ? "Start lecture" : "Join lecture");
      setupButton.addEventListener("click", async () => {
        const joinButton = setupButton;
        if (!meeting || !joinButton || setupBusy || meeting.self?.roomJoined) return;
        setupBusy = true;
        joinButton.disabled = true;
        joinButton.textContent = "Joining lecture…";
        updateSetupStatus("Connecting to the live classroom. Please keep this window open.");

        const displayName = meeting.self?.name?.trim() || userName.trim() || "ClerkME student";
        try {
          // A display-name failure must never block the room join.
          try {
            const nameUpdate = meeting.self?.setName?.(displayName);
            if (nameUpdate && typeof (nameUpdate as Promise<unknown>).then === "function") {
              void Promise.resolve(nameUpdate).catch(nameError => {
                console.warn("[ClerkME Lecture Hall] Display name could not be updated before joining.", nameError);
              });
            }
          } catch (nameError) {
            console.warn("[ClerkME Lecture Hall] Display name could not be updated before joining.", nameError);
          }

          if (typeof meeting.join !== "function") {
            throw new Error("The meeting service did not provide a join action.");
          }
          await withTimeout(
            Promise.resolve(meeting.join()),
            30_000,
            "RealtimeKit did not confirm entry within 30 seconds. Connection state: " + getSocketConnectionState() + "."
          );

          const state = String(meeting.self?.roomState || "").toLowerCase();
          if (meeting.self?.roomJoined || state === "joined") {
            renderJoined();
            setMeetingState("joined");
            setMeetingBusy(false);
            setMeetingError("");
          } else if (state === "waitlisted" || state === "waiting") {
            renderWaiting();
            setMeetingState("waiting");
            setMeetingBusy(false);
          } else {
            throw new Error(
              "RealtimeKit returned from join without confirming room entry. Room state: "
              + (state || "not reported") + "; connection state: " + getSocketConnectionState() + "."
            );
          }
        } catch (error) {
          const info = error && typeof error === "object" ? error as Record<string, unknown> : {};
          const code = String(info.code || info.errorCode || "");
          const raw = error instanceof Error ? error.message : String(info.message || info.reason || error || "Unknown join error.");
          const safeMessage = friendlyMeetingError(raw + (code ? " (code " + code + ")" : ""), "join");
          const diagnostic = " Room state: " + String(meeting.self?.roomState || "not reported")
            + "; connection: " + getSocketConnectionState() + ".";
          console.error("[ClerkME Lecture Hall] Explicit join request failed.", {
            roomState: meeting.self?.roomState || "unknown",
            socketState: getSocketConnectionState(),
            code,
            detail: raw
          });
          updateSetupStatus("Could not enter the lecture: " + safeMessage + diagnostic);
          if (!cancelled && renderedState === "setup" && setupButton) {
            setupButton.disabled = false;
            setupButton.textContent = "Try joining again";
          }
        } finally {
          setupBusy = false;
        }
      });

      const setupActions = document.createElement("div");
      setupActions.className = "lecture-hall-setup-actions";
      setupActions.append(status, setupButton);
      wrap.append(copy, setupActions);
      mount.append(wrap);
      updateSetupStatus(
        getSocketConnectionState() === "connected"
          ? "Secure connection ready. Select " + (joinSession.role === "presenter" ? "Start lecture" : "Join lecture") + " to enter."
          : "Connecting to the secure lecture service… (" + getSocketConnectionState() + ")"
      );
    };
    const renderWaiting = () => {
      if (!content || renderedState === "waiting") return;
      meetingMountRef.current?.querySelector(".lecture-hall-prejoin-overlay")?.remove();
      renderedState = "waiting";
      content.innerHTML = '<section class="lecture-hall-state-card"><span class="lecture-hall-state-icon">◷</span><h2>Waiting for the lecturer</h2><p>Your request has been received. The lecturer will admit you when the stage is ready.</p></section>';
    };
    const renderEnded = () => {
      if (!content || renderedState === "ended") return;
      meetingMountRef.current?.querySelector(".lecture-hall-prejoin-overlay")?.remove();
      renderedState = "ended";
      content.innerHTML = '<section class="lecture-hall-state-card"><span class="lecture-hall-state-icon">✓</span><h2>This lecture has ended</h2><p>You can return to the Lecture Hall to review other sessions.</p></section>';
    };
    const renderJoined = () => {
      if (!content || !provider || renderedState === "joined") return;
      meetingMountRef.current?.querySelector(".lecture-hall-prejoin-overlay")?.remove();
      renderedState = "joined";
      const initPresentationStore = async () => {
        if (!meeting?.stores?.create || presentationStoreRef.current) return;
        try {
          const created = await Promise.resolve(meeting.stores.create("clerkmeLecturePresentation"));
          const createdStore = created && typeof created === "object" && "get" in created ? created as RealtimeKitStore : undefined;
          const store = createdStore || meeting.stores?.stores?.get("clerkmeLecturePresentation");
          if (!store) return;
          presentationStoreRef.current = store;
          presentationStoreHandler = () => {
            const mode = store.get("mode");
            setPresentationMode(mode === "whiteboard" ? "whiteboard" : "screen");
          };
          store.subscribe("mode", presentationStoreHandler);
          presentationStoreHandler();
          const savedMode = store.get("mode");
          if (joinSession.role === "presenter" && savedMode !== "screen" && savedMode !== "whiteboard") {
            await Promise.resolve(store.set("mode", "screen", true, true));
          }
        } catch (error) {
          console.warn("[ClerkME Lecture Hall] Shared presentation mode could not initialise.", error);
        }
      };
      void initPresentationStore();
      const activeStage = meeting?.stage;
      if (activeStage) {
        stageStatusUpdateHandler = payload => {
          const event = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
          const status = String(
            typeof payload === "string"
              ? payload
              : event.status || event.stageStatus || event.newStatus || activeStage.status || activeStage.stageStatus || ""
          ).toUpperCase();
          setStageJoined(status === "ON_STAGE");
          if (status === "ON_STAGE") setStageJoining(false);
        };
        activeStage.on?.("stageStatusUpdate", stageStatusUpdateHandler);
        stageStatusUpdateHandler();
        stageInviteAcceptedHandler = () => {
          if (joinSession.role !== "viewer") return;
          void Promise.resolve(meeting?.stage?.join?.()).then(() => {
            setStageJoined(true);
            setNotice("The lecturer invited you to the stage. Your microphone and camera are ready to use.");
          }).catch(error => {
            console.warn("[ClerkME Lecture Hall] Invited student could not join the stage.", error);
            setMeetingError("The invitation was accepted, but you could not join the stage. Please retry.");
          });
        };
        activeStage.on?.("acceptPresentRequests", stageInviteAcceptedHandler);
      }
      content.innerHTML = [
        '<header class="lecture-hall-live-header">',
          '<button type="button" class="lecture-hall-live-back" data-live-back aria-label="Back to Lecture Hall" title="Back to Lecture Hall">←</button>',
          '<div class="lecture-hall-live-brand"><img class="lecture-hall-live-brand-mark" src="/clerkme-mark-navy.svg" alt="ClerkMe"/><div><span>CLERKME VIRTUAL LECTURE HALL</span><strong data-live-title></strong></div></div>',
          '<div class="lecture-hall-live-header-actions"><span class="lecture-hall-live-badge"><i></i> LIVE</span><button type="button" data-fullscreen aria-label="Enter full screen" title="Full screen"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3H3v5M16 3h5v5M3 16v5h5M21 16v5h-5"/></svg><span>Full screen</span></button></div>',
        '</header>',
        '<main class="lecture-hall-stage-wrap" aria-label="Live lecture video"><rtk-stage class="lecture-hall-stage"><rtk-grid></rtk-grid><rtk-sidebar class="lecture-hall-rtk-sidebar" style="display:none"></rtk-sidebar></rtk-stage></main>',
        '<nav class="lecture-hall-controlbar" aria-label="Lecture controls">',
          '<div class="lecture-hall-control-group lecture-hall-control-devices">',
            '<div class="lecture-hall-control-item" data-lecture-control="mic"><rtk-mic-toggle size="lg" variant="button" title="Microphone" aria-label="Microphone"></rtk-mic-toggle><span>Mic</span></div>',
            '<div class="lecture-hall-control-item" data-lecture-control="camera"><rtk-camera-toggle size="lg" variant="button" title="Camera" aria-label="Camera"></rtk-camera-toggle><span>Camera</span></div>',
          '</div>',
          '<div class="lecture-hall-control-group lecture-hall-control-main">',
            '<div class="lecture-hall-control-item" data-lecture-control="people"><rtk-participants-toggle size="lg" variant="button" title="Participants" aria-label="Participants"></rtk-participants-toggle><span>People</span></div>',
            '<div class="lecture-hall-control-item" data-lecture-control="chat"><rtk-chat-toggle size="lg" variant="button" title="Chat" aria-label="Chat"></rtk-chat-toggle><span>Chat</span></div>',
            '<div class="lecture-hall-control-item" data-lecture-control="share"><rtk-screen-share-toggle size="lg" variant="button" title="Share screen" aria-label="Share screen"></rtk-screen-share-toggle><span>Share</span></div>',
            '<div class="lecture-hall-control-item" data-lecture-control="polls"><rtk-polls-toggle size="lg" variant="button" title="Polls" aria-label="Polls"></rtk-polls-toggle><span>Polls</span></div>',
            joinSession.role === "presenter" ? '<div class="lecture-hall-control-item lecture-hall-record-control-item" data-lecture-control="record"><button type="button" class="lecture-hall-record-control" data-lecture-record-toggle data-recording-active="false" aria-label="Start lecture recording" aria-pressed="false" title="Start recording after informing participants"><span aria-hidden="true"></span></button><span data-lecture-record-label>Record</span></div>' : '',
            '<div class="lecture-hall-control-item" data-lecture-control="pip"><rtk-pip-toggle size="lg" variant="button" title="Picture in picture" aria-label="Picture in picture"></rtk-pip-toggle><span>PiP</span></div>',
            '<button type="button" class="lecture-hall-more-trigger" data-more-toggle title="More lecture controls" aria-label="More lecture controls" aria-expanded="false" aria-controls="lecture-hall-more-menu" aria-haspopup="true"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg><span>More</span></button>',
            '<div class="lecture-hall-more-menu" id="lecture-hall-more-menu" role="group" aria-label="More lecture controls" hidden></div>',
          '</div>',
          '<div class="lecture-hall-control-group lecture-hall-control-exit">',
            joinSession.role === "presenter"
              ? '<button type="button" data-end-lecture class="lecture-hall-leave-button is-end-meeting" title="End lecture for everyone" aria-label="End lecture for everyone"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.8 14.2c4.1-3.1 10.3-3.1 14.4 0l-2.1 4.1a1.5 1.5 0 0 1-1.8.7l-2.1-.8a1.5 1.5 0 0 1-.9-1.2l-.2-1.4a13 13 0 0 0-4.2 0l-.2 1.4a1.5 1.5 0 0 1-.9 1.2l-2.1.8a1.5 1.5 0 0 1-1.8-.7z"/></svg></button>'
              : '<button type="button" data-leave class="lecture-hall-leave-button" title="Leave lecture" aria-label="Leave lecture"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 17l5-5-5-5M15 12H3M21 4v16"/></svg></button>',
          '</div>',
        '</nav>'
      ].join("");
      // rtk-grid requires explicit layout inputs. Keep these aligned with the
      // proven Study Room configuration; without them the custom webinar stage
      // can mount successfully but render an empty participant feed.
      const lectureStageGrid = content.querySelector("rtk-grid") as (HTMLElement & {
        aspectRatio?: string;
        gridSize?: { spotlight?: "sm" | "md" | "lg"; mixed?: "sm" | "md" | "lg" };
        size?: "sm" | "md" | "lg" | "xl";
        gap?: number;
      }) | null;
      const syncLectureGridOrientation = () => {
        if (!lectureStageGrid) return;
        const portraitPhone = window.matchMedia("(max-width: 600px) and (orientation: portrait)").matches;
        lectureStageGrid.aspectRatio = portraitPhone ? "9:16" : "16:9";
      };
      if (lectureStageGrid) {
        syncLectureGridOrientation();
        lectureStageGrid.gridSize = { spotlight: "lg", mixed: "lg" };
        lectureStageGrid.size = "xl";
        lectureStageGrid.gap = 8;
        window.addEventListener("orientationchange", syncLectureGridOrientation);
        window.addEventListener("resize", syncLectureGridOrientation);
        stageGridCleanup = () => {
          window.removeEventListener("orientationchange", syncLectureGridOrientation);
          window.removeEventListener("resize", syncLectureGridOrientation);
        };
      }
      if (joinSession.role === "presenter") void ensurePresenterOnStage();
      const title = content.querySelector("[data-live-title]");
      if (title) title.textContent = joinSession.title;
      if (joinSession.role === "presenter") {
        const recordButton = content.querySelector("[data-lecture-record-toggle]") as HTMLButtonElement | null;
        recordingToolbarButtonRef.current = recordButton;
        recordButton?.addEventListener("click", () => {
          const isRecording = recordButton.dataset.recordingActive === "true";
          void setLectureRecording(isRecording ? "stop" : "start");
        });
      } else {
        recordingToolbarButtonRef.current = null;
      }
      content.querySelector("[data-live-back]")?.addEventListener("click", () => backToLectureHall());
      const fullscreenButton = content.querySelector("[data-fullscreen]") as HTMLButtonElement | null;
      const fullscreenTarget = meetingMountRef.current;
      const syncFullscreenButton = () => {
        const expanded = Boolean(fullscreenTarget && document.fullscreenElement === fullscreenTarget);
        if (fullscreenButton) {
          fullscreenButton.setAttribute("aria-label", expanded ? "Exit full screen" : "Enter full screen");
          fullscreenButton.title = expanded ? "Exit full screen" : "Expand video";
          fullscreenButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + (expanded ? "M8 3v5H3M16 3v5h5M3 16h5v5M21 16h-5v5" : "M8 3H3v5M16 3h5v5M3 16v5h5M21 16v5h-5") + '"/></svg><span>' + (expanded ? "Exit full screen" : "Full screen") + '</span>';
        }
      };
      const onFullscreenChange = () => syncFullscreenButton();
      const onFullscreenClick = () => {
        if (!fullscreenTarget) return;
        if (document.fullscreenElement === fullscreenTarget) {
          void document.exitFullscreen().catch(() => setMeetingError("Press Escape to return to the lecture window."));
        } else if (fullscreenTarget.requestFullscreen) {
          void fullscreenTarget.requestFullscreen().catch(() => setMeetingError("Full screen is not available in this browser. Press Escape to return."));
        }
      };
      fullscreenButton?.addEventListener("click", onFullscreenClick);
      document.addEventListener("fullscreenchange", onFullscreenChange);
      syncFullscreenButton();
      fullscreenCleanup = () => {
        fullscreenButton?.removeEventListener("click", onFullscreenClick);
        document.removeEventListener("fullscreenchange", onFullscreenChange);
      };
      content.querySelector("[data-leave]")?.addEventListener("click", () => void leaveLecture());
      content.querySelector("[data-end-lecture]")?.addEventListener("click", () => void endLecture());

      const moreMenu = content.querySelector("#lecture-hall-more-menu") as HTMLDivElement | null;
      const moreButton = content.querySelector("[data-more-toggle]") as HTMLButtonElement | null;
      if (moreMenu && moreButton) {
        const controlItems = Array.from(content.querySelectorAll<HTMLElement>("[data-lecture-control]"));
        const controlOrigins = new Map<HTMLElement, { parent: Node; nextSibling: Node | null }>();
        for (const item of controlItems) {
          if (item.parentNode) controlOrigins.set(item, { parent: item.parentNode, nextSibling: item.nextSibling });
        }
        const responsiveControlMedia = window.matchMedia("(max-width: 900px)");
        const syncResponsiveControls = () => {
          const compact = responsiveControlMedia.matches;
          const mobileMore = new Set(["people", "share", "polls", "pip", "record"]);
          for (const item of controlItems) {
            const name = item.dataset.lectureControl || "";
            const moveToMore = (compact && mobileMore.has(name)) || (!compact && name === "pip");
            const origin = controlOrigins.get(item);
            if (moveToMore) {
              if (item.parentNode !== moreMenu) moreMenu.append(item);
            } else if (origin && item.parentNode !== origin.parent) {
              const anchor = origin.nextSibling?.parentNode === origin.parent ? origin.nextSibling : null;
              origin.parent.insertBefore(item, anchor);
            }
          }
        };
        syncResponsiveControls();
        responsiveControlMedia.addEventListener("change", syncResponsiveControls);

        const closeMoreMenu = () => {
          moreMenu.hidden = true;
          moreButton.setAttribute("aria-expanded", "false");
          moreButton.classList.remove("is-active");
          document.removeEventListener("pointerdown", onOutsidePointer, true);
          document.removeEventListener("keydown", onMoreKeyDown, true);
        };
        const menuHeader = document.createElement("div");
        menuHeader.className = "lecture-hall-more-header";
        const menuHeaderCopy = document.createElement("div");
        const menuHeaderEyebrow = document.createElement("span");
        menuHeaderEyebrow.textContent = "MEETING CONTROLS";
        const menuHeaderTitle = document.createElement("strong");
        menuHeaderTitle.textContent = "More options";
        const menuHeaderHint = document.createElement("small");
        menuHeaderHint.textContent = "Device settings, sharing and classroom tools";
        menuHeaderCopy.append(menuHeaderEyebrow, menuHeaderTitle, menuHeaderHint);
        const closeMoreButton = document.createElement("button");
        closeMoreButton.type = "button";
        closeMoreButton.className = "lecture-hall-more-close";
        closeMoreButton.textContent = "×";
        closeMoreButton.setAttribute("aria-label", "Close more options");
        closeMoreButton.addEventListener("click", closeMoreMenu);
        menuHeader.append(menuHeaderCopy, closeMoreButton);
        moreMenu.append(menuHeader);

        const appendMenuSection = (label: string) => {
          const section = document.createElement("div");
          section.className = "lecture-hall-more-section-label";
          section.textContent = label;
          moreMenu.append(section);
        };
        const appendMenuButton = (label: string, onClick: () => void) => {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "lecture-hall-more-action";
          button.textContent = label;
          button.addEventListener("click", onClick);
          moreMenu.append(button);
          return button;
        };
        const appendNativeToggle = (tag: string, label: string) => {
          if (!customElements.get(tag)) return;
          const item = document.createElement("div");
          item.className = "lecture-hall-more-native-item";
          const control = document.createElement(tag);
          control.setAttribute("variant", "horizontal");
          control.setAttribute("title", label);
          control.setAttribute("aria-label", label);
          const caption = document.createElement("span");
          caption.textContent = label;
          item.append(control, caption);
          moreMenu.append(item);
        };

        appendMenuSection("MEETING");
        appendNativeToggle("rtk-settings-toggle", "Audio & video settings");
        appendMenuButton("ⓘ Meeting information", () => {
          const existing = moreMenu.querySelector(".lecture-hall-meeting-info");
          if (existing) { existing.remove(); return; }
          const panel = document.createElement("div");
          panel.className = "lecture-hall-meeting-info";
          const title = document.createElement("strong");
          title.textContent = joinSession.title;
          const meetingId = document.createElement("code");
          meetingId.textContent = joinSession.meetingId;
          const copyId = document.createElement("button");
          copyId.type = "button";
          copyId.className = "lecture-hall-more-action is-secondary";
          copyId.textContent = "Copy meeting ID";
          copyId.addEventListener("click", async () => {
            try {
              await navigator.clipboard.writeText(joinSession.meetingId);
              copyId.textContent = "Copied";
            } catch {
              window.prompt("Copy this meeting ID:", joinSession.meetingId);
            }
          });
          panel.append(title, meetingId, copyId);
          moreMenu.append(panel);
        });
        appendNativeToggle("rtk-pip-toggle", "Picture in picture");

        const handRaiseTimers: number[] = [];
        let handStore: RealtimeKitStore | undefined;
        let handStoreUpdate: (() => void) | null = null;
        let raisedHandsPanel: HTMLDivElement | null = null;
        let raisedHandsButton: HTMLButtonElement | null = null;
        let cancelledMoreEnhancements = false;
        const handButton = appendMenuButton("✋ Raise hand", () => {
          const selfId = meeting?.self?.id || "";
          if (!selfId || !handStore) return;
          const value = handStore.get(selfId);
          const raised = Boolean(value && typeof value === "object" && (value as { raised?: boolean }).raised);
          void Promise.resolve(handStore.set(selfId, raised ? null : { raised: true, raisedOn: Date.now() }, true, true));
        });
        handButton.disabled = true;
        handButton.title = "Hand raising is connecting";
        const updateRaisedHands = () => {
          const all = handStore?.getAll?.() || {};
          const raised = Object.entries(all).filter(([, value]) =>
            Boolean(value && typeof value === "object" && (value as { raised?: boolean }).raised)
          ).sort((a, b) => {
            const left = a[1] && typeof a[1] === "object" ? Number((a[1] as { raisedOn?: number }).raisedOn || 0) : 0;
            const right = b[1] && typeof b[1] === "object" ? Number((b[1] as { raisedOn?: number }).raisedOn || 0) : 0;
            return left - right;
          });
          const mine = raised.some(([id]) => id === meeting?.self?.id);
          handButton.textContent = mine ? "✋ Lower hand" : "✋ Raise hand";
          handButton.classList.toggle("is-active", mine);
          if (raisedHandsButton) {
            raisedHandsButton.textContent = raised.length ? "Raised hands (" + raised.length + ")" : "Raised hands";
            raisedHandsButton.classList.toggle("is-active", raised.length > 0);
          }
          if (!raisedHandsPanel || raisedHandsPanel.hidden) return;
          raisedHandsPanel.replaceChildren();
          const heading = document.createElement("strong");
          heading.textContent = raised.length ? "Students waiting to speak (" + raised.length + ")" : "No raised hands";
          raisedHandsPanel.append(heading);
          raised.forEach(([participantId]) => {
            const participant = participantId === meeting?.self?.id
              ? meeting?.self
              : meeting?.participants?.joined?.get(participantId);
            const row = document.createElement("div");
            row.className = "lecture-hall-raised-hand-row";
            const name = document.createElement("span");
            name.textContent = participant?.name || "ClerkMe student";
            const lower = document.createElement("button");
            lower.type = "button";
            lower.textContent = "Lower";
            lower.addEventListener("click", () => {
              void Promise.resolve(handStore?.set(participantId, null, true, true));
            });
            row.append(name, lower);
            raisedHandsPanel?.append(row);
          });
        };
        void (async () => {
          try {
            await meeting?.stores?.create?.("handRaise");
            if (cancelledMoreEnhancements || !meeting?.stores?.stores) return;
            handStore = meeting.stores.stores.get("handRaise");
            if (!handStore) return;
            handButton.disabled = false;
            handButton.title = "Raise or lower your hand";
            handStoreUpdate = updateRaisedHands;
            handStore.subscribe("*", updateRaisedHands);
            updateRaisedHands();
          } catch (error) {
            console.warn("[ClerkME Lecture Hall] Hand-raise tools could not initialise.", error);
          }
        })();

        if (joinSession.role === "presenter") {
          appendMenuSection("LECTURER TOOLS");
          appendNativeToggle("rtk-mute-all-button", "Mute all students");
          appendMenuButton("＋ Invite students", () => {
            closeMoreMenu();
            void fetchJson("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId) + "/invite", {
              method: "POST", headers: jsonHeaders(), body: "{}"
            }).then(data => showInvite(data.title || joinSession.title, data.inviteUrl || ""))
              .catch(error => setMeetingError(error instanceof Error ? error.message : "The invitation link could not be created."));
          });
          appendMenuButton("Manage participants", () => {
            closeMoreMenu();
            setActiveTab("people");
            void loadAttendance();
          });
          raisedHandsButton = appendMenuButton("Raised hands", () => {
            if (!raisedHandsPanel) return;
            raisedHandsPanel.hidden = !raisedHandsPanel.hidden;
            if (!raisedHandsPanel.hidden) updateRaisedHands();
          });
          raisedHandsPanel = document.createElement("div");
          raisedHandsPanel.className = "lecture-hall-raised-hands-panel";
          raisedHandsPanel.hidden = true;
          moreMenu.append(raisedHandsPanel);
        }

        const reactionOverlay = document.createElement("div");
        reactionOverlay.className = "lecture-hall-reaction-overlay";
        reactionOverlay.setAttribute("aria-live", "polite");
        reactionOverlay.setAttribute("aria-label", "Live reactions");
        const stageWrap = content.querySelector(".lecture-hall-stage-wrap");
        stageWrap?.append(reactionOverlay);
        appendMenuSection("INTERACTION");
        const reactionControl = document.createElement("div");
        reactionControl.className = "lecture-hall-reaction-control";
        const reactionPicker = document.createElement("div");
        reactionPicker.className = "lecture-hall-reaction-picker";
        reactionPicker.hidden = true;
        const reactionTrigger = appendMenuButton("☺ Send a reaction", () => {
          reactionPicker.hidden = !reactionPicker.hidden;
          reactionTrigger.setAttribute("aria-expanded", String(!reactionPicker.hidden));
        });
        reactionTrigger.setAttribute("aria-expanded", "false");
        const reactionMessages: Array<{ emoji: string; label: string }> = [
          { emoji: "👍", label: "Like" }, { emoji: "❤️", label: "Love" },
          { emoji: "😂", label: "Laugh" }, { emoji: "😮", label: "Surprised" },
          { emoji: "👏", label: "Applause" }, { emoji: "🎉", label: "Celebrate" }
        ];
        reactionMessages.forEach(option => {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "lecture-hall-reaction-option";
          button.textContent = option.emoji;
          button.title = option.label;
          button.setAttribute("aria-label", option.label);
          button.addEventListener("click", () => {
            meeting?.participants?.broadcastMessage?.("reaction", { emoji: option.emoji, peerId: meeting?.self?.id });
            reactionPicker.hidden = true;
            reactionTrigger.setAttribute("aria-expanded", "false");
            closeMoreMenu();
          });
          reactionPicker.append(button);
        });
        reactionControl.append(reactionPicker);
        moreMenu.append(reactionControl);
        const reactionMessageHandler = (message: { type?: string; payload?: { emoji?: string; peerId?: string } }) => {
          if (message?.type !== "reaction" || !message.payload?.emoji || !reactionOverlay.isConnected) return;
          const peerId = message.payload.peerId || "";
          const participant = peerId === meeting?.self?.id ? meeting?.self : meeting?.participants?.joined?.get(peerId);
          const bubble = document.createElement("div");
          bubble.className = "lecture-hall-reaction-bubble";
          const emoji = document.createElement("span");
          emoji.textContent = message.payload.emoji;
          bubble.append(emoji);
          if (participant?.name) {
            const name = document.createElement("small");
            name.textContent = participant.name.trim().split(/\\s+/)[0];
            bubble.append(name);
          }
          reactionOverlay.append(bubble);
          handRaiseTimers.push(window.setTimeout(() => bubble.remove(), 3_200));
        };
        meeting?.participants?.on?.("broadcastedMessage", reactionMessageHandler);

        const onOutsidePointer = (event: Event) => {
          const path = event.composedPath();
          if (path.includes(moreMenu) || path.includes(moreButton)) return;
          closeMoreMenu();
        };
        const onMoreKeyDown = (event: KeyboardEvent) => {
          if (event.key === "Escape" && !moreMenu.hidden) {
            event.preventDefault();
            closeMoreMenu();
            moreButton.focus();
          }
        };
        const onMoreClick = (event: Event) => {
          event.preventDefault();
          event.stopPropagation();
          if (!moreMenu.hidden) { closeMoreMenu(); return; }
          moreMenu.hidden = false;
          moreButton.setAttribute("aria-expanded", "true");
          moreButton.classList.add("is-active");
          document.addEventListener("pointerdown", onOutsidePointer, true);
          document.addEventListener("keydown", onMoreKeyDown, true);
        };
        moreButton.addEventListener("click", onMoreClick);
        moreMenuCleanup = () => {
          closeMoreMenu();
          responsiveControlMedia.removeEventListener("change", syncResponsiveControls);
          moreButton.removeEventListener("click", onMoreClick);
          cancelledMoreEnhancements = true;
          if (handStore && handStoreUpdate) handStore.unsubscribe("*", handStoreUpdate);
          handRaiseTimers.forEach(timer => window.clearTimeout(timer));
          meeting?.participants?.off?.("broadcastedMessage", reactionMessageHandler);
          reactionPicker.hidden = true;
          reactionOverlay.remove();
        };
      }
      // Attendance begins only after RealtimeKit confirms that the user is in the room.
      void fetchJson("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId) + "/presence", {
        method: "POST", headers: { "Accept": "application/json" }
      }).then(() => loadSessions()).catch(error => {
        setMeetingError(error instanceof Error ? error.message : "Your attendance could not be recorded.");
      });
    };

    const initialise = async () => {
      setMeetingBusy(true); setMeetingState("loading"); setMeetingError("");
      try {
        const sdk = await loadRealtimeKit();
        if (cancelled) return;
        meeting = await withTimeout(sdk.init({ authToken: joinSession.authToken, defaults: { audio: false, video: false } }) as Promise<MeetingLike>, 25_000, "The lecture room did not finish initialising.");
        if (cancelled) { try { await meeting.leave?.(); } catch {} return; }
        provider = document.createElement("rtk-ui-provider") as ProviderElement;
        provider.className = "lecture-hall-rtk-provider";
        provider.setAttribute("mode", "fill");
        provider.style.width = "100%"; provider.style.height = "100%"; provider.style.minHeight = "0";
        provider.style.display = "flex"; provider.style.flexDirection = "column"; provider.style.overflow = "hidden";
        // Keep provider internals covered until the ClerkME pre-join screen is ready.
        provider.style.visibility = "hidden";
        content = document.createElement("div");
        content.className = "lecture-hall-rtk-content";
        videoGuardCleanup = guardBrokenVideoElements(content);
        content.style.flex = "1 1 auto"; content.style.minHeight = "0"; content.style.display = "flex"; content.style.flexDirection = "column";
        provider.append(content, document.createElement("rtk-participants-audio"), document.createElement("rtk-dialog-manager"), document.createElement("rtk-notifications"));
        provider.showSetupScreen = true;
        provider.mode = "fill";
        provider.meeting = meeting;
        meetingRef.current = meeting;
        providerRef.current = provider;
        socketHandler = payload => {
          const state = String(payload?.state || getSocketConnectionState()).toLowerCase();
          if (state === "connected") {
            if (renderedState === "setup") updateSetupStatus("Secure connection ready. Select " + (joinSession.role === "presenter" ? "Start lecture" : "Join lecture") + " to enter.");
            return;
          }
          if (state === "connecting" || state === "reconnecting") {
            if (renderedState === "setup") updateSetupStatus("Connecting to the secure lecture service… (" + state + ")");
            return;
          }
          if (state === "failed" || state === "disconnected") {
            const message = "The connection to the lecture room is " + state + ". Check your network and try again.";
            if (renderedState === "setup") updateSetupError(message);
            else setMeetingError(message);
          }
        };
        meeting.meta?.on?.("socketConnectionUpdate", socketHandler);
        clientErrorHandler = event => {
          const detail = (event as CustomEvent<unknown>).detail;
          const info = detail && typeof detail === "object" ? detail as Record<string, unknown> : {};
          const nested = info.error && typeof info.error === "object" ? info.error as Record<string, unknown> : {};
          const message = String(info.message || nested.message || info.reason || "RealtimeKit reported a connection problem.");
          const code = String(info.code || nested.code || "");
          console.error("[ClerkME Lecture Hall] RealtimeKit client error.", { code, message });
          const safe = friendlyMeetingError(message + (code ? " (code " + code + ")" : ""), "connection");
          if (renderedState === "setup") updateSetupStatus("The lecture service reported a connection error: " + safe + " (" + getSocketConnectionState() + ").");
          else setMeetingError(safe);
        };
        window.addEventListener("ClientError", clientErrorHandler);
        stateHandler = event => {
          const states = (event as CustomEvent<{ meeting?: string; activeSidebar?: boolean; sidebar?: string }>).detail;
          const sidebar = content?.querySelector("rtk-sidebar") as HTMLElement | null;
          if (sidebar && typeof states?.activeSidebar === "boolean") {
            const sidebarOpen = states.activeSidebar;
            sidebar.style.display = sidebarOpen ? "block" : "none";
            sidebar.setAttribute("aria-hidden", String(!sidebarOpen));
          }
          const state = states?.meeting;
          if (state === "setup") { renderSetup(); setMeetingState("setup"); }
          if (state === "waiting") { renderWaiting(); setMeetingState("waiting"); setMeetingBusy(false); }
          if (state === "joined") { renderJoined(); setMeetingState("joined"); setMeetingBusy(false); setMeetingError(""); }
          if (state === "ended") { renderEnded(); setMeetingState("ended"); setMeetingBusy(false); }
        };
        provider.addEventListener("rtkStatesUpdate", stateHandler);
        roomJoinedHandler = () => { if (!cancelled) { renderJoined(); setMeetingState("joined"); setMeetingBusy(false); setMeetingError(""); } };
        roomLeftHandler = payload => {
          if (cancelled) return;
          const state = String(payload?.state || meeting?.self?.roomState || "").toLowerCase();
          if (state === "left") {
            void fetch("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId) + "/leave", { method: "POST", credentials: "same-origin", keepalive: true });
            setJoinSession(null); setMeetingState("loading"); setMeetingBusy(false); void loadSessions();
          } else if (state === "ended" || state === "kicked" || state === "rejected") {
            setMeetingState("ended"); setMeetingError(state === "ended" ? "The lecturer has ended this lecture." : "You are no longer in this lecture.");
          } else if (state === "disconnected" || state === "failed") {
            // Stop the timer while offline. A later roomJoined event resets this flag
            // and starts a fresh active interval through the presence endpoint.
            renderedState = "";
            void fetch("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId) + "/leave", {
              method: "POST", credentials: "same-origin", keepalive: true
            });
            setMeetingState("disconnected");
            setMeetingError("Your connection was interrupted. Reconnect to rejoin the lecture.");
          }
        };
        if (meeting.self?.addListener) {
          meeting.self.addListener("roomJoined", roomJoinedHandler);
          meeting.self.addListener("roomLeft", roomLeftHandler);
        } else {
          meeting.self?.on?.("roomJoined", roomJoinedHandler);
          meeting.self?.on?.("roomLeft", roomLeftHandler);
        }
        meetingMountRef.current?.replaceChildren(provider);

        // Reconcile the SDK's real state after the provider is connected.
        // Do not force the setup screen over an already-joined webinar stage:
        // that race previously left an empty/white meeting canvas on startup.
        const initialRoomState = String(meeting.self?.roomState || "").toLowerCase();
        if (meeting.self?.roomJoined || initialRoomState === "joined") {
          renderJoined();
          setMeetingState("joined");
          setMeetingBusy(false);
          setMeetingError("");
        } else if (initialRoomState === "waitlisted" || initialRoomState === "waiting") {
          renderWaiting();
          setMeetingState("waiting");
          setMeetingBusy(false);
        } else {
          renderSetup();
          setMeetingState("setup");
          setMeetingBusy(false);
        }
        provider.style.visibility = "visible";
      } catch (error) {
        const message = error instanceof Error ? error.message : "The lecture room could not be opened.";
        console.error("[ClerkME Lecture Hall] Meeting initialisation failed.", message);
        setMeetingError(/NotAllowedError|NotFoundError|NotReadableError|Permission|camera|microphone|getUserMedia|device/i.test(message)
          ? "ClerkME could not access your camera or microphone. Check the site permissions in your browser and retry."
          : "The live classroom could not finish loading. Check your connection, then select Retry to reopen the room.");
        setMeetingState("error"); setMeetingBusy(false);
      }
    };
    void initialise();
    return () => {
      cancelled = true;
      try {
        videoGuardCleanup?.();
        recordingToolbarButtonRef.current = null;
        moreMenuCleanup?.();
        fullscreenCleanup?.();
        stageGridCleanup?.();
        if (clientErrorHandler) window.removeEventListener("ClientError", clientErrorHandler);
        presenterStageJoinRef.current = null;
        if (roomJoinedHandler) {
          if (meeting?.self?.removeListener) meeting.self.removeListener("roomJoined", roomJoinedHandler);
          else meeting?.self?.off?.("roomJoined", roomJoinedHandler);
        }
        if (roomLeftHandler) {
          if (meeting?.self?.removeListener) meeting.self.removeListener("roomLeft", roomLeftHandler);
          else meeting?.self?.off?.("roomLeft", roomLeftHandler);
        }
        if (socketHandler) meeting?.meta?.off?.("socketConnectionUpdate", socketHandler);
        if (stateHandler && provider) provider.removeEventListener("rtkStatesUpdate", stateHandler);
        if (presentationStoreHandler && presentationStoreRef.current) presentationStoreRef.current.unsubscribe("mode", presentationStoreHandler);
        presentationStoreRef.current = null;
        if (stageStatusUpdateHandler) meeting?.stage?.off?.("stageStatusUpdate", stageStatusUpdateHandler);
        if (stageInviteAcceptedHandler) meeting?.stage?.off?.("acceptPresentRequests", stageInviteAcceptedHandler);
        void meeting?.leave?.();
        if (meetingRef.current === meeting) meetingRef.current = null;
        if (providerRef.current === provider) providerRef.current = null;
        if (provider?.parentElement) provider.parentElement.removeChild(provider);
      } catch {}
    };
  }, [joinSession, leaveLecture, loadSessions, userName]);

  const loadBoard = useCallback(async () => {
    if (!joinSession) return;
    try {
      const data = await fetchJson("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId) + "/board");
      const remoteVersion = Number(data.version) || 0;
      setCanEditBoard(Boolean(data.canEdit));
      setBoardWriterIds(Array.isArray(data.boardWriters) ? data.boardWriters.filter((id: unknown): id is string => typeof id === "string") : []);
      if (remoteVersion >= boardVersion && boardRevision === 0) {
        setBoard(data.board && typeof data.board === "object" ? data.board as BoardState : DEFAULT_BOARD);
        setBoardVersion(remoteVersion);
      }
    } catch {}
  }, [joinSession, boardVersion, boardRevision]);
  useEffect(() => {
    if (!joinSession || meetingState !== "joined" || (presentationMode !== "whiteboard" && activeTab !== "people")) return;
    void loadBoard();
    const interval = window.setInterval(() => { if (localBoardRevisionRef.current === 0) void loadBoard(); }, 2500);
    return () => window.clearInterval(interval);
  }, [joinSession, meetingState, presentationMode, activeTab, loadBoard]);

  useEffect(() => {
    if (!joinSession || !canEditBoard || boardRevision === 0) return;
    const revision = boardRevision;
    const timer = window.setTimeout(async () => {
      setBoardStatus("Saving…");
      try {
        const data = await fetchJson("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId) + "/board", {
          method: "PATCH", headers: jsonHeaders(), body: JSON.stringify({ board })
        });
        setBoardVersion(Number(data.version) || boardVersion + 1);
        if (localBoardRevisionRef.current === revision) {
          localBoardRevisionRef.current = 0;
          setBoardRevision(0);
          setBoardStatus("Saved");
        }
      } catch (error) { setBoardStatus(error instanceof Error ? error.message : "Not saved"); }
    }, 650);
    return () => window.clearTimeout(timer);
  }, [board, boardRevision, boardVersion, canEditBoard, joinSession]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const resize = () => {
      const bounds = canvas.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      const ratio = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
      canvas.width = Math.round(bounds.width * ratio);
      canvas.height = Math.round(bounds.height * ratio);
      const context = canvas.getContext("2d");
      if (!context) return;
      context.scale(ratio, ratio);
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, bounds.width, bounds.height);
      const page = currentPage(board);
      page.strokes.forEach(stroke => drawStroke(context, stroke, bounds.width, bounds.height));
    };
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    observer?.observe(canvas);
    resize();
    return () => observer?.disconnect();
  }, [board, presentationMode]);

  const startStroke = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!canEditBoard) return;
    const canvas = event.currentTarget;
    const bounds = canvas.getBoundingClientRect();
    const point: [number, number] = [(event.clientX - bounds.left) / bounds.width, (event.clientY - bounds.top) / bounds.height];
    const stroke: Stroke = {
      id: crypto.randomUUID(), color: boardTool === "highlighter" ? "#e7b94f" : boardColour,
      width: boardTool === "eraser" ? 22 : boardTool === "highlighter" ? 18 : 3,
      erase: boardTool === "eraser", points: [point]
    };
    activeStrokeRef.current = stroke;
    canvas.setPointerCapture(event.pointerId);
  };
  const moveStroke = (event: PointerEvent<HTMLCanvasElement>) => {
    const stroke = activeStrokeRef.current;
    if (!stroke) return;
    const canvas = event.currentTarget;
    const bounds = canvas.getBoundingClientRect();
    const point: [number, number] = [(event.clientX - bounds.left) / bounds.width, (event.clientY - bounds.top) / bounds.height];
    const previous = stroke.points[stroke.points.length - 1];
    stroke.points.push(point);
    const context = canvas.getContext("2d");
    if (context) {
      context.save();
      // The canvas context is already scaled for devicePixelRatio in resize().
      // Applying scale again on every pointer move causes cumulative zoom.
      context.lineCap = "round"; context.lineJoin = "round"; context.lineWidth = stroke.width;
      context.strokeStyle = stroke.color; context.globalCompositeOperation = stroke.erase ? "destination-out" : "source-over";
      context.beginPath(); context.moveTo(previous[0] * bounds.width, previous[1] * bounds.height);
      context.lineTo(point[0] * bounds.width, point[1] * bounds.height); context.stroke(); context.restore();
    }
  };
  const finishStroke = () => {
    const stroke = activeStrokeRef.current;
    if (!stroke) return;
    activeStrokeRef.current = null;
    setBoard(current => {
      const page = currentPage(current);
      const next = { ...current, pages: current.pages.map(item => item.id === page.id ? { ...item, strokes: [...item.strokes, stroke] } : item) };
      return next;
    });
    localBoardRevisionRef.current += 1;
    setBoardRevision(localBoardRevisionRef.current);
    setBoardStatus("Unsaved changes");
  };
  const clearBoard = () => {
    if (!canEditBoard) return;
    if (!window.confirm("Clear the whiteboard for everyone in this lecture?")) return;
    setBoard(current => ({ ...current, pages: current.pages.map(page => ({ ...page, strokes: [] })) }));
    localBoardRevisionRef.current += 1;
    setBoardRevision(localBoardRevisionRef.current);
    setBoardStatus("Unsaved changes");
  };

  const loadQuiz = useCallback(async () => {
    if (!joinSession) return;
    setQuizLoading(true);
    try {
      const data = await fetchJson("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId) + "/quizzes");
      setQuiz(data.quiz || null);
    } catch {}
    finally { setQuizLoading(false); }
  }, [joinSession]);
  useEffect(() => {
    if (!joinSession || meetingState !== "joined" || activeTab !== "quiz") return;
    void loadQuiz();
    const interval = window.setInterval(() => void loadQuiz(), 5000);
    return () => window.clearInterval(interval);
  }, [joinSession, meetingState, activeTab, loadQuiz]);

  const createQuiz = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!joinSession || quizSubmitting) return;
    setQuizSubmitting(true);
    try {
      const data = await fetchJson("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId) + "/quizzes", {
        method: "POST", headers: jsonHeaders(),
        body: JSON.stringify({ title: quizTitle, prompt: quizPrompt, options: quizOptions, correctIndex: Number(quizCorrect), durationMinutes: Number(quizDuration) })
      });
      setQuizCreateOpen(false); setQuizAnswers({}); setQuiz(data.quiz || null); setNotice("Your quiz is now live. Students will receive it in their Quiz tab.");
      await loadQuiz();
    } catch (error) { setMeetingError(error instanceof Error ? error.message : "The quiz could not be launched."); }
    finally { setQuizSubmitting(false); }
  };

  const generateQuizQuestion = async () => {
    if (!joinSession || joinSession.role !== "presenter" || aiQuizBusy) return;
    if (aiQuizSource.trim().length < 250) {
      setMeetingError("Add at least 250 characters of lecture notes or learning material so the AI can write a source-grounded question.");
      return;
    }
    setAiQuizBusy(true);
    setMeetingError("");
    try {
      const data = await fetchJson("/api/learning/generate", {
        method: "POST", headers: jsonHeaders(),
        body: JSON.stringify({
          unit: aiQuizUnit,
          sourceText: aiQuizSource.trim(),
          sourceTitle: aiQuizFileName || joinSession.title,
          count: 1,
          level: "Moderate"
        })
      }, 45_000);
      const generated = Array.isArray(data.questions) ? data.questions[data.questions.length - 1] : null;
      if (!generated || typeof generated.question !== "string" || !Array.isArray(generated.options) || generated.options.length !== 5) {
        throw new Error("The AI did not return a complete five-option question. Please try again.");
      }
      setQuizPrompt(generated.question);
      setQuizOptions(generated.options);
      setQuizCorrect(String(Number(generated.answerIndex) || 0));
      setQuizTitle(joinSession.title.slice(0, 90) + " — Knowledge check");
      setNotice("AI draft generated. Review the question and answer options before launching it to students.");
    } catch (error) {
      setMeetingError(error instanceof Error ? error.message : "The AI question could not be generated.");
    } finally {
      setAiQuizBusy(false);
    }
  };

  const submitQuiz = async () => {
    if (!joinSession || !quiz || quizSubmitting) return;
    setQuizSubmitting(true);
    try {
      const data = await fetchJson("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId) + "/quizzes/" + encodeURIComponent(quiz.id) + "/submit", {
        method: "POST", headers: jsonHeaders(), body: JSON.stringify({ answers: quizAnswers })
      });
      setQuiz(current => current ? { ...current, submitted: true, result: data.result || null } : current);
    } catch (error) { setMeetingError(error instanceof Error ? error.message : "Your answers could not be submitted."); }
    finally { setQuizSubmitting(false); }
  };

  const loadQuestions = useCallback(async () => {
    if (!joinSession) return;
    try {
      const data = await fetchJson("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId) + "/questions");
      setQuestions(Array.isArray(data.questions) ? data.questions as LiveQuestion[] : []);
    } catch {}
  }, [joinSession]);
  useEffect(() => {
    if (!joinSession || meetingState !== "joined" || activeTab !== "questions") return;
    void loadQuestions();
    const interval = window.setInterval(() => void loadQuestions(), 4000);
    return () => window.clearInterval(interval);
  }, [joinSession, meetingState, activeTab, loadQuestions]);

  const sendQuestion = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!joinSession || questionBusy) return;
    setQuestionBusy(true);
    try {
      await fetchJson("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId) + "/questions", {
        method: "POST", headers: jsonHeaders(), body: JSON.stringify({ question: questionDraft })
      });
      setQuestionDraft(""); await loadQuestions();
    } catch (error) { setMeetingError(error instanceof Error ? error.message : "Your question could not be sent."); }
    finally { setQuestionBusy(false); }
  };
  const moderateQuestion = async (item: LiveQuestion, status: "answered" | "dismissed") => {
    if (!joinSession) return;
    try {
      await fetchJson("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId) + "/questions", {
        method: "PATCH", headers: jsonHeaders(), body: JSON.stringify({ id: item.id, status })
      });
      await loadQuestions();
    } catch (error) { setMeetingError(error instanceof Error ? error.message : "That question could not be updated."); }
  };

  const exportAttendance = () => {
    if (!attendees.length || !joinSession) return;
    const columns = ["Student", "Role", "Total attendance (minutes)", "Visits", "First joined", "Last joined", "Current status"];
    const escapeCsv = (value: unknown) => '"' + String(value ?? "").replace(/"/g, '""') + '"';
    const rows = attendees.map(item => [
      item.full_name,
      item.participant_role === "presenter" ? "Lecturer" : "Student",
      Math.round((Number(item.attended_seconds) || 0) / 60),
      item.join_count,
      item.first_joined_at ? new Date(item.first_joined_at * 1000).toISOString() : "",
      item.last_joined_at ? new Date(item.last_joined_at * 1000).toISOString() : "",
      item.active_since ? "In room" : "Away"
    ]);
    const csv = "\uFEFF" + [columns, ...rows].map(row => row.map(escapeCsv).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "clerkme-lecture-attendance-" + joinSession.lectureId + ".csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const loadAttendance = async () => {
    if (!joinSession) return;
    setAttendeesLoading(true);
    try {
      const data = await fetchJson("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId) + "/attendance");
      setAttendees(Array.isArray(data.attendees) ? data.attendees as Attendee[] : []);
    } catch (error) { setMeetingError(error instanceof Error ? error.message : "Attendance could not be loaded."); }
    finally { setAttendeesLoading(false); }
  };

  const endLecture = async () => {
    if (!joinSession || joinSession.role !== "presenter" || hostBusy) return;
    if (!window.confirm("End this lecture and disconnect everyone in the room?")) return;
    setHostBusy(true);
    try {
      const data = await fetchJson("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId), {
        method: "PATCH", headers: jsonHeaders(), body: JSON.stringify({ action: "end" })
      });
      if (!data.participantsDisconnected) setMeetingError("The lecture was marked as ended, but the provider could not confirm every participant was disconnected.");
      await leaveLecture();
    } catch (error) { setMeetingError(error instanceof Error ? error.message : "The lecture could not be ended."); }
    finally { setHostBusy(false); }
  };

  const activePage = currentPage(board);
  const allLive = sessions.filter(item => item.status === "live");
  const allUpcoming = sessions.filter(item => item.status === "scheduled");
  const allPast = sessions.filter(item => item.status === "ended" || item.status === "cancelled");
  const searchNeedle = sessionSearch.trim().toLocaleLowerCase();
  const filteredSessions = sessions.filter(item => {
    const values = [item.title, item.topic, item.description, item.lecturer_name];
    const matchesSearch = !searchNeedle || values.some(value => typeof value === "string" && value.toLocaleLowerCase().includes(searchNeedle));
    const matchesStatus = sessionStatusFilter === "all"
      || (sessionStatusFilter === "live" && item.status === "live")
      || (sessionStatusFilter === "upcoming" && item.status === "scheduled")
      || (sessionStatusFilter === "past" && (item.status === "ended" || item.status === "cancelled"));
    return matchesSearch && matchesStatus;
  });
  const upcoming = filteredSessions.filter(item => item.status === "scheduled");
  const live = filteredSessions.filter(item => item.status === "live");
  const past = filteredSessions.filter(item => item.status === "ended" || item.status === "cancelled");
  const selectedPastLecture = past.find(item => item.id === selectedPastLectureId) || past[0] || null;

  return (
    <section className={"lecture-hall-workspace" + (joinSession ? " is-in-session" : "")} aria-label="ClerkME Virtual Lecture Hall">
      {!joinSession && pendingJoin ? <div className="lecture-hall-join-pending" role="status" aria-live="polite">
        <div className="lecture-hall-join-pending-card">
          <span className="lecture-hall-join-pending-mark" aria-hidden="true"><span/></span>
          <span className="lecture-hall-eyebrow">CLERKME VIRTUAL LECTURE HALL</span>
          <h1>{pendingJoin.role === "presenter" ? "Opening your lecture" : "Joining your lecture"}</h1>
          <p className="lecture-hall-join-pending-title">{pendingJoin.title}</p>
          <div className="lecture-hall-join-progress"><span/></div>
          <p className="lecture-hall-join-pending-copy">Securing your access and preparing the meeting room. This may take a moment on a slower connection.</p>
          <span className="lecture-hall-join-pending-foot">Please keep this page open</span>
        </div>
      </div> : !joinSession ? <>
        <header className="lecture-hall-hero">
          <div className="lecture-hall-hero-copy">
            <span className="lecture-hall-eyebrow">LIVE LEARNING</span>
            <h1>Lecture Hall</h1>
            <p>Teach live, share a board and quiz your class.</p>
            <div className="lecture-hall-hero-actions">
              {canCreate && <button type="button" className="lecture-hall-primary" onClick={() => setCreateOpen(true)}>＋ Create lecture</button>}
              <span className="lecture-hall-capacity"><i/> Up to 100 participants</span>
            </div>
          </div>
        </header>


        <div className="lecture-hall-stat-grid" aria-label="Lecture overview">
          <article><span className="lecture-hall-stat-icon" aria-hidden="true">◉</span><div><strong>{allLive.length}</strong><span>Live now</span></div></article>
          <article><span className="lecture-hall-stat-icon" aria-hidden="true">▣</span><div><strong>{allUpcoming.length}</strong><span>Upcoming</span></div></article>
          <article><span className="lecture-hall-stat-icon" aria-hidden="true">✓</span><div><strong>{allPast.length}</strong><span>Past</span></div></article>
        </div>



        {pageError && <div className="lecture-hall-alert" role="alert">{pageError}<button type="button" onClick={() => setPageError("")}>Dismiss</button></div>}
        {notice && <div className="lecture-hall-notice" role="status">{notice}<button type="button" onClick={() => setNotice("")}>Dismiss</button></div>}
        {!providerReady && <div className="lecture-hall-setup-alert"><strong>Live lectures are temporarily unavailable.</strong><p>You can still browse scheduled and past lectures. Please try again shortly.</p></div>}

        <div className="lecture-hall-section-heading">
          <div><h2>Sessions</h2></div>
          <div className="lecture-hall-heading-actions">
            <button type="button" className="lecture-hall-outline lecture-hall-refresh" onClick={() => void loadSessions()} disabled={loading} aria-label="Refresh lectures"><LectureHallIcon name="refresh"/> <span>Refresh</span></button>
          </div>
        </div>

        {sessions.length > 0 && <div className="lecture-hall-filters" role="search" aria-label="Search and filter lectures">
          <label className="lecture-hall-search" htmlFor="lecture-hall-search">
            <span aria-hidden="true">⌕</span>
            <input id="lecture-hall-search" type="search" value={sessionSearch}
              onChange={event => setSessionSearch(event.target.value)}
              placeholder="Search by lecture, topic or lecturer" autoComplete="off"/>
            {sessionSearch && <button type="button" onClick={() => setSessionSearch("")} aria-label="Clear lecture search">×</button>}
          </label>
          <div className="lecture-hall-filter-options" role="group" aria-label="Filter lectures by status">
            <button type="button" className={sessionStatusFilter === "all" ? "is-active" : ""} aria-pressed={sessionStatusFilter === "all"} onClick={() => setSessionStatusFilter("all")}>All <span>{sessions.length}</span></button>
            <button type="button" className={sessionStatusFilter === "live" ? "is-active" : ""} aria-pressed={sessionStatusFilter === "live"} onClick={() => setSessionStatusFilter("live")}>Live <span>{allLive.length}</span></button>
            <button type="button" className={sessionStatusFilter === "upcoming" ? "is-active" : ""} aria-pressed={sessionStatusFilter === "upcoming"} onClick={() => setSessionStatusFilter("upcoming")}>Upcoming <span>{allUpcoming.length}</span></button>
            <button type="button" className={sessionStatusFilter === "past" ? "is-active" : ""} aria-pressed={sessionStatusFilter === "past"} onClick={() => setSessionStatusFilter("past")}>Past <span>{allPast.length}</span></button>
          </div>
        </div>}
        {loading ? <div className="lecture-hall-empty-state"><span className="lecture-hall-spinner"/><strong>Loading lectures…</strong></div>
          : sessions.length === 0 ? <div className="lecture-hall-empty-state"><span className="lecture-hall-empty-icon">▣</span><h3>No lectures yet</h3><p>{canCreate ? "Create a lecture to invite your class." : "Lectures shared with you will appear here."}</p>{canCreate && <button type="button" className="lecture-hall-primary" onClick={() => setCreateOpen(true)}>＋ Create lecture</button>}</div>
          : filteredSessions.length === 0 ? <div className="lecture-hall-empty-state lecture-hall-filter-empty"><span className="lecture-hall-empty-icon">⌕</span><h3>No lectures found</h3><p>Try another search or clear the filters.</p><button type="button" className="lecture-hall-outline" onClick={() => { setSessionSearch(""); setSessionStatusFilter("all"); }}>Clear filters</button></div>
          : <div className="lecture-hall-session-groups">
              {live.length > 0 && <section><div className="lecture-hall-subheading"><h3>Happening now</h3><span>{live.length} live</span></div><div className="lecture-hall-session-grid">{live.map(item => <LectureSessionCard key={item.id} session={item} onJoin={() => void joinLecture(item.id)} onInvite={() => void renewInvite(item)} onSaveRecording={() => void saveLectureRecordingToDrive(item.id)} onWatchRecording={() => void watchLectureRecording(item.id, item.title)} savingCopy={driveCopyBusyId === item.id} busy={joinBusyId === item.id}/>)}</div></section>}
              {upcoming.length > 0 && <section><div className="lecture-hall-subheading"><h3>Coming up</h3><span>{upcoming.length} scheduled</span></div><div className="lecture-hall-session-grid">{upcoming.map(item => <LectureSessionCard key={item.id} session={item} onJoin={() => void joinLecture(item.id)} onInvite={() => void renewInvite(item)} onSaveRecording={() => void saveLectureRecordingToDrive(item.id)} onWatchRecording={() => void watchLectureRecording(item.id, item.title)} savingCopy={driveCopyBusyId === item.id} busy={joinBusyId === item.id}/>)}</div></section>}
              {past.length > 0 && <section className="lecture-hall-history" id="lecture-hall-history" aria-labelledby="lecture-hall-history-title">
                <div className="lecture-hall-subheading lecture-hall-history-heading">
                  <div><h3 id="lecture-hall-history-title">Past lectures</h3></div>
                  <label className="lecture-hall-history-picker"><span>Select a past lecture</span>
                    <select value={selectedPastLecture?.id || ""} onChange={event => setSelectedPastLectureId(event.target.value)} aria-label="Select a past lecture">
                      {past.map(item => <option key={item.id} value={item.id}>{item.title} · {new Date(item.ends_at * 1000).toLocaleDateString("en-GB")}</option>)}
                    </select>
                  </label>
                </div>
                {selectedPastLecture && <article className="lecture-hall-history-detail">
                  <div className="lecture-hall-history-meta">
                    <div><span className={"lecture-hall-session-status status-" + selectedPastLecture.status}>{selectedPastLecture.status === "cancelled" ? "CANCELLED" : "ENDED"}</span><strong>{selectedPastLecture.title}</strong><small>{selectedPastLecture.lecturer_name} · {new Date(selectedPastLecture.ends_at * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</small></div>
                    {selectedPastLecture.recording_url && <span className="lecture-hall-history-ready">Recording available</span>}
                  </div>
                  <div className="lecture-hall-history-player">
                    {selectedPastLecture.recording_url
                      ? <video controls playsInline preload="metadata" src={selectedPastLecture.recording_url}>Your browser does not support in-app video playback.</video>
                      : <div className="lecture-hall-history-no-video"><span aria-hidden="true">▣</span><strong>No recording for this lecture</strong><small>This session ended without a video recording being saved.</small></div>}
                  </div>
                  {selectedPastLecture.recording_url && <div className="lecture-hall-history-actions">
                    <a className="lecture-hall-history-action" href={selectedPastLecture.recording_url + "?download=1"}>↓ Download video</a>
                    {selectedPastLecture.recording_drive_copy_status === "completed" && selectedPastLecture.recording_drive_copy_url
                      ? <a className="lecture-hall-history-action" href={selectedPastLecture.recording_drive_copy_url} target="_blank" rel="noreferrer">Open my Drive copy</a>
                      : <button type="button" className="lecture-hall-history-action" onClick={() => void saveLectureRecordingToDrive(selectedPastLecture.id)} disabled={driveCopyBusyId === selectedPastLecture.id || ["queued", "processing", "retry"].includes(selectedPastLecture.recording_drive_copy_status || "")}>{driveCopyBusyId === selectedPastLecture.id || ["queued", "processing", "retry"].includes(selectedPastLecture.recording_drive_copy_status || "") ? "Saving copy…" : "Save a Drive copy"}</button>}
                    {selectedPastLecture.recording_expires_at && <small>Temporary ClerkMe copy available until {new Date(selectedPastLecture.recording_expires_at * 1000).toLocaleString("en-GB")}</small>}
                  </div>}
                </article>}
              </section>}
            </div>}



                <p className="lecture-hall-footnote">Use fictional or de-identified cases only.</p>
      </> : <div className={"lecture-hall-live-workspace" + (meetingState === "joined" ? " is-live" : "")}>
        <div className="lecture-hall-live-topbar">
          <button type="button" className="lecture-hall-back" onClick={() => backToLectureHall()}><LectureHallIcon name="back"/> <span>Back to Lecture Hall</span></button>
          <div><span className="lecture-hall-eyebrow">VIRTUAL LECTURE HALL</span><strong>{joinSession.title}</strong></div>
          <div className="lecture-hall-live-top-actions"><span className={"lecture-hall-live-status" + (meetingState === "joined" ? " is-live" : "")}><i/>{lectureMeetingStateLabel(meetingState)}</span>{joinSession.role === "presenter" && <button type="button" className="lecture-hall-end-button" disabled={hostBusy} onClick={() => void endLecture()}>{hostBusy ? "Ending…" : "End lecture"}</button>}</div>
        </div>
        {meetingError && <div className="lecture-hall-alert" role="alert">{meetingError}<button type="button" onClick={() => setMeetingError("")}>Dismiss</button></div>}
        {meetingState === "error" && joinSession && <div className="lecture-hall-retry-panel"><strong>The room did not finish loading.</strong><p>Your lecture access is still available. Retry the connection without leaving the lecture.</p><button type="button" className="lecture-hall-primary" onClick={() => setJoinSession(current => current ? { ...current } : current)}>Retry connection</button></div>}
        <div className="lecture-hall-live-grid">
          <div className="lecture-hall-main-column">
            <div className={"lecture-hall-meeting-card" + (presentationMode === "whiteboard" ? " is-whiteboard-active" : "")} hidden={meetingState === "ended"}>
              {meetingBusy && <div className="lecture-hall-meeting-loading"><span className="lecture-hall-spinner"/><strong>Preparing your lecture room…</strong></div>}
              <div className="lecture-hall-meeting-mount" ref={meetingMountRef}/>
              {meetingState === "joined" && <>
                <div className="lecture-hall-presentation-switcher" aria-label="Presentation mode">
                  <div><span>LIVE PRESENTATION</span><strong>{presentationMode === "whiteboard" ? "Whiteboard" : "Screen and video"}</strong></div>
                  {joinSession.role === "presenter"
                    ? <div className="lecture-hall-presentation-mode-actions" role="group" aria-label="Switch presentation">
                        <button type="button" className={presentationMode === "screen" ? "is-active" : ""} aria-pressed={presentationMode === "screen"} onClick={() => void changePresentationMode("screen")}>Screen</button>
                        <button type="button" className={presentationMode === "whiteboard" ? "is-active" : ""} aria-pressed={presentationMode === "whiteboard"} onClick={() => void changePresentationMode("whiteboard")}>Whiteboard</button>
                      </div>
                    : <span className="lecture-hall-presentation-live-label">The lecturer is presenting the {presentationMode === "whiteboard" ? "whiteboard" : "screen"}</span>}
                  {joinSession.role === "viewer" && <button type="button" className="lecture-hall-join-stage-button" onClick={() => void joinStageDirectly()} disabled={stageJoining} title={stageJoined ? "Leave the speaking stage" : "Join the speaking stage. Lecturer approval is not required."}>{stageJoining ? "Updating…" : stageJoined ? "Leave stage" : "Join stage"}</button>}
                  {joinSession.role === "presenter" && (!stageJoined || !presenterVideoReady) && <button type="button" className="lecture-hall-join-stage-button" onClick={() => void presenterStageJoinRef.current?.()} disabled={stageJoining} title="Connect your camera to the lecture stage">{stageJoining ? "Connecting…" : "Connect camera"}</button>}
                </div>
                {presentationMode === "whiteboard" && <section className="lecture-hall-whiteboard-stage" aria-label="Shared lecture whiteboard">
                  <div className="lecture-hall-whiteboard-heading">
                    <div><span>CLERKME WHITEBOARD</span><strong>{activePage.title}</strong></div>
                    <span className={"lecture-hall-save-state" + (boardStatus === "Saved" ? " is-saved" : "")}>{canEditBoard ? boardStatus : "VIEW ONLY"}</span>
                  </div>
                  {canEditBoard && <div className="lecture-hall-board-toolbar lecture-hall-presentation-toolbar">
                    <button type="button" className={boardTool === "pen" ? "is-selected" : ""} onClick={() => setBoardTool("pen")}><LectureHallIcon name="pen"/> Pen</button>
                    <button type="button" className={boardTool === "highlighter" ? "is-selected" : ""} onClick={() => setBoardTool("highlighter")}><LectureHallIcon name="highlighter"/> Highlight</button>
                    <button type="button" className={boardTool === "eraser" ? "is-selected" : ""} onClick={() => setBoardTool("eraser")}><LectureHallIcon name="eraser"/> Eraser</button>
                    <label className="lecture-hall-board-colour" title="Pen colour"><input type="color" value={boardColour} onChange={event => setBoardColour(event.target.value)} aria-label="Pen colour"/></label>
                    <button type="button" className="lecture-hall-clear-board" onClick={clearBoard}><LectureHallIcon name="clear"/> Clear board</button>
                  </div>}
                  <div className={"lecture-hall-canvas-wrap lecture-hall-presentation-canvas" + (canEditBoard ? "" : " is-readonly")}>
                    <canvas ref={canvasRef} onPointerDown={startStroke} onPointerMove={moveStroke} onPointerUp={finishStroke} onPointerCancel={finishStroke} onPointerLeave={event => { if (activeStrokeRef.current && event.buttons === 0) finishStroke(); }} aria-label={canEditBoard ? "Shared lecture whiteboard drawing surface" : "Read-only lecture whiteboard"}/>
                  </div>
                  <footer className="lecture-hall-board-footer"><span>{activePage.strokes.length} marks on this page</span><span>{canEditBoard ? "Your writing is shared with the class" : "The lecturer controls who can write"}</span></footer>
                </section>}
              </>}
            </div>
            {meetingState === "ended" && <div className="lecture-hall-empty-state"><h3>Lecture ended</h3><p>{meetingError || "This live session is now closed."}</p><button type="button" className="lecture-hall-primary" onClick={() => void leaveLecture()}>Return to Lecture Hall</button></div>}
          </div>
          <aside className={"lecture-hall-side-column" + (toolsOpen ? "" : " is-hidden")} aria-label="Lecture tools and recording">
            <header className="lecture-hall-tools-header">
              <div><span>CLERKME VIRTUAL CLASSROOM</span><strong>Learning workspace</strong></div>
              <button type="button" onClick={() => setToolsOpen(false)} aria-label="Hide learning workspace" title="Hide tools">×</button>
            </header>
            {(joinSession.role === "presenter" || recordingStatus !== "not_recorded") && <details className="lecture-hall-recording-details">
              <summary><span>Recording &amp; storage</span><small>{recordingStatus === "recording" ? "Recording live" : recordingStatus === "ready" ? "Recording ready" : "Recording settings"}</small></summary>
              <section className="lecture-hall-recording-panel" aria-label="Lecture recording">
              <div className="lecture-hall-recording-copy">
                <span className="lecture-hall-eyebrow">LECTURE RECORDING</span>
                <strong>{recordingStatus === "recording" ? "Recording in progress" : recordingStatus === "uploading" ? "Transferring recording" : recordingStatus === "sharing" ? "Preparing student access" : recordingStatus === "ready" ? "Recording ready" : recordingStatus === "error" ? "Recording needs attention" : "Record this lecture"}</strong>
                <p>{recordingStatus === "recording"
                  ? "Audio, video and shared screen content are being recorded."
                  : recordingStatus === "uploading" || recordingStatus === "sharing"
                    ? "ClerkMe is preparing the private playback copy and the lecturer's permanent Drive copy."
                    : recordingStatus === "ready"
                      ? (recordingFileName || "The lecture is ready to watch inside ClerkMe. The lecturer's Google Drive stores the permanent master copy.")
                      : recordingStatus === "error"
                        ? (recordingError || "The recording could not be delivered.")
                        : joinSession.role === "presenter"
                          ? "Connect your Google Drive here. ClerkMe saves the permanent master copy in your Drive; students who joined can watch securely in ClerkMe."
                          : "The lecturer has not started a recording. Once ready, play it in ClerkMe. You do not need to connect Google Drive."}</p>
                <small>Everyone in the room must be informed before recording. Use fictional or de-identified clinical material only.</small>
                {recordingError && recordingStatus !== "error" && <small className="lecture-hall-recording-error">{recordingError}</small>}
              </div>
              {joinSession.role === "presenter" && <div className="lecture-hall-host-drive-panel" aria-label="Lecturer's Google Drive storage">
                 <div>
                   <span className="lecture-hall-eyebrow">HOST RECORDING STORAGE</span>
                   <strong>{driveLoading ? "Checking Google Drive…" : driveConnected ? "Google Drive connected" : "Connect your Google Drive"}</strong>
                   <p>{driveConnected ? "Connected as " + (driveEmail || "your Google account") + ". ClerkMe copies lecture videos here only after the presenter manually starts and stops a recording. Students watch in ClerkMe." : "Connect once to keep the permanent master recording in your Drive. Drive receives a copy only after the presenter presses Record and confirms. Students will not need their own Google Drive."}</p>
                   {hostDriveError && <small className="lecture-hall-recording-error">{hostDriveError}</small>}
                 </div>
                 <div className="lecture-hall-host-drive-actions">
                   <span className={"lecture-hall-host-drive-status" + (hostDriveSaved ? " is-saved" : "")}>{hostDriveSaved ? "Permanent copy saved" : ["queued", "processing", "retry"].includes(hostDriveStatus) ? "Drive copy " + hostDriveStatus : "ClerkMe playback copy"}</span>
                   <button type="button" className="lecture-hall-outline" onClick={() => void connectHostGoogleDrive()} disabled={driveLoading}>{driveLoading ? "Checking…" : driveConnected ? "Refresh Drive" : "Connect Google Drive"}</button>
                   {recordingStatus === "ready" && !hostDriveSaved && !["queued", "processing"].includes(hostDriveStatus) && <button type="button" className="lecture-hall-outline" onClick={() => void setLectureRecording("save-to-drive")} disabled={recordingBusy}>{recordingBusy ? "Saving…" : driveConnected ? "Save recording to host Drive" : "Connect & save recording"}</button>}
                   {hostDriveSaved && hostDriveUrl && <a className="lecture-hall-outline" href={hostDriveUrl} target="_blank" rel="noreferrer">Open host Drive copy</a>}
                 </div>
               </div>}
               <div className="lecture-hall-recording-actions">
                {recordingStatus === "ready" && recordingUrl && <button type="button" className="lecture-hall-primary lecture-hall-recording-watch" onClick={() => openRecordingPlayback({ title: joinSession.title, url: recordingSegments[0]?.watchUrl || recordingUrl, downloadUrl: recordingSegments[0]?.downloadUrl || recordingDownloadUrl, segments: recordingSegments.map(segment => ({ url: segment.watchUrl, downloadUrl: segment.downloadUrl, durationSeconds: segment.durationSeconds })) })}>▶ Watch in ClerkMe</button>}
                {recordingStatus === "ready" && recordingDownloadUrl && <a className="lecture-hall-outline" href={recordingDownloadUrl}>Download first section</a>}
                {recordingStatus === "ready" && joinSession.role === "viewer" && recordingDriveCopyStatus === "completed" && recordingDriveCopyUrl
                  ? <a className="lecture-hall-outline" href={recordingDriveCopyUrl} target="_blank" rel="noreferrer">Open my Drive copy</a>
                  : recordingStatus === "ready" && joinSession.role === "viewer" && <button type="button" className="lecture-hall-outline" onClick={() => void setLectureRecording("save-to-drive")} disabled={recordingBusy || ["queued", "processing", "retry"].includes(recordingDriveCopyStatus)}>{recordingBusy || ["queued", "processing", "retry"].includes(recordingDriveCopyStatus) ? "Preparing Drive copy…" : "Save to my Google Drive"}</button>}
                {recordingExpiresAt && !hostDriveSaved && <small className="lecture-hall-recording-expiry">Temporary video expires {new Date(recordingExpiresAt * 1000).toLocaleString("en-GB")}</small>}
                {recordingDriveCopyError && <small className="lecture-hall-recording-error">{recordingDriveCopyError}</small>}
              </div>
              </section>
            </details>}
            <section className="lecture-hall-learning-tools">
              <div className="lecture-hall-tool-tabs" role="tablist" aria-label="Lecture tools">
                <button type="button" role="tab" aria-selected={activeTab === "notes"} className={activeTab === "notes" ? "is-active" : ""} onClick={() => setActiveTab("notes")}><span className="lecture-hall-tool-tab-symbol" aria-hidden="true">✎</span><span>Notes</span></button>
                <button type="button" role="tab" aria-selected={activeTab === "stage"} className={activeTab === "stage" ? "is-active" : ""} onClick={() => setActiveTab("stage")}><LectureHallIcon name="stage"/><span>Overview</span></button>
                <button type="button" role="tab" aria-selected={activeTab === "quiz"} className={activeTab === "quiz" ? "is-active" : ""} onClick={() => setActiveTab("quiz")}><LectureHallIcon name="quiz"/><span>Quiz</span></button>
                <button type="button" role="tab" aria-selected={activeTab === "questions"} className={activeTab === "questions" ? "is-active" : ""} onClick={() => setActiveTab("questions")}><LectureHallIcon name="questions"/><span>Q&amp;A</span></button>
                <button type="button" role="tab" aria-selected={activeTab === "people"} className={activeTab === "people" ? "is-active" : ""} onClick={() => { setActiveTab("people"); if (joinSession.role === "presenter") { void loadAttendance(); } }}><LectureHallIcon name="people"/><span>People</span></button>
              </div>
              <div className="lecture-hall-tool-content">
              {activeTab === "notes" && <section className="lecture-hall-notes-panel">
                <header className="lecture-hall-notes-heading"><div><span className="lecture-hall-eyebrow">YOUR PRIVATE WORKSPACE</span><h2>Lecture notes</h2><p>Capture key points, questions and follow-up tasks while you listen.</p></div><span className={"lecture-hall-notes-save" + (notesSaved ? " is-saved" : "")}>{notesSaved ? "Saved on this device" : "Saving…"}</span></header>
                <textarea className="lecture-hall-notes-editor" value={lectureNotes} onChange={event => { setLectureNotes(event.target.value); setNotesSaved(false); }} maxLength={12000} placeholder={"Start taking notes…\n\n• Key concepts\n• Important examples\n• Questions to revisit"} aria-label="Private lecture notes"/>
                <footer className="lecture-hall-notes-footer"><span>Private to you · Automatically saved on this device</span><button type="button" onClick={() => { setLectureNotes(""); setNotesSaved(false); }}>Clear notes</button></footer>
              </section>}
              {activeTab === "stage" && <div className="lecture-hall-stage-info"><div><span className="lecture-hall-eyebrow">LIVE CLASSROOM</span><h2>Welcome to the lecture</h2><p>{joinSession.role === "presenter" ? "Switch the main presentation between Screen and Whiteboard above. Use Quiz, Q&A and People to engage your class." : "Follow the lecturer's screen or whiteboard, answer live quizzes and send questions to the lecturer. Join the speaking stage yourself whenever you want to use your microphone or camera; no approval is required."}</p></div><span className="lecture-hall-viewer-note">{joinSession.role === "presenter" ? "LECTURER MODE" : "VIEWER MODE"}</span></div>}

              {activeTab === "quiz" && <section className="lecture-hall-quiz-panel">
                <header className="lecture-hall-board-heading"><div><span className="lecture-hall-eyebrow">ACTIVE RECALL</span><h2>Live knowledge check</h2><p>Answer the lecturer's question and receive your score immediately.</p></div>{joinSession.role === "presenter" && <button type="button" className="lecture-hall-primary" onClick={() => setQuizCreateOpen(true)}>＋ Launch quiz</button>}</header>
                {quizLoading ? <div className="lecture-hall-inline-loading">Checking for a live quiz…</div> : !quiz ? <div className="lecture-hall-tool-empty"><span>☑</span><strong>No active quiz</strong><p>{joinSession.role === "presenter" ? "Launch a quick single-best-answer question for your students." : "The lecturer has not launched a quiz yet. Check back during the session."}</p>{joinSession.role === "presenter" && <button type="button" className="lecture-hall-primary" onClick={() => setQuizCreateOpen(true)}>Create a live quiz</button>}</div>
                  : <div className="lecture-hall-live-quiz"><div className="lecture-hall-quiz-meta"><span>LIVE QUIZ</span><span>{Math.max(0, Math.ceil((quiz.endsAt - Date.now() / 1000) / 60))} min remaining</span></div><h3>{quiz.title}</h3>{quiz.questions.map((question, index) => <fieldset className="lecture-hall-question-card" key={question.id}><legend><strong>Question {index + 1}</strong><span>{question.prompt}</span></legend>{question.options.map(option => <label key={option.id} className={quizAnswers[question.id] === option.id ? "is-picked" : ""}><input type="radio" name={question.id} value={option.id} checked={quizAnswers[question.id] === option.id} disabled={quiz.submitted || quiz.expired || joinSession.role === "presenter"} onChange={() => setQuizAnswers(current => ({ ...current, [question.id]: option.id }))}/><span>{option.text}</span></label>)}</fieldset>)}{quiz.result ? <div className="lecture-hall-quiz-result"><strong>{quiz.result.score} / {quiz.result.total}</strong><span>Your score</span></div> : quiz.expired ? <p className="lecture-hall-inline-notice">This quiz has closed.</p> : joinSession.role === "viewer" ? <button type="button" className="lecture-hall-primary" disabled={quizSubmitting || Object.keys(quizAnswers).length === 0} onClick={() => void submitQuiz()}>{quizSubmitting ? "Submitting…" : "Submit answers"}</button> : <p className="lecture-hall-inline-notice">Students can now submit their answers. The answer key stays private.</p>}</div>}
              </section>}

              {activeTab === "questions" && <section className="lecture-hall-questions-panel"><header className="lecture-hall-board-heading"><div><span className="lecture-hall-eyebrow">CLASS DISCUSSION</span><h2>Questions &amp; answers</h2><p>Keep questions focused on the topic so the lecturer can address them.</p></div></header>
                {joinSession.role === "viewer" && <form className="lecture-hall-ask-form" onSubmit={sendQuestion}><input value={questionDraft} onChange={event => setQuestionDraft(event.target.value)} maxLength={500} placeholder="Ask the lecturer a question…" required/><button type="submit" disabled={questionBusy || questionDraft.trim().length < 4}>{questionBusy ? "Sending…" : "Send"}</button></form>}
                <div className="lecture-hall-question-list">{questions.length === 0 ? <div className="lecture-hall-tool-empty"><span>?</span><strong>No questions yet</strong><p>Questions from the class will appear here.</p></div> : questions.map(item => <article key={item.id} className={"lecture-hall-live-question" + (item.status !== "open" ? " is-closed" : "")}><div className="lecture-hall-question-person"><strong>{item.display_name}</strong><span>{item.status === "open" ? "Needs an answer" : item.status}</span></div><p>{item.question}</p>{joinSession.role === "presenter" && item.status === "open" && <div className="lecture-hall-question-actions"><button type="button" onClick={() => void moderateQuestion(item, "answered")}>Mark answered</button><button type="button" onClick={() => void moderateQuestion(item, "dismissed")}>Dismiss</button></div>}</article>)}</div>
              </section>}

              {activeTab === "people" && <section className="lecture-hall-people-panel">
                <header className="lecture-hall-board-heading"><div><span className="lecture-hall-eyebrow">CLASS REGISTER</span><h2>People in this lecture</h2><p>Invite a student to the stage to speak or show their camera. Whiteboard writing is managed separately for each student.</p></div>{joinSession.role === "presenter" && <div className="lecture-hall-attendance-actions"><button type="button" className="lecture-hall-outline" onClick={() => { void loadAttendance(); }} disabled={attendeesLoading}>↻ Refresh register</button><button type="button" className="lecture-hall-primary" onClick={exportAttendance} disabled={!attendees.length}>↓ Export CSV</button></div>}</header>
                {joinSession.role === "presenter" ? <>
                  <div className="lecture-hall-attendance-list">{attendeesLoading ? <p>Loading attendance…</p> : attendees.map(item => {
                    const boardAllowed = boardWriterIds.includes(item.user_id);
                    const stageParticipant = findRtkParticipant(item.user_id);
                    const onStage = String(stageParticipant?.stageStatus || "").toUpperCase() === "ON_STAGE";
                    const stageInvited = stageInvitedIds.includes(item.user_id);
                    const stageBusy = stageActionBusyId === item.user_id;

                    return <div className="lecture-hall-attendance-row" key={item.user_id}>
                      <span className="lecture-hall-person-avatar">{item.full_name?.[0] || "S"}</span>
                      <span className="lecture-hall-attendance-name"><strong>{item.full_name}</strong><small>{item.participant_role === "presenter" ? "Lecturer" : "Student"} · {item.join_count} {item.join_count === 1 ? "visit" : "visits"}</small></span>
                      <span className="lecture-hall-attendance-time">{formatDuration(Number(item.attended_seconds) || 0)}</span>
                      <span className={item.active_since ? "lecture-hall-person-live" : "lecture-hall-person-away"}>{item.active_since ? "In room" : "Away"}</span>
                      {item.participant_role !== "presenter" && <div className="lecture-hall-participant-permissions">
                        <button type="button" onClick={() => void (onStage || stageInvited ? removeStudentFromStage(item.user_id) : inviteStudentToStage(item.user_id))} disabled={!item.active_since || stageBusy}>{stageBusy ? "Updating…" : onStage || stageInvited ? "Remove from stage" : "Invite to speak"}</button>
                        <button type="button" className="is-secondary" onClick={() => void toggleBoardWriter(item.user_id, !boardAllowed)} disabled={!item.active_since || boardWriterBusyId === item.user_id}>{boardWriterBusyId === item.user_id ? "Updating…" : boardAllowed ? "Revoke writing" : "Allow writing"}</button>
                      </div>}
                    </div>;
                  })}</div>
                  <p className="lecture-hall-inline-notice">Use Invite to speak to bring a student onto the stage, or grant whiteboard writing separately. Students can still mute or turn off their camera themselves.</p>
                </> : <div className="lecture-hall-tool-empty"><span>♧</span><strong>Participant register</strong><p>You control your microphone and camera. The lecturer may invite you to speak or give you access to write on the shared whiteboard.</p></div>}
              </section>}
              </div>
            </section>
          </aside>
        </div>
        {meetingState === "joined" && !toolsOpen && <button type="button" className="lecture-hall-tools-reopen" onClick={() => setToolsOpen(true)}><span aria-hidden="true">☷</span> Class tools</button>}
        <p className="lecture-hall-privacy-note">For privacy, use fictional or de-identified clinical cases only. Keep patient-identifiable information out of the live stage, screen share and chat.</p>
      </div>}

      {recordingPlayback && <div className="lecture-hall-playback-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) closeRecordingPlayback(); }}>
        <section className="lecture-hall-playback-modal" role="dialog" aria-modal="true" aria-label={"Recording: " + recordingPlayback.title} data-lecture-hall-dialog="true" tabIndex={-1}>
          <header><div><span>CLERKME RECORDING</span><strong>{recordingPlayback.title}</strong></div><button type="button" className="lecture-hall-playback-back" onClick={() => closeRecordingPlayback()} aria-label={joinSession ? "Back to the live lecture" : "Back to Lecture Hall"} title={joinSession ? "Back to lecture" : "Back to Lecture Hall"}>←</button></header>
          <video ref={playbackVideoRef} controls playsInline preload="metadata" src={recordingPlayback.segments?.[recordingPlayback.activeIndex || 0]?.url || recordingPlayback.url} onEnded={() => setRecordingPlayback(current => current && current.segments && (current.activeIndex || 0) < current.segments.length - 1 ? { ...current, activeIndex: (current.activeIndex || 0) + 1 } : current)}>Your browser does not support in-app video playback.</video>
          <footer><span>{recordingPlayback.segments?.length ? "Continuous playback" : "Secure playback in ClerkMe"}</span><a href={recordingPlayback.segments?.[recordingPlayback.activeIndex || 0]?.downloadUrl || recordingPlayback.downloadUrl}>Download this section</a></footer>
        </section>
      </div>}

      {createOpen && <div className="lecture-hall-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !creating) setCreateOpen(false); }}>
        <form className="lecture-hall-modal" role="dialog" aria-modal="true" aria-labelledby="lecture-hall-create-title" data-lecture-hall-dialog="true" tabIndex={-1} onSubmit={createLecture}>
          <header><div><span className="lecture-hall-eyebrow">PLAN YOUR CLASS</span><h2 id="lecture-hall-create-title">Create a lecture</h2><p>Set the topic, schedule and class size. You can invite students immediately afterwards.</p></div><button type="button" onClick={() => setCreateOpen(false)} aria-label="Close" disabled={creating}>×</button></header>
          <label>Lecture title<input required minLength={3} maxLength={100} value={createTitle} onChange={event => setCreateTitle(event.target.value)} placeholder="e.g. Paediatrics — neonatal jaundice"/></label>
          <label>Topic or unit<input maxLength={100} value={createTopic} onChange={event => setCreateTopic(event.target.value)} placeholder="e.g. Neonatology"/></label>
          <label>Short description<textarea rows={3} maxLength={500} value={createDescription} onChange={event => setCreateDescription(event.target.value)} placeholder="What will students learn?"/></label>
          <div className="lecture-hall-form-grid"><label>Start date and time<input type="datetime-local" required value={createStart} min={localDateTimeInput(new Date())} onChange={event => setCreateStart(event.target.value)}/></label><label>Duration<select value={createDuration} onChange={event => setCreateDuration(event.target.value)}><option value="30">30 minutes</option><option value="45">45 minutes</option><option value="60">1 hour</option><option value="90">1 hour 30 minutes</option><option value="120">2 hours</option><option value="180">3 hours</option><option value="240">4 hours</option></select></label><label>Maximum class size<select value={createCapacity} onChange={event => setCreateCapacity(event.target.value)}><option value="25">25 participants</option><option value="50">50 participants</option><option value="100">100 participants</option></select></label><label>Who can join?<select value={createVisibility} onChange={event => setCreateVisibility(event.target.value as "invite" | "public")}><option value="invite">Invitation link only</option><option value="public">All signed-in ClerkME users</option></select></label></div>
          {pageError && <p className="lecture-hall-form-error" role="alert">{pageError}</p>}
          <footer><button type="button" className="lecture-hall-outline" onClick={() => setCreateOpen(false)} disabled={creating}>Cancel</button><button type="submit" className="lecture-hall-primary" disabled={creating || !providerReady}>{creating ? "Creating…" : "Create lecture & invite"}</button></footer>
        </form>
      </div>}

      {inviteDialog && <div className="lecture-hall-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setInviteDialog(false); }}>
        <section className="lecture-hall-modal lecture-hall-invite-modal" role="dialog" aria-modal="true" aria-labelledby="lecture-hall-invite-title" data-lecture-hall-dialog="true" tabIndex={-1}>
          <header><div><span className="lecture-hall-eyebrow">SHARE WITH YOUR CLASS</span><h2 id="lecture-hall-invite-title">Lecture invitation</h2><p>{inviteTitle}. Students must sign in to ClerkME before joining.</p></div><button type="button" onClick={() => setInviteDialog(false)} aria-label="Close">×</button></header>
          <label>Invitation link<input readOnly value={inviteUrl} onFocus={event => event.currentTarget.select()} onClick={event => event.currentTarget.select()}/></label>
          <p className="lecture-hall-modal-help">Keep this link private. Anyone who has it can join while the lecture is active and seats remain.</p>
          {copyMessage && <p className="lecture-hall-inline-notice" role="status">{copyMessage}</p>}
          <footer><button type="button" className="lecture-hall-outline" onClick={() => setInviteDialog(false)}>Close</button><button type="button" className="lecture-hall-primary" onClick={async () => { try { await navigator.clipboard.writeText(inviteUrl); setCopyMessage("Invitation link copied."); } catch { setCopyMessage("Select the link above and copy it manually."); } }}>Copy invitation link</button></footer>
        </section>
      </div>}

      {quizCreateOpen && <div className="lecture-hall-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !quizSubmitting) setQuizCreateOpen(false); }}>
        <form className="lecture-hall-modal lecture-hall-quiz-modal" role="dialog" aria-modal="true" aria-labelledby="lecture-hall-quiz-title" data-lecture-hall-dialog="true" tabIndex={-1} onSubmit={createQuiz}>
          <header><div><span className="lecture-hall-eyebrow">LIVE ASSESSMENT</span><h2 id="lecture-hall-quiz-title">Launch a quick quiz</h2><p>Create a single-best-answer question. ClerkME scores student responses automatically.</p></div><button type="button" onClick={() => setQuizCreateOpen(false)} aria-label="Close" disabled={quizSubmitting}>×</button></header>
          <label>Quiz title<input value={quizTitle} onChange={event => setQuizTitle(event.target.value)} required maxLength={100}/></label>
          <section className="lecture-hall-ai-question">
            <div className="lecture-hall-ai-question-heading"><span className="lecture-hall-eyebrow">CLERKME AI QUESTION WRITER</span><h3>Draft a question from your teaching material</h3><p>Upload your slides or notes, or paste text. ClerkMe extracts the source content and creates a draft SBA for you to review before it reaches students.</p></div>
            <label>Clinical unit<select value={aiQuizUnit} onChange={event => setAiQuizUnit(event.target.value)}><option value="general-medicine">General medicine</option><option value="surgery">Surgery</option><option value="paediatrics">Paediatrics</option><option value="obstetrics-gynaecology">Obstetrics &amp; gynaecology</option><option value="emergency">Emergency medicine</option><option value="psychiatry">Psychiatry</option><option value="community-medicine">Community medicine</option><option value="orthopaedics">Orthopaedics</option></select></label>
            <div className="lecture-hall-ai-upload-row">
              <div><strong>Use a teaching file</strong><span>PDF, PowerPoint, Word, Excel, text files or images · up to 20 MB</span></div>
              <button type="button" className="lecture-hall-ai-upload-button" onClick={() => aiQuizFileInputRef.current?.click()} disabled={aiQuizFileBusy || aiQuizBusy}>{aiQuizFileBusy ? "Reading material…" : aiQuizFileName ? "Replace file" : "＋ Upload material"}</button>
              <input ref={aiQuizFileInputRef} className="lecture-hall-ai-file-input" type="file" accept={STUDY_FILE_ACCEPT} aria-label="Upload lecture material for AI question generation" onChange={event => { const file = event.currentTarget.files?.[0]; if (file) void readAiQuizMaterial(file); event.currentTarget.value = ""; }}/>
            </div>
            {aiQuizFileName && <div className="lecture-hall-ai-file-ready"><span className="lecture-hall-ai-file-icon" aria-hidden="true">▤</span><div><strong>{aiQuizFileName}</strong><small>Source text extracted and ready for question generation</small></div><button type="button" onClick={() => { setAiQuizFileName(""); setAiQuizSource(""); setAiQuizSourceNotice(""); }} disabled={aiQuizBusy}>Remove</button></div>}
            {aiQuizSourceNotice && <p className="lecture-hall-ai-source-notice" role="status">{aiQuizSourceNotice}</p>}
            <label className="lecture-hall-ai-source-label">Lecture notes or extracted material<textarea rows={7} maxLength={42000} value={aiQuizSource} onChange={event => setAiQuizSource(event.target.value)} placeholder="Your extracted material will appear here. You can edit it, or paste at least 250 characters of lecture notes."/></label>
            <div className="lecture-hall-ai-source-meta"><span>Minimum 250 characters</span><span>{aiQuizSource.length.toLocaleString()} / 42,000</span></div>
            <button type="button" className="lecture-hall-ai-generate-button" onClick={() => void generateQuizQuestion()} disabled={aiQuizBusy || aiQuizFileBusy || aiQuizSource.trim().length < 250}>{aiQuizBusy ? "Generating question…" : "✦ Generate with AI"}</button>
          </section>
          <label>Question<textarea rows={3} value={quizPrompt} onChange={event => setQuizPrompt(event.target.value)} required maxLength={800} placeholder="Enter the question for your class…"/></label>
          <div className="lecture-hall-quiz-option-fields">{quizOptions.map((option, index) => <label key={index}><span>Option {String.fromCharCode(65 + index)}</span><input value={option} onChange={event => setQuizOptions(current => current.map((value, i) => i === index ? event.target.value : value))} required maxLength={240} placeholder={"Enter option " + String.fromCharCode(65 + index)}/><input type="radio" name="correctOption" checked={quizCorrect === String(index)} onChange={() => setQuizCorrect(String(index))} aria-label={"Mark option " + String.fromCharCode(65 + index) + " as correct"}/></label>)}</div>
          <label>Quiz duration<select value={quizDuration} onChange={event => setQuizDuration(event.target.value)}><option value="1">1 minute</option><option value="3">3 minutes</option><option value="5">5 minutes</option><option value="10">10 minutes</option><option value="15">15 minutes</option><option value="30">30 minutes</option></select></label>
          <footer><button type="button" className="lecture-hall-outline" onClick={() => setQuizCreateOpen(false)} disabled={quizSubmitting}>Cancel</button><button type="submit" className="lecture-hall-primary" disabled={quizSubmitting}>{quizSubmitting ? "Launching…" : "Launch quiz"}</button></footer>
        </form>
      </div>}
    </section>
  );
}


type LectureHallIconName = "back" | "stage" | "board" | "quiz" | "questions" | "people" | "pen" | "highlighter" | "eraser" | "clear" | "refresh";
function LectureHallIcon({ name }: { name: LectureHallIconName }) {
  const artwork = {
    back: <><path d="M19 12H5M12 19l-7-7 7-7"/></>,
    stage: <><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/><path d="m10 8 5 2.5-5 2.5z"/></>,
    board: <><rect x="3" y="3" width="18" height="15" rx="2"/><path d="M8 21h8M12 18v3M7 8h10M7 12h6"/></>,
    quiz: <><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 3.5V2h6v1.5M8 9h8M8 13l2 2 4-4M8 18h8"/></>,
    questions: <><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5 8.8 8.8 0 0 1-4-.95L3 21l1.9-4.5A8.4 8.4 0 0 1 4 12a8.5 8.5 0 0 1 8.5-8.5H13a8 8 0 0 1 8 8Z"/><path d="M10 9a2 2 0 1 1 3.6 1.2c-.7.9-1.6 1-1.6 2.3M12 16h.01"/></>,
    people: <><path d="M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2"/><circle cx="9.5" cy="7" r="4"/><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></>,
    pen: <><path d="m4 20 4.5-1 10-10a2.12 2.12 0 0 0-3-3l-10 10L4 20Z"/><path d="m14 7 3 3"/></>,
    highlighter: <><path d="m4 16 8-8 5 5-8 8H4z"/><path d="m12 8 3-3 5 5-3 3M3 21h18"/></>,
    eraser: <><path d="m7 21-5-5a2 2 0 0 1 0-3l9-9a2 2 0 0 1 3 0l8 8a2 2 0 0 1 0 3l-6 6z"/><path d="m9 9 8 8M14 21h7"/></>,
    clear: <><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v5M14 11v5"/></>,
    refresh: <><path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.6 9A7 7 0 0 1 18 6l2 6M4 12l2 6a7 7 0 0 0 12.4-3"/></>
  };
  return <svg className="lecture-hall-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{artwork[name]}</svg>;
}

function LectureSessionCard({ session, onJoin, onInvite, onSaveRecording, onWatchRecording, busy, savingCopy }: { session: LectureSession; onJoin: () => void; onInvite: () => void; onSaveRecording: () => void; onWatchRecording: () => void; busy: boolean; savingCopy: boolean }) {
  const host = session.member_role === "presenter";
  const alreadyJoined = Boolean(session.is_member);
  const opensAt = session.starts_at - 10 * 60;
  const waitingForWindow = session.status === "scheduled" && Date.now() / 1000 < opensAt;
  const full = !host && !alreadyJoined && session.participant_count >= session.max_participants;
  const closed = session.status === "ended" || session.status === "cancelled";
  const disabled = busy || closed || waitingForWindow || full;
  const actionLabel = busy ? "Preparing…"
    : closed ? "Lecture closed"
    : full ? "Class is full"
    : waitingForWindow ? (host ? "Open lecture" : "Join lecture")
    : session.status === "live" ? "Join live lecture →"
    : host ? "Open lecture →" : "Join lecture →";
  return <article className="lecture-hall-session-card">
    <div className="lecture-hall-session-card-top"><span className={"lecture-hall-session-status status-" + session.status}>{session.status === "live" ? "● Live now" : session.status === "scheduled" ? "Upcoming" : session.status}</span><span className="lecture-hall-session-cap">{session.participant_count}/{session.max_participants} seats</span></div>
    <h3>{session.title}</h3>
    {session.topic && <span className="lecture-hall-session-topic">{session.topic}</span>}
    <p>{session.description || "Join the lecturer and classmates for a focused learning session."}</p>
    <div className="lecture-hall-session-meta"><span>◷ {dateLabel(session.starts_at, session.timezone)}</span><span>♧ {session.lecturer_name}</span></div>
    <div className="lecture-hall-session-actions">
      <button type="button" className="lecture-hall-primary lecture-hall-session-join" onClick={onJoin} disabled={disabled} title={waitingForWindow ? "The room opens ten minutes before the scheduled start." : full ? "This lecture has reached its participant limit." : undefined}>{actionLabel}</button>
      {waitingForWindow && <small className="lecture-hall-session-join-note">Room opens {dateLabel(opensAt, session.timezone)} · 10 minutes before start</small>}
      {host && session.visibility === "invite" && !closed && <button type="button" className="lecture-hall-card-invite" onClick={onInvite}>Share invitation</button>}
      {session.recording_url && <>
        <button type="button" className="lecture-hall-card-invite" onClick={onWatchRecording}>▶ Watch in ClerkMe</button>
        {session.recording_url && <a className="lecture-hall-card-invite" href={session.recording_url + "?download=1"}>Download</a>}
        {session.recording_expires_at && session.recording_drive_copy_status === "completed" && session.recording_drive_copy_url
          ? <a className="lecture-hall-card-invite" href={session.recording_drive_copy_url} target="_blank" rel="noreferrer">My Drive copy</a>
          : session.recording_expires_at && <button type="button" className="lecture-hall-card-invite" onClick={onSaveRecording} disabled={savingCopy || ["queued", "processing", "retry"].includes(session.recording_drive_copy_status || "")}>{savingCopy || ["queued", "processing", "retry"].includes(session.recording_drive_copy_status || "") ? "Saving…" : "Save to Drive"}</button>}
        {session.recording_expires_at && <small className="lecture-hall-recording-expiry">Available until {new Date(session.recording_expires_at * 1000).toLocaleString("en-GB")}</small>}
      </>}
    </div>
  </article>;
}
