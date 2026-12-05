"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type PointerEvent } from "react";
import { friendlyMeetingError, loadRealtimeKit } from "./study-rooms";
import { extractStudyFile, STUDY_FILE_ACCEPT } from "../lib/file-text";
import "./lecture-hall.css";

type LectureSession = {
  id: string;
  title: string;
  description: string;
  topic: string;
  visibility: "invite" | "public";
  status: "scheduled" | "live" | "ended" | "cancelled";
  starts_at: number;
  ends_at: number;
  timezone: string;
  max_participants: number;
  lecturer_name: string;
  member_role: "presenter" | "viewer";
  participant_count: number;
  live_count: number;
  recording_status?: string;
  recording_url?: string | null;
  recording_file_name?: string | null;
  recording_expires_at?: number | null;
};
type JoinSession = {
  authToken: string;
  meetingId: string;
  title: string;
  role: "presenter" | "viewer";
  lectureId: string;
  expiresAt: number;
};
type MeetingLike = {
  join?: () => Promise<unknown>;
  leave?: () => Promise<unknown> | unknown;
  self?: {
    id?: string;
    name?: string;
    roomJoined?: boolean;
    roomState?: string;
    videoEnabled?: boolean;
    enableVideo?: () => Promise<unknown> | unknown;
    userId?: string;
    screenShareEnabled?: boolean;
    enableScreenShare?: () => Promise<unknown> | unknown;
    disableScreenShare?: () => Promise<unknown> | unknown;
    setVideoMiddlewareGlobalConfig?: (config: { disablePerFrameCanvasRendering?: boolean }) => Promise<unknown> | unknown;
    addVideoMiddleware?: (middleware: unknown) => Promise<unknown> | unknown;
    removeVideoMiddleware?: () => Promise<unknown> | unknown;
    setName?: (name: string) => Promise<unknown> | unknown;
    addListener?: (event: "roomJoined" | "roomLeft", handler: (payload?: { state?: string }) => void) => void;
    removeListener?: (event: "roomJoined" | "roomLeft", handler: (payload?: { state?: string }) => void) => void;
    on?: (event: "roomJoined" | "roomLeft" | "screenShareUpdate", handler: (payload?: { state?: string }) => void) => void;
    off?: (event: "roomJoined" | "roomLeft" | "screenShareUpdate", handler: (payload?: { state?: string }) => void) => void;
  };
  participants?: {
    broadcastMessage?: (type: string, payload: unknown) => void;
    on?: (event: "broadcastedMessage", handler: (message: { type?: string; payload?: { action?: string; lecturerName?: string; targetUserId?: string } }) => void) => void;
    off?: (event: "broadcastedMessage", handler: (message: { type?: string; payload?: { action?: string; lecturerName?: string; targetUserId?: string } }) => void) => void;
  };
  meta?: {
    socketState?: string | { state?: string };
    socketConnectionState?: string | { state?: string };
    on?: (event: "socketConnectionUpdate", handler: (payload: { state?: string }) => void) => void;
    off?: (event: "socketConnectionUpdate", handler: (payload: { state?: string }) => void) => void;
  };
};
type ProviderElement = HTMLElement & {
  meeting?: MeetingLike;
  showSetupScreen?: boolean;
  mode?: string;
};
type LectureQuestion = {
  id: string;
  user_id: string;
  display_name: string;
  question: string;
  status: "open" | "answered" | "dismissed";
  created_at: number;
};
type LectureQuiz = {
  id: string;
  title: string;
  durationMinutes: number;
  status: string;
  questions: { id: string; prompt: string; options: { id: string; text: string }[] }[];
  startsAt: number;
  endsAt: number;
  submitted: boolean;
  result: { score: number; total: number; submittedAt: number } | null;
  isLecturer: boolean;
  expired: boolean;
};
type Attendee = {
  user_id: string;
  full_name: string;
  participant_role: string;
  first_joined_at: number;
  last_joined_at: number;
  attended_seconds: number;
  join_count: number;
  active_since: number | null;
};
type BoardTool = "pen" | "highlighter" | "eraser" | "line" | "rectangle" | "circle" | "text";
type BoardStroke = { id: string; color: string; width: number; tool?: BoardTool; points: [number, number][] };
type BoardText = { id: string; text: string; x: number; y: number; color: string; fontSize: number };
type BoardPage = { id: string; title: string; strokes: BoardStroke[]; texts?: BoardText[] };
type BoardData = { pages: BoardPage[]; activePageId: string; writers?: string[]; background?: "plain" | "grid" | "lined" };
type ArchiveRecording = {
  status: string; fileName?: string; watchUrl?: string | null; downloadUrl?: string | null; driveCopyUrl?: string | null; expiresAt?: number | null;
  segments?: Array<{ recordingId: string; segmentNumber: number; status: string; fileName: string; durationSeconds: number | null; watchUrl: string; downloadUrl: string; expiresAt: number | null }>;
};
type ArchiveData = { attendees: Attendee[]; isLecturer: boolean; recording: ArchiveRecording | null };
const EMPTY_BOARD: BoardData = { pages: [{ id: "page-1", title: "Page 1", strokes: [], texts: [] }], activePageId: "page-1", background: "grid" };

function drawSmartboardCanvas(canvas: HTMLCanvasElement, board: BoardData, activeStroke?: BoardStroke | null) {
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const ratio = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
  const width = Math.round(rect.width * ratio);
  const height = Math.round(rect.height * ratio);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const context = canvas.getContext("2d");
  if (!context) return;
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.globalCompositeOperation = "source-over";
  context.globalAlpha = 1;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, rect.width, rect.height);

  const background = board.background || "plain";
  if (background === "grid" || background === "lined") {
    context.save();
    context.strokeStyle = background === "grid" ? "#eaf0f6" : "#e3edf7";
    context.lineWidth = 1;
    const spacing = 28;
    for (let x = 0; x <= rect.width; x += spacing) {
      if (background === "grid") {
        context.beginPath(); context.moveTo(x, 0); context.lineTo(x, rect.height); context.stroke();
      }
    }
    for (let y = 0; y <= rect.height; y += spacing) {
      context.beginPath(); context.moveTo(0, y); context.lineTo(rect.width, y); context.stroke();
    }
    context.restore();
  }

  const page = board.pages.find(item => item.id === board.activePageId) || board.pages[0];
  const paint = (stroke: BoardStroke) => {
    if (!stroke.points?.length) return;
    const first = stroke.points[0];
    const last = stroke.points[stroke.points.length - 1];
    context.save();
    context.lineCap = "round";
    context.lineJoin = "round";
    context.lineWidth = stroke.tool === "highlighter" ? Math.max(8, stroke.width * 3.2) : stroke.width;
    context.strokeStyle = stroke.color;
    if (stroke.tool === "eraser") context.globalCompositeOperation = "destination-out";
    if (stroke.tool === "highlighter") context.globalAlpha = 0.28;
    const x1 = first[0] * rect.width, y1 = first[1] * rect.height;
    const x2 = last[0] * rect.width, y2 = last[1] * rect.height;
    context.beginPath();
    if (stroke.tool === "line") {
      context.moveTo(x1, y1); context.lineTo(x2, y2);
    } else if (stroke.tool === "rectangle") {
      context.rect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
    } else if (stroke.tool === "circle") {
      context.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.max(1, Math.abs(x2 - x1) / 2), Math.max(1, Math.abs(y2 - y1) / 2), 0, 0, Math.PI * 2);
    } else {
      context.moveTo(x1, y1);
      stroke.points.slice(1).forEach(point => context.lineTo(point[0] * rect.width, point[1] * rect.height));
    }
    context.stroke();
    context.restore();
  };
  page?.strokes.forEach(paint);
  if (activeStroke) paint(activeStroke);
  page?.texts?.forEach(item => {
    context.save();
    context.fillStyle = item.color || "#173b70";
    context.font = "600 " + Math.max(12, item.fontSize || 18) + "px Arial, sans-serif";
    context.textBaseline = "top";
    context.fillText(item.text, item.x * rect.width, item.y * rect.height, rect.width * 0.8);
    context.restore();
  });
}

function jsonHeaders() {
  return { Accept: "application/json", "Content-Type": "application/json" };
}
async function requestJson<T = Record<string, any>>(url: string, init: RequestInit = {}, timeoutMs = 18_000): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      ...init,
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json", ...(init.headers || {}) },
      signal: controller.signal
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "ClerkMe could not complete that action.");
    return data as T;
  } catch (error) {
    if (controller.signal.aborted) throw new Error("The request timed out. Check your connection and try again.");
    throw error;
  } finally {
    window.clearTimeout(timer);
  }
}
function localDateTimeInput(date: Date) {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}
function lectureDate(timestamp: number, timezone = "Africa/Lagos") {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      weekday: "short", day: "numeric", month: "short", year: "numeric",
      hour: "2-digit", minute: "2-digit", timeZone: timezone
    }).format(new Date(timestamp * 1000));
  } catch {
    return new Date(timestamp * 1000).toLocaleString("en-GB");
  }
}
function durationLabel(seconds: number) {
  const mins = Math.max(0, Math.floor(seconds / 60));
  return mins < 60 ? mins + " min" : Math.floor(mins / 60) + " hr " + (mins % 60) + " min";
}

type LectureHallVideoBackgroundProcessor = {
  createStaticBackgroundVideoMiddleware: (imageUrl: string) => Promise<unknown>;
  createBackgroundBlurVideoMiddleware: (blurStrength?: number) => Promise<unknown>;
};
type LectureHallVideoBackgroundModule = {
  isSupported: () => boolean;
  init: (options: { meeting: MeetingLike }) => Promise<LectureHallVideoBackgroundProcessor>;
};
let lectureHallBackgroundModulePromise: Promise<LectureHallVideoBackgroundModule> | null = null;
function loadLectureHallBackgroundModule(): Promise<LectureHallVideoBackgroundModule> {
  if (typeof window === "undefined") return Promise.reject(new Error("Video backgrounds are only available in a browser."));
  if (lectureHallBackgroundModulePromise) return lectureHallBackgroundModulePromise;
  lectureHallBackgroundModulePromise = import("@cloudflare/realtimekit-virtual-background")
    .then(module => (module.default || module) as LectureHallVideoBackgroundModule)
    .catch(error => {
      lectureHallBackgroundModulePromise = null;
      throw error instanceof Error ? error : new Error("The video background engine could not be loaded.");
    });
  return lectureHallBackgroundModulePromise;
}

function Icon({ name }: { name: "video" | "mic" | "people" | "chat" | "share" | "record" | "leave" | "calendar" | "refresh" | "copy" | "search" | "board" | "notes" | "quiz" | "question" | "shield" | "expand" | "close" | "arrow" }) {
  const paths: Record<string, string> = {
    video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3z"/>',
    mic: '<rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3m-4 0h8"/>',
    people: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
    chat: '<path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8A8.5 8.5 0 0 1 8.7 3.9a8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8z"/>',
    share: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4m0-13v6m-3-3 3-3 3 3"/>',
    record: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5" fill="currentColor" stroke="none"/>',
    leave: '<path d="M10 17l5-5-5-5m5 5H3m18-8v16"/>',
    calendar: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M16 2v4M8 2v4M3 9h18"/>',
    refresh: '<path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.6 9a7 7 0 0 1 11.5-2L20 12M4 12l2.9 5a7 7 0 0 0 11.5-2"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
    search: '<circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/>',
    board: '<rect x="3" y="3" width="18" height="14" rx="2"/><path d="M8 21h8m-4-4v4M7 8h10M7 12h6"/>',
    notes: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8m-8 4h8"/>',
    quiz: '<path d="M9 11a3 3 0 1 1 5.8 1.1c-.8 1.5-2.8 1.6-2.8 3.4"/><path d="M12 19h.01"/><circle cx="12" cy="12" r="10"/>',
    question: '<path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3"/><path d="M12 17h.01"/><circle cx="12" cy="12" r="10"/>',
    shield: '<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11z"/><path d="m9 12 2 2 4-4"/>',
    expand: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>',
    close: '<path d="m18 6-12 12M6 6l12 12"/>',
    arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>'
  };
  return <svg viewBox="0 0 24 24" aria-hidden="true" className="lhx-icon" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" dangerouslySetInnerHTML={{ __html: paths[name] || "" }} />;
}

export default function LectureHall({ userName, isActive = true, onOpenWorkspaceNavigation, onReturnToWorkspace }: { userName: string; isActive?: boolean; onOpenWorkspaceNavigation?: () => void; onReturnToWorkspace?: () => void }) {
  const [sessions, setSessions] = useState<LectureSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [providerReady, setProviderReady] = useState(false);
  const [pageError, setPageError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "live" | "upcoming" | "past">("all");

  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createTitle, setCreateTitle] = useState("");
  const [createTopic, setCreateTopic] = useState("");
  const [createDescription, setCreateDescription] = useState("");
  const [createStart, setCreateStart] = useState(() => localDateTimeInput(new Date(Date.now() + 5 * 60_000)));
  const [createDuration, setCreateDuration] = useState("60");
  const [createCapacity, setCreateCapacity] = useState("100");
  const [visibility, setVisibility] = useState<"invite" | "public">("invite");

  const [joinBusyId, setJoinBusyId] = useState("");
  const [joinSession, setJoinSession] = useState<JoinSession | null>(null);
  const [meetingMinimized, setMeetingMinimized] = useState(false);
  const wasWorkspaceActiveRef = useRef(isActive);
  const [meetingState, setMeetingState] = useState<"loading" | "setup" | "joined" | "waiting" | "disconnected" | "ended" | "error">("loading");
  const [meetingError, setMeetingError] = useState("");
  const [meetingMessage, setMeetingMessage] = useState("Preparing your secure meeting…");
  const [meetingJoinBusy, setMeetingJoinBusy] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const [inviteLink, setInviteLink] = useState("");
  const [inviteTitle, setInviteTitle] = useState("");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [playback, setPlayback] = useState<{ title: string; url: string } | null>(null);
  const [desktopDrawerOpen, setDesktopDrawerOpen] = useState(false);
  const [selectedArchive, setSelectedArchive] = useState<LectureSession | null>(null);
  const [archiveData, setArchiveData] = useState<ArchiveData | null>(null);
  const [archiveLoading, setArchiveLoading] = useState(false);
  const [archiveError, setArchiveError] = useState("");
  const [archiveSegmentUrl, setArchiveSegmentUrl] = useState("");

  const [activeTool, setActiveTool] = useState<"overview" | "notes" | "board" | "quiz" | "questions" | "people">("overview");
  const [notes, setNotes] = useState("");
  const [quiz, setQuiz] = useState<LectureQuiz | null>(null);
  const [quizLoading, setQuizLoading] = useState(false);
  const [quizTitle, setQuizTitle] = useState("Quick knowledge check");
  const [quizPrompt, setQuizPrompt] = useState("");
  const [quizOptions, setQuizOptions] = useState(["", "", "", ""]);
  const [quizCorrect, setQuizCorrect] = useState("0");
  const [quizDuration, setQuizDuration] = useState("5");
  const [quizCreatorMode, setQuizCreatorMode] = useState<"ai" | "manual">("ai");
  const [quizTopic, setQuizTopic] = useState("");
  const [quizSourceText, setQuizSourceText] = useState("");
  const [quizSourceFile, setQuizSourceFile] = useState<File | null>(null);
  const [quizQuestionCount, setQuizQuestionCount] = useState("10");
  const [quizDifficulty, setQuizDifficulty] = useState("mixed");
  const [quizSourceBusy, setQuizSourceBusy] = useState(false);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, string>>({});
  const [quizBusy, setQuizBusy] = useState(false);
  const [questions, setQuestions] = useState<LectureQuestion[]>([]);
  const [questionDraft, setQuestionDraft] = useState("");
  const [questionBusy, setQuestionBusy] = useState(false);
  const [attendees, setAttendees] = useState<Attendee[]>([]);
  const [attendeesLoading, setAttendeesLoading] = useState(false);
  const [attendanceIsLecturer, setAttendanceIsLecturer] = useState(false);
  const [board, setBoard] = useState<BoardData>(EMPTY_BOARD);
  const [boardTool, setBoardTool] = useState<BoardTool>("pen");
  const [boardColor, setBoardColor] = useState("#173b70");
  const [boardWidth, setBoardWidth] = useState(3);
  const [boardCanEdit, setBoardCanEdit] = useState(false);
  const [boardStatus, setBoardStatus] = useState("Saved");
  const [recordingStatus, setRecordingStatus] = useState("not_recorded");
  const [recordingBusy, setRecordingBusy] = useState(false);
  const [recordingError, setRecordingError] = useState("");
  const recordingStatusRef = useRef(recordingStatus);
  recordingStatusRef.current = recordingStatus;
  const recordingActionRef = useRef<(action: "start" | "stop") => Promise<void>>(async () => {});

  const meetingMountRef = useRef<HTMLDivElement>(null);
  const meetingRef = useRef<MeetingLike | null>(null);
  const providerRef = useRef<ProviderElement | null>(null);
  const joinInFlightRef = useRef(false);
  const leavingRef = useRef(false);
  const deepLinkHandledRef = useRef(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const activeStrokeRef = useRef<BoardStroke | null>(null);
  const boardVersionRef = useRef(0);
  const boardRevisionRef = useRef(0);

  const loadSessions = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setPageError("");
    try {
      const data = await requestJson<{ sessions?: LectureSession[]; providerReady?: boolean }>("/api/lecture-hall");
      setSessions(Array.isArray(data.sessions) ? data.sessions : []);
      setProviderReady(Boolean(data.providerReady));
    } catch (error) {
      if (!silent) setPageError(error instanceof Error ? error.message : "Your lectures could not be loaded.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isActive && !joinSession) void loadSessions();
  }, [isActive, joinSession, loadSessions]);

  // Retain a live lecture while the user visits other ClerkMe sections.
  // The detached meeting stays restorable without covering the Home screen.
  useEffect(() => {
    const wasActive = wasWorkspaceActiveRef.current;
    if (wasActive && !isActive && joinSession) {
      setMeetingMinimized(true);
    } else if (!wasActive && isActive && meetingMinimized) {
      setMeetingMinimized(false);
    }
    wasWorkspaceActiveRef.current = isActive;
  }, [isActive, joinSession, meetingMinimized]);

  useEffect(() => {
    if (!isActive || joinSession) return;
    const interval = window.setInterval(() => void loadSessions(true), 25_000);
    return () => window.clearInterval(interval);
  }, [isActive, joinSession, loadSessions]);

  const joinLecture = useCallback(async (lectureId: string, inviteToken = "") => {
    if (!lectureId || joinInFlightRef.current || joinSession) return;
    joinInFlightRef.current = true;
    setJoinBusyId(lectureId);
    setPageError("");
    setMeetingError("");
    setMeetingState("loading");
    setMeetingMessage("Preparing your secure meeting…");
    setActiveTool("overview");
    try {
      const data = await requestJson<{ authToken: string; meetingId: string; title: string; role: string; expiresAt: number }>(
        "/api/lecture-hall/" + encodeURIComponent(lectureId) + "/join",
        { method: "POST", headers: jsonHeaders(), body: JSON.stringify(inviteToken ? { inviteToken } : {}) },
        25_000
      );
      if (!data.authToken || !data.meetingId) throw new Error("The lecture service did not return a valid meeting token.");
      setJoinSession({
        authToken: data.authToken,
        meetingId: data.meetingId,
        title: data.title || "ClerkMe Lecture",
        role: data.role === "presenter" ? "presenter" : "viewer",
        lectureId,
        expiresAt: Number(data.expiresAt) || Date.now() / 1000 + 3600
      });
    } catch (error) {
      setPageError(error instanceof Error ? error.message : "ClerkMe could not prepare the lecture.");
      joinInFlightRef.current = false;
    } finally {
      setJoinBusyId("");
    }
  }, [joinSession]);

  useEffect(() => {
    if (!isActive || deepLinkHandledRef.current || joinSession) return;
    const url = new URL(window.location.href);
    const lectureId = url.searchParams.get("lecture");
    if (!lectureId) return;
    deepLinkHandledRef.current = true;
    const invite = url.searchParams.get("invite") || "";
    url.searchParams.delete("open");
    url.searchParams.delete("lecture");
    url.searchParams.delete("invite");
    window.history.replaceState(window.history.state || {}, "", url.pathname + url.search + url.hash);
    void joinLecture(lectureId, invite);
  }, [isActive, joinSession, joinLecture]);

  const leaveLecture = useCallback(async () => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    const active = joinSession;
    const meeting = meetingRef.current;
    meetingRef.current = null;
    try { await meeting?.leave?.(); } catch {}
    if (active) {
      try {
        await fetch("/api/lecture-hall/" + encodeURIComponent(active.lectureId) + "/leave", {
          method: "POST", credentials: "same-origin", keepalive: true, headers: { Accept: "application/json" }
        });
      } catch {}
    }
    providerRef.current = null;
    setJoinSession(null);
    setMeetingMinimized(false);
    setMeetingState("loading");
    setMeetingError("");
    setMeetingMessage("Preparing your secure meeting…");
    setMeetingJoinBusy(false);
    setRecordingStatus("not_recorded");
    joinInFlightRef.current = false;
    leavingRef.current = false;
    await loadSessions();
  }, [joinSession, loadSessions]);

  const endLecture = useCallback(async () => {
    if (!joinSession || joinSession.role !== "presenter") return;
    if (!window.confirm("End this lecture for everyone in the room?")) return;
    try {
      await requestJson("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId), {
        method: "PATCH", headers: jsonHeaders(), body: JSON.stringify({ action: "end" })
      });
      await leaveLecture();
    } catch (error) {
      setMeetingError(error instanceof Error ? error.message : "The lecture could not be ended.");
    }
  }, [joinSession, leaveLecture]);

  const createLecture = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (creating) return;
    setCreating(true);
    setPageError("");
    try {
      const data = await requestJson<{ session?: { id: string; title: string }; inviteUrl?: string }>("/api/lecture-hall", {
        method: "POST", headers: jsonHeaders(),
        body: JSON.stringify({
          title: createTitle.trim(),
          topic: createTopic.trim(),
          description: createDescription.trim(),
          startsAt: new Date(createStart).toISOString(),
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Africa/Lagos",
          durationMinutes: Number(createDuration),
          maxParticipants: Number(createCapacity),
          visibility
        })
      }, 25_000);
      setCreateOpen(false);
      setInviteTitle(data.session?.title || createTitle.trim());
      setInviteLink(data.inviteUrl || "");
      setInviteOpen(Boolean(data.inviteUrl));
      setCreateTitle("");
      setCreateTopic("");
      setCreateDescription("");
      setNotice("Your lecture room has been created. Share its invitation with your class.");
      await loadSessions();
    } catch (error) {
      setPageError(error instanceof Error ? error.message : "The lecture could not be created.");
    } finally {
      setCreating(false);
    }
  };

  const createInvite = async (session: LectureSession) => {
    try {
      const data = await requestJson<{ inviteUrl?: string; title?: string }>("/api/lecture-hall/" + encodeURIComponent(session.id) + "/invite", {
        method: "POST", headers: jsonHeaders(), body: "{}"
      });
      setInviteTitle(data.title || session.title);
      setInviteLink(data.inviteUrl || "");
      setInviteOpen(Boolean(data.inviteUrl));
    } catch (error) {
      setPageError(error instanceof Error ? error.message : "The invitation link could not be created.");
    }
  };

  const openArchive = async (session: LectureSession) => {
    setSelectedArchive(session);
    setArchiveData(null);
    setArchiveError("");
    setArchiveSegmentUrl("");
    setArchiveLoading(true);
    const base = "/api/lecture-hall/" + encodeURIComponent(session.id);
    const [attendanceResult, recordingResult] = await Promise.allSettled([
      requestJson<{ attendees?: Attendee[]; isLecturer?: boolean }>(base + "/attendance"),
      requestJson<{ recording?: ArchiveRecording }>(base + "/recording")
    ]);
    const attendance = attendanceResult.status === "fulfilled" ? attendanceResult.value : null;
    const recording = recordingResult.status === "fulfilled" ? recordingResult.value.recording || null : null;
    if (!attendance) setArchiveError(attendanceResult.status === "rejected"
      ? attendanceResult.reason instanceof Error ? attendanceResult.reason.message : "Attendance could not be loaded."
      : "Attendance could not be loaded.");
    setArchiveData({
      attendees: Array.isArray(attendance?.attendees) ? attendance.attendees : [],
      isLecturer: Boolean(attendance?.isLecturer),
      recording
    });
    const firstReady = recording?.segments?.find(segment => segment.status === "ready" && segment.watchUrl);
    setArchiveSegmentUrl(firstReady?.watchUrl || recording?.watchUrl || "");
    setArchiveLoading(false);
  };

  const copyInvite = async () => {
    if (!inviteLink) return;
    try {
      await navigator.clipboard.writeText(inviteLink);
      setNotice("Invitation link copied.");
    } catch {
      window.prompt("Copy this invitation link:", inviteLink);
    }
  };

  const setRecording = async (action: "start" | "stop") => {
    if (!joinSession || joinSession.role !== "presenter" || recordingBusy) return;
    if (action === "start" && !window.confirm("Start recording this lecture? Confirm that participants have been informed and consent requirements have been addressed.")) return;
    setRecordingBusy(true);
    setRecordingError("");
    try {
      const data = await requestJson<{ status?: string }>("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId) + "/recording", {
        method: "POST", headers: jsonHeaders(), body: JSON.stringify({ action })
      }, 30_000);
      setRecordingStatus(data.status || (action === "start" ? "recording" : "uploading"));
      setNotice(action === "start" ? "Recording has started." : "Recording has stopped and is being saved.");
    } catch (error) {
      setRecordingError(error instanceof Error ? error.message : "The recording action could not be completed.");
    } finally {
      setRecordingBusy(false);
    }
  };
  recordingActionRef.current = setRecording;

  useEffect(() => {
    const button = meetingMountRef.current?.querySelector<HTMLButtonElement>("[data-lhx-record]");
    if (!button) return;
    const active = recordingStatus === "recording";
    button.classList.toggle("is-recording", active);
    button.disabled = recordingBusy || ["uploading", "sharing"].includes(recordingStatus);
    button.setAttribute("aria-label", active ? "Stop lecture recording" : "Start lecture recording");
    const label = button.querySelector("[data-lhx-record-label]");
    if (label) label.textContent = recordingBusy ? "Saving…" : active ? "Stop" : "Record";
  }, [recordingStatus, recordingBusy, meetingState]);

  useEffect(() => {
    if (!joinSession || meetingState !== "joined") return;
    let active = true;
    const refresh = async () => {
      try {
        const data = await requestJson<{ recording?: { status?: string } }>("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId) + "/recording");
        if (active) setRecordingStatus(data.recording?.status || "not_recorded");
      } catch {}
    };
    void refresh();
    const interval = window.setInterval(refresh, 9_000);
    return () => { active = false; window.clearInterval(interval); };
  }, [joinSession, meetingState]);

  useEffect(() => {
    if (!joinSession) {
      setNotes("");
      setRecordingStatus("not_recorded");
      setQuiz(null);
      setQuestions([]);
      setBoard(EMPTY_BOARD);
      setAttendees([]);
      setAttendanceIsLecturer(false);
      return;
    }
    try { setNotes(window.localStorage.getItem("clerkme:lecture-notes:" + joinSession.lectureId) || ""); }
    catch { setNotes(""); }
  }, [joinSession?.lectureId]);

  useEffect(() => {
    if (!joinSession) return;
    try { window.localStorage.setItem("clerkme:lecture-notes:" + joinSession.lectureId, notes); }
    catch {}
  }, [joinSession?.lectureId, notes]);

  const loadQuiz = useCallback(async () => {
    if (!joinSession) return;
    setQuizLoading(true);
    try {
      const data = await requestJson<{ quiz?: LectureQuiz | null }>("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId) + "/quizzes");
      setQuiz(data.quiz || null);
    } catch {}
    finally { setQuizLoading(false); }
  }, [joinSession]);

  useEffect(() => {
    if (!joinSession || meetingState !== "joined" || activeTool !== "quiz") return;
    void loadQuiz();
    const interval = window.setInterval(() => void loadQuiz(), 6_000);
    return () => window.clearInterval(interval);
  }, [joinSession, meetingState, activeTool, loadQuiz]);

  const createQuiz = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!joinSession || joinSession.role !== "presenter" || quizBusy) return;
    setQuizBusy(true);
    setMeetingError("");
    try {
      if (quizCreatorMode === "ai") {
        setQuizSourceBusy(Boolean(quizSourceFile));
        let sourceText = quizSourceText.trim();
        let sourceName = "";
        if (quizSourceFile) {
          const extracted = await extractStudyFile(quizSourceFile);
          sourceText = extracted.text;
          sourceName = extracted.name;
        }
        if (sourceText.length < 20) throw new Error("Type some lecture content or choose a source file before generating the quiz.");
        const topic = quizTopic.trim() || sourceName.replace(/\.[^.]+$/, "") || "Lecture knowledge check";
        const data = await requestJson<{ quiz?: LectureQuiz }>("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId) + "/quizzes", {
          method: "POST", headers: jsonHeaders(),
          body: JSON.stringify({
            mode: "generate",
            title: quizTitle || topic,
            topic,
            sourceText: sourceText.slice(0, 65000),
            questionCount: Number(quizQuestionCount),
            difficulty: quizDifficulty,
            durationMinutes: Number(quizDuration)
          })
        }, 125_000);
        setQuiz(data.quiz || null);
        setQuizAnswers({});
        setNotice("Your AI-generated quiz is live. Students can now answer and see their score.");
        setQuizSourceText("");
        setQuizTopic("");
        setQuizSourceFile(null);
      } else {
        const data = await requestJson<{ quiz?: LectureQuiz }>("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId) + "/quizzes", {
          method: "POST", headers: jsonHeaders(),
          body: JSON.stringify({
            title: quizTitle,
            prompt: quizPrompt,
            options: quizOptions,
            correctIndex: Number(quizCorrect),
            durationMinutes: Number(quizDuration)
          })
        });
        setQuiz(data.quiz || null);
        setQuizAnswers({});
        setQuizPrompt("");
        setNotice("The manual quiz is now available to students.");
      }
      await loadQuiz();
    } catch (error) {
      setMeetingError(error instanceof Error ? error.message : "The quiz could not be launched.");
    } finally {
      setQuizSourceBusy(false);
      setQuizBusy(false);
    }
  };

  const submitQuiz = async () => {
    if (!joinSession || !quiz || quizBusy) return;
    setQuizBusy(true);
    try {
      const data = await requestJson<{ result?: LectureQuiz["result"] }>("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId) + "/quizzes/" + encodeURIComponent(quiz.id) + "/submit", {
        method: "POST", headers: jsonHeaders(), body: JSON.stringify({ answers: quizAnswers })
      });
      setQuiz(current => current ? { ...current, submitted: true, result: data.result || null } : current);
    } catch (error) {
      setMeetingError(error instanceof Error ? error.message : "Your answers could not be submitted.");
    } finally {
      setQuizBusy(false);
    }
  };

  const loadQuestions = useCallback(async () => {
    if (!joinSession) return;
    try {
      const data = await requestJson<{ questions?: LectureQuestion[] }>("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId) + "/questions");
      setQuestions(Array.isArray(data.questions) ? data.questions : []);
    } catch {}
  }, [joinSession]);

  useEffect(() => {
    if (!joinSession || meetingState !== "joined" || activeTool !== "questions") return;
    void loadQuestions();
    const interval = window.setInterval(() => void loadQuestions(), 5_000);
    return () => window.clearInterval(interval);
  }, [joinSession, meetingState, activeTool, loadQuestions]);

  const sendQuestion = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!joinSession || questionBusy) return;
    setQuestionBusy(true);
    try {
      await requestJson("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId) + "/questions", {
        method: "POST", headers: jsonHeaders(), body: JSON.stringify({ question: questionDraft })
      });
      setQuestionDraft("");
      await loadQuestions();
    } catch (error) {
      setMeetingError(error instanceof Error ? error.message : "Your question could not be sent.");
    } finally {
      setQuestionBusy(false);
    }
  };

  const moderateQuestion = async (item: LectureQuestion, status: "answered" | "dismissed") => {
    if (!joinSession) return;
    try {
      await requestJson("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId) + "/questions", {
        method: "PATCH", headers: jsonHeaders(), body: JSON.stringify({ id: item.id, status })
      });
      await loadQuestions();
    } catch (error) {
      setMeetingError(error instanceof Error ? error.message : "That question could not be updated.");
    }
  };

  const loadAttendance = useCallback(async () => {
    if (!joinSession) return;
    setAttendeesLoading(true);
    try {
      const data = await requestJson<{ attendees?: Attendee[]; isLecturer?: boolean }>("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId) + "/attendance");
      setAttendees(Array.isArray(data.attendees) ? data.attendees : []);
      setAttendanceIsLecturer(Boolean(data.isLecturer));
    } catch (error) {
      setMeetingError(error instanceof Error ? error.message : "The attendance register could not be loaded.");
    } finally {
      setAttendeesLoading(false);
    }
  }, [joinSession]);

  useEffect(() => {
    if (joinSession && meetingState === "joined" && activeTool === "people") void loadAttendance();
  }, [joinSession, meetingState, activeTool, loadAttendance]);

  const exportAttendance = () => {
    if (!attendees.length) return;
    const quote = (value: unknown) => '"' + String(value ?? "").replace(/"/g, '""') + '"';
    const rows = [
      ["Student", "Role", "Attendance minutes", "Visits", "First joined", "Last joined", "Status"],
      ...attendees.map(item => [
        item.full_name,
        item.participant_role === "presenter" ? "Lecturer" : "Student",
        Math.round((Number(item.attended_seconds) || 0) / 60),
        item.join_count,
        item.first_joined_at ? new Date(item.first_joined_at * 1000).toISOString() : "",
        item.last_joined_at ? new Date(item.last_joined_at * 1000).toISOString() : "",
        item.active_since ? "In room" : "Away"
      ])
    ];
    const blob = new Blob(["\uFEFF" + rows.map(row => row.map(quote).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "clerkme-lecture-attendance.csv";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
  };

  const loadBoard = useCallback(async () => {
    if (!joinSession) return;
    try {
      const data = await requestJson<{ board?: BoardData; version?: number; canEdit?: boolean }>("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId) + "/board");
      setBoardCanEdit(Boolean(data.canEdit));
      boardVersionRef.current = Number(data.version) || 0;
      if (boardRevisionRef.current === 0 && data.board && Array.isArray(data.board.pages)) setBoard(data.board);
    } catch {}
  }, [joinSession]);

  useEffect(() => {
    if (!joinSession || meetingState !== "joined" || activeTool !== "board") return;
    void loadBoard();
    const interval = window.setInterval(() => void loadBoard(), 3_500);
    return () => window.clearInterval(interval);
  }, [joinSession, meetingState, activeTool, loadBoard]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || activeTool !== "board") return;
    const draw = () => drawSmartboardCanvas(canvas, board, activeStrokeRef.current);
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    draw();
    return () => observer.disconnect();
  }, [board, activeTool]);

  useEffect(() => {
    if (!joinSession || !boardCanEdit || !boardRevisionRef.current) return;
    const timer = window.setTimeout(async () => {
      setBoardStatus("Saving…");
      try {
        const data = await requestJson<{ version?: number }>("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId) + "/board", {
          method: "PATCH", headers: jsonHeaders(), body: JSON.stringify({ board })
        });
        boardVersionRef.current = Number(data.version) || boardVersionRef.current + 1;
        boardRevisionRef.current = 0;
        setBoardStatus("Saved");
      } catch (error) {
        setBoardStatus(error instanceof Error ? error.message : "Not saved");
      }
    }, 700);
    return () => window.clearTimeout(timer);
  }, [board, boardCanEdit, joinSession]);

  const markBoardChanged = () => {
    boardRevisionRef.current += 1;
    setBoardStatus("Unsaved changes");
  };
  const startStroke = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!boardCanEdit) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const point: [number, number] = [(event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height];
    if (boardTool === "text") {
      const text = window.prompt("Enter a note for the smartboard:");
      if (text?.trim()) {
        setBoard(current => ({
          ...current,
          pages: current.pages.map(page => page.id === current.activePageId
            ? { ...page, texts: [...(page.texts || []), { id: crypto.randomUUID(), text: text.trim().slice(0, 250), x: point[0], y: point[1], color: boardColor, fontSize: Math.max(14, boardWidth * 5) }] }
            : page)
        }));
        markBoardChanged();
      }
      return;
    }
    activeStrokeRef.current = {
      id: crypto.randomUUID(),
      color: boardColor,
      width: boardWidth,
      tool: boardTool,
      points: [point]
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    drawSmartboardCanvas(event.currentTarget, board, activeStrokeRef.current);
  };
  const moveStroke = (event: PointerEvent<HTMLCanvasElement>) => {
    const stroke = activeStrokeRef.current;
    if (!stroke) return;
    const rect = event.currentTarget.getBoundingClientRect();
    stroke.points.push([(event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height]);
    drawSmartboardCanvas(event.currentTarget, board, stroke);
  };
  const finishStroke = () => {
    if (!activeStrokeRef.current) return;
    const stroke = activeStrokeRef.current;
    activeStrokeRef.current = null;
    setBoard(current => ({
      ...current,
      pages: current.pages.map(page => page.id === current.activePageId
        ? { ...page, strokes: [...(page.strokes || []), stroke] }
        : page)
    }));
    markBoardChanged();
  };
  const addBoardPage = () => {
    if (!boardCanEdit) return;
    setBoard(current => {
      const page = { id: crypto.randomUUID(), title: "Page " + (current.pages.length + 1), strokes: [], texts: [] };
      return { ...current, pages: [...current.pages, page], activePageId: page.id };
    });
    markBoardChanged();
  };
  const undoBoard = () => {
    if (!boardCanEdit) return;
    setBoard(current => {
      const page = current.pages.find(item => item.id === current.activePageId);
      if (!page) return current;
      if ((page.strokes || []).length) {
        return { ...current, pages: current.pages.map(item => item.id === page.id ? { ...item, strokes: item.strokes.slice(0, -1) } : item) };
      }
      if ((page.texts || []).length) {
        return { ...current, pages: current.pages.map(item => item.id === page.id ? { ...item, texts: (item.texts || []).slice(0, -1) } : item) };
      }
      return current;
    });
    markBoardChanged();
  };
  const clearBoardPage = () => {
    if (!boardCanEdit) return;
    setBoard(current => ({
      ...current,
      pages: current.pages.map(page => page.id === current.activePageId ? { ...page, strokes: [], texts: [] } : page)
    }));
    markBoardChanged();
  };
  const exportBoardImage = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement("a");
    link.href = canvas.toDataURL("image/png");
    link.download = "clerkme-smartboard.png";
    link.click();
  };

  useEffect(() => {
    if (!joinSession || !meetingMountRef.current) return;
    let cancelled = false;
    let meeting: MeetingLike | null = null;
    let provider: ProviderElement | null = null;
    let providerContent: HTMLDivElement | null = null;
    let rendered: "setup" | "joined" | "waiting" | "ended" | "" = "";
    let setupBusy = false;
    let roomJoinedHandler: ((payload?: { state?: string }) => void) | null = null;
    let roomLeftHandler: ((payload?: { state?: string }) => void) | null = null;
    let socketHandler: ((payload: { state?: string }) => void) | null = null;
    let stateHandler: ((event: Event) => void) | null = null;
    let clientErrorHandler: ((event: Event) => void) | null = null;
    let nativeJoinHideTimer = 0;
    let nativeJoinHideAttempts = 0;

    const socketState = () => {
      const value = meeting?.meta?.socketState;
      const alternate = meeting?.meta?.socketConnectionState;
      return String(
        (typeof value === "string" ? value : value?.state)
        || (typeof alternate === "string" ? alternate : alternate?.state)
        || "connecting"
      ).toLowerCase();
    };

    const setStatus = (message: string) => {
      if (!cancelled) setMeetingMessage(message);
    };

    const hideNativeSetupJoinButton = (setupScreen: HTMLElement) => {
      const shadow = setupScreen.shadowRoot;
      if (shadow) {
        let style = shadow.querySelector<HTMLStyleElement>("style[data-clerkme-hide-native-join]");
        if (!style) {
          style = document.createElement("style");
          style.dataset.clerkmeHideNativeJoin = "true";
          style.textContent = "rtk-button { display: none !important; }";
          shadow.append(style);
        }
        if (nativeJoinHideTimer) window.clearTimeout(nativeJoinHideTimer);
        return;
      }
      if (nativeJoinHideAttempts < 30) {
        nativeJoinHideAttempts += 1;
        nativeJoinHideTimer = window.setTimeout(() => hideNativeSetupJoinButton(setupScreen), 80);
      }
    };

    const renderSetup = () => {
      if (!providerContent || !meeting) return;
      if (rendered === "setup") return;
      rendered = "setup";
      const setup = document.createElement("rtk-setup-screen") as HTMLElement & { meeting?: MeetingLike };
      setup.meeting = meeting;
      setup.className = "lhx-setup-screen";
      providerContent.replaceChildren(setup);
      hideNativeSetupJoinButton(setup);
      setMeetingState("setup");
      setStatus(socketState() === "connected"
        ? "Your meeting is ready. Check your camera and microphone, then enter the room."
        : "Connecting to the secure meeting service…");
    };

    const markJoined = () => {
      if (cancelled || rendered === "joined") return;
      rendered = "joined";
      if (!providerContent || !meeting || !provider) return;
      providerContent.innerHTML = [
        '<div class="lhx-room-frame">',
          '<header class="lhx-room-header">',
            '<div class="lhx-room-title"><strong data-lhx-title></strong><span><i></i> LIVE</span></div>',
            '<button type="button" class="lecture-hall-workspace-menu" data-lhx-workspace-menu aria-haspopup="dialog" aria-label="Open ClerkMe Home and workspaces" title="Open ClerkMe Home and workspaces"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg><span>Workspaces</span></button>',
            '<button type="button" class="lhx-fullscreen" data-lhx-fullscreen aria-label="Enter full screen" title="Full screen"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3H3v5M16 3h5v5M3 16v5h5M21 16v5h-5"/></svg></button>',
          '</header>',
          '<main class="lhx-video-stage" aria-label="Live video meeting">',
            '<rtk-stage class="lhx-rtk-stage"><rtk-grid></rtk-grid><rtk-sidebar class="lhx-rtk-sidebar" style="display:none"></rtk-sidebar></rtk-stage>',
          '</main>',
          '<nav class="lhx-controlbar" aria-label="Meeting controls">',
            '<div class="lhx-control-group lhx-device-controls">',
              '<div class="lhx-control-item"><rtk-mic-toggle size="lg" variant="button" title="Microphone" aria-label="Microphone"></rtk-mic-toggle><span>Mute</span></div>',
              '<div class="lhx-control-item"><rtk-camera-toggle size="lg" variant="button" title="Camera" aria-label="Camera"></rtk-camera-toggle><span>Camera</span></div>',
              '<div class="lhx-control-item"><rtk-participants-toggle size="lg" variant="button" title="Participants" aria-label="Participants"></rtk-participants-toggle><span>People</span></div>',
              '<div class="lhx-control-item"><rtk-chat-toggle size="lg" variant="button" title="Chat" aria-label="Chat"></rtk-chat-toggle><span>Chat</span></div>',
            '</div>',
            '<div class="lhx-control-row">',
              '<div class="lhx-control-group lhx-action-controls">',
                '<div class="lhx-control-item lhx-share-item"><button type="button" class="lhx-share-button" data-lhx-share aria-label="Share screen" aria-pressed="false" title="Share your screen"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4M12 8v6M9.5 10.5 12 8l2.5 2.5"/></svg></button><span>Share</span></div>',
                joinSession.role === "presenter" ? '<button type="button" class="lhx-record-control" data-lhx-record><span class="lhx-record-dot"></span><span data-lhx-record-label>Record</span></button>' : '',
                '<button type="button" class="lhx-more-trigger" data-lhx-more aria-haspopup="dialog" aria-expanded="false" aria-label="More lecture settings" title="More lecture settings"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg><span>More</span></button>',
                '<div class="lhx-more-menu" data-lhx-more-menu role="dialog" aria-label="More lecture settings" hidden></div>',
              '</div>',
              '<div class="lhx-control-group lhx-exit-controls">',
                joinSession.role === "presenter"
                  ? '<button type="button" class="lhx-end-control" data-lhx-end><span>End</span></button>'
                  : '<button type="button" class="lhx-leave-control" data-lhx-leave><span>Leave</span></button>',
              '</div>',
            '</div>',
          '</nav>',
        '</div>'
      ].join("");

      const title = providerContent.querySelector("[data-lhx-title]");
      if (title) title.textContent = joinSession.title;
      const grid = providerContent.querySelector("rtk-grid") as (HTMLElement & {
        aspectRatio?: string;
        gridSize?: { spotlight?: "sm" | "md" | "lg"; mixed?: "sm" | "md" | "lg" };
        size?: "sm" | "md" | "lg" | "xl";
        gap?: number;
      }) | null;
      const syncGrid = () => {
        if (!grid) return;
        const portraitPhone = window.matchMedia("(max-width: 600px) and (orientation: portrait)").matches;
        grid.aspectRatio = portraitPhone ? "9:16" : "16:9";
      };
      if (grid) {
        grid.gridSize = { spotlight: "lg", mixed: "lg" };
        grid.size = "xl";
        grid.gap = 10;
        syncGrid();
        window.addEventListener("resize", syncGrid);
        window.addEventListener("orientationchange", syncGrid);
      }

      const sidebar = providerContent.querySelector("rtk-sidebar") as HTMLElement | null;
      const workspaceMenuButton = providerContent.querySelector("[data-lhx-workspace-menu]") as HTMLButtonElement | null;
      const onWorkspaceNavigation = () => onOpenWorkspaceNavigation?.();
      workspaceMenuButton?.addEventListener("click", onWorkspaceNavigation);
      const fullscreenButton = providerContent.querySelector("[data-lhx-fullscreen]") as HTMLButtonElement | null;
      const fullscreenTarget = meetingMountRef.current;
      const updateFullscreen = () => {
        const expanded = Boolean(fullscreenTarget && document.fullscreenElement === fullscreenTarget);
        if (fullscreenButton) fullscreenButton.setAttribute("aria-label", expanded ? "Exit full screen" : "Enter full screen");
      };
      const onFullscreen = () => {
        if (!fullscreenTarget) return;
        if (document.fullscreenElement === fullscreenTarget) void document.exitFullscreen().catch(() => undefined);
        else void fullscreenTarget.requestFullscreen?.().catch(() => setMeetingError("Full screen is not available in this browser."));
      };
      fullscreenButton?.addEventListener("click", onFullscreen);
      document.addEventListener("fullscreenchange", updateFullscreen);

      const recordButton = providerContent.querySelector("[data-lhx-record]") as HTMLButtonElement | null;
      const shareButton = providerContent.querySelector("[data-lhx-share]") as HTMLButtonElement | null;
      const moreButton = providerContent.querySelector("[data-lhx-more]") as HTMLButtonElement | null;
      const moreMenu = providerContent.querySelector("[data-lhx-more-menu]") as HTMLDivElement | null;
      const updateShareButton = () => {
        if (!shareButton) return;
        const sharing = Boolean(meeting?.self?.screenShareEnabled);
        const supported = typeof navigator !== "undefined"
          && Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === "function");
        shareButton.classList.toggle("is-sharing", sharing);
        shareButton.setAttribute("aria-pressed", String(sharing));
        shareButton.setAttribute("aria-label", sharing ? "Stop sharing screen" : "Share screen");
        shareButton.title = sharing ? "Stop sharing your screen" : supported ? "Share your screen" : "Screen sharing may not be supported by this browser";
      };
      const onShareUpdate = () => updateShareButton();
      const onShareClick = async (event: Event) => {
        event.preventDefault();
        event.stopPropagation();
        const self = meeting?.self;
        if (!self || !shareButton || shareButton.disabled) return;
        const wasSharing = Boolean(self.screenShareEnabled);
        const supported = typeof navigator !== "undefined"
          && Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === "function");
        if (!wasSharing && !supported) {
          const isPhone = typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
          setNotice(isPhone
            ? "This phone browser does not expose screen sharing. Join from a laptop or a browser that supports screen capture."
            : "This browser does not support screen capture. Try an up-to-date desktop browser.");
          return;
        }
        const action = wasSharing ? self.disableScreenShare : self.enableScreenShare;
        if (typeof action !== "function") {
          setMeetingError("Screen sharing is unavailable in this meeting. Please reconnect and try again.");
          return;
        }
        shareButton.disabled = true;
        shareButton.setAttribute("aria-busy", "true");
        try {
          await action.call(self);
          updateShareButton();
          setNotice(wasSharing ? "Screen sharing stopped." : "Screen sharing started.");
        } catch (error) {
          const detail = error instanceof Error ? error.message : String(error ?? "");
          setNotice(/NotAllowedError|permission|denied|cancel/i.test(detail)
            ? "Screen sharing permission was denied or cancelled. Allow screen capture and try again."
            : "Unable to start screen sharing. Check your meeting permissions and browser support.");
        } finally {
          shareButton.disabled = false;
          shareButton.removeAttribute("aria-busy");
          updateShareButton();
        }
      };
      shareButton?.addEventListener("click", onShareClick);
      meeting.self?.on?.("screenShareUpdate", onShareUpdate);
      updateShareButton();

      const updateRecordButton = () => {
        if (!recordButton) return;
        const active = recordingStatus === "recording";
        recordButton.classList.toggle("is-recording", active);
        const label = recordButton.querySelector("[data-lhx-record-label]");
        if (label) label.textContent = recordingBusy ? "Saving…" : active ? "Stop" : "Record";
        recordButton.disabled = recordingBusy || ["uploading", "sharing"].includes(recordingStatus);
      };
      updateRecordButton();
      const onRecord = () => void recordingActionRef.current(recordingStatusRef.current === "recording" ? "stop" : "start");
      recordButton?.addEventListener("click", onRecord);

      const addMoreSection = (heading: string, description?: string) => {
        const section = document.createElement("section");
        section.className = "lhx-more-section";
        const title = document.createElement("h3");
        title.textContent = heading;
        section.append(title);
        if (description) {
          const copy = document.createElement("p");
          copy.textContent = description;
          section.append(copy);
        }
        moreMenu?.append(section);
        return section;
      };
      const makeMoreAction = (label: string, icon: string, handler: () => void | Promise<void>) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "lhx-more-action";
        button.innerHTML = '<span class="lhx-more-action-icon">' + icon + '</span><span class="lhx-more-action-label"></span>';
        const text = button.querySelector(".lhx-more-action-label");
        if (text) text.textContent = label;
        button.addEventListener("click", () => void handler());
        return button;
      };
      const iconCamera = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3z"/></svg>';
      const iconMic = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3m-4 0h8"/></svg>';
      const iconBoard = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 20 4.5-1 10-10a2.1 2.1 0 0 0-3-3l-10 10L4 20zM14 7l3 3"/></svg>';
      const iconInvite = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6m-3-3h6"/></svg>';
      const sendClassInvitation = (action: "camera" | "speak") => {
        if (!meeting?.participants?.broadcastMessage) {
          setMeetingError("Class invitations are unavailable in this meeting. Please reconnect and try again.");
          return;
        }
        meeting.participants.broadcastMessage("clerkme:lecture-invite", {
          action,
          lecturerName: userName,
          lectureTitle: joinSession.title,
          sentAt: Date.now()
        });
        setNotice(action === "camera"
          ? "Camera invitation sent to students. They can enable their cameras when ready."
          : "Speaking invitation sent to students. They can unmute their microphones when ready.");
      };

      const closeMoreMenu = () => {
        if (!moreMenu || !moreButton) return;
        moreMenu.hidden = true;
        moreButton.setAttribute("aria-expanded", "false");
      };
      if (moreMenu && moreButton) {
        const backgroundSection = addMoreSection("Background & effects", "Change how your camera appears. These effects apply only to your video.");
        const backgroundStatus = document.createElement("p");
        backgroundStatus.className = "lhx-background-status";
        backgroundStatus.setAttribute("role", "status");
        backgroundStatus.textContent = "Choose a camera background.";
        const backgroundChoices = document.createElement("div");
        backgroundChoices.className = "lhx-background-choices";
        backgroundSection.append(backgroundStatus, backgroundChoices);
        const backgroundButtons: HTMLButtonElement[] = [];
        let backgroundBusy = false;
        let backgroundTransformer: LectureHallVideoBackgroundProcessor | null = null;
        let backgroundTransformerPromise: Promise<LectureHallVideoBackgroundProcessor> | null = null;
        let uploadedBackgroundObjectUrl: string | null = null;
        const setBackgroundStatus = (message: string) => { backgroundStatus.textContent = message; };
        const getBackgroundTransformer = async () => {
          if (backgroundTransformer) return backgroundTransformer;
          const activeMeeting = meeting;
          if (!activeMeeting?.self) throw new Error("Your camera session is not ready yet.");
          if (!backgroundTransformerPromise) {
            backgroundTransformerPromise = (async () => {
              const module = await loadLectureHallBackgroundModule();
              if (!module.isSupported()) throw new Error("This browser or device does not support virtual backgrounds. Your meeting will continue normally.");
              await activeMeeting.self?.setVideoMiddlewareGlobalConfig?.({ disablePerFrameCanvasRendering: true });
              return module.init({ meeting: activeMeeting });
            })().catch(error => {
              backgroundTransformerPromise = null;
              throw error;
            });
          }
          backgroundTransformer = await backgroundTransformerPromise;
          return backgroundTransformer;
        };
        const applyBackground = async (mode: "none" | "blur" | "image", imageUrl?: string): Promise<boolean> => {
          if (backgroundBusy) return false;
          const self = meeting?.self;
          if (!self?.addVideoMiddleware || !self.removeVideoMiddleware) {
            setBackgroundStatus("Background effects are unavailable in this meeting session.");
            return false;
          }
          backgroundBusy = true;
          backgroundButtons.forEach(button => { button.disabled = true; });
          try {
            if (mode === "none") {
              await self.removeVideoMiddleware();
              if (uploadedBackgroundObjectUrl) {
                URL.revokeObjectURL(uploadedBackgroundObjectUrl);
                uploadedBackgroundObjectUrl = null;
              }
              setBackgroundStatus("Original camera background restored.");
              setNotice("Your original camera background has been restored.");
              return true;
            }
            if (mode === "image" && !imageUrl) throw new Error("Choose an image file first.");
            setBackgroundStatus(mode === "blur" ? "Preparing background blur…" : "Loading background image…");
            const transformer = await getBackgroundTransformer();
            if (mode === "image") {
              const probe = new Image();
              probe.crossOrigin = "anonymous";
              probe.src = imageUrl as string;
              await new Promise<void>((resolve, reject) => {
                probe.onload = () => resolve();
                probe.onerror = () => reject(new Error("The selected background image could not be read. Choose another image."));
              });
            }
            const middleware = mode === "blur"
              ? await transformer.createBackgroundBlurVideoMiddleware(50)
              : await transformer.createStaticBackgroundVideoMiddleware(imageUrl as string);
            await self.removeVideoMiddleware();
            await self.addVideoMiddleware(middleware);
            if (uploadedBackgroundObjectUrl && uploadedBackgroundObjectUrl !== imageUrl) URL.revokeObjectURL(uploadedBackgroundObjectUrl);
            uploadedBackgroundObjectUrl = imageUrl?.startsWith("blob:") ? imageUrl : null;
            setBackgroundStatus(mode === "blur" ? "Background blur is on." : "Virtual background applied.");
            setNotice(mode === "blur" ? "Background blur is on." : "Virtual background applied.");
            return true;
          } catch (error) {
            const message = error instanceof Error ? error.message : "The camera effect could not be applied.";
            setBackgroundStatus(message);
            return false;
          } finally {
            backgroundBusy = false;
            backgroundButtons.forEach(button => { button.disabled = false; });
          }
        };
        const addBackgroundChoice = (label: string, mode: "none" | "blur" | "image", imageUrl?: string) => {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "lhx-background-choice";
          button.textContent = label;
          button.addEventListener("click", () => void applyBackground(mode, imageUrl));
          backgroundButtons.push(button);
          backgroundChoices.append(button);
        };
        addBackgroundChoice("Original", "none");
        addBackgroundChoice("Blur", "blur");
        addBackgroundChoice("Office", "image", "/study-room-backgrounds/office.svg");
        addBackgroundChoice("Library", "image", "/study-room-backgrounds/library.svg");
        addBackgroundChoice("Study lounge", "image", "/study-room-backgrounds/study-lounge.svg");
        const uploadBackgroundInput = document.createElement("input");
        uploadBackgroundInput.type = "file";
        uploadBackgroundInput.accept = "image/png,image/jpeg,image/webp";
        uploadBackgroundInput.hidden = true;
        const uploadBackgroundButton = document.createElement("button");
        uploadBackgroundButton.type = "button";
        uploadBackgroundButton.className = "lhx-more-secondary-action";
        uploadBackgroundButton.textContent = "＋ Upload your background";
        uploadBackgroundButton.addEventListener("click", () => uploadBackgroundInput.click());
        uploadBackgroundInput.addEventListener("change", () => {
          const image = uploadBackgroundInput.files?.[0];
          uploadBackgroundInput.value = "";
          if (!image) return;
          if (!["image/png", "image/jpeg", "image/webp"].includes(image.type)) {
            setBackgroundStatus("Use a PNG, JPEG or WebP image.");
            return;
          }
          if (image.size > 5 * 1024 * 1024) {
            setBackgroundStatus("Choose an image smaller than 5 MB.");
            return;
          }
          const objectUrl = URL.createObjectURL(image);
          void applyBackground("image", objectUrl).then(applied => {
            if (!applied && uploadedBackgroundObjectUrl !== objectUrl) URL.revokeObjectURL(objectUrl);
          });
        });
        backgroundSection.append(uploadBackgroundButton, uploadBackgroundInput);

        if (joinSession.role === "presenter") {
          const invitationSection = addMoreSection("Invite your class", "Students remain in control of their own camera and microphone.");
          invitationSection.append(
            makeMoreAction("Invite students to turn on cameras", iconCamera, () => sendClassInvitation("camera")),
            makeMoreAction("Invite students to speak", iconMic, () => sendClassInvitation("speak")),
            makeMoreAction("Create student invitation link", iconInvite, async () => {
              closeMoreMenu();
              try {
                const data = await requestJson<{ inviteUrl?: string; title?: string }>(
                  "/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId) + "/invite",
                  { method: "POST", headers: jsonHeaders(), body: "{}" }
                );
                setInviteTitle(data.title || joinSession.title);
                setInviteLink(data.inviteUrl || "");
                setInviteOpen(Boolean(data.inviteUrl));
              } catch (error) {
                setMeetingError(error instanceof Error ? error.message : "The invitation link could not be created.");
              }
            })
          );

          const writersSection = addMoreSection("Smartboard writing access", "Choose which students may write, draw or annotate on the shared whiteboard.");
          const writerList = document.createElement("div");
          writerList.className = "lhx-writer-list";
          writerList.textContent = "Loading students…";
          writersSection.append(writerList);
          let writerRefreshBusy = false;
          const refreshWriterAccess = async () => {
            if (writerRefreshBusy) return;
            writerRefreshBusy = true;
            writerList.textContent = "Loading students…";
            try {
              const [attendanceData, boardData] = await Promise.all([
                requestJson<{ attendees?: Attendee[] }>("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId) + "/attendance"),
                requestJson<{ board?: BoardData }>("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId) + "/board")
              ]);
              const students = (attendanceData.attendees || []).filter(person => person.participant_role !== "presenter");
              const writers = new Set(Array.isArray(boardData.board?.writers) ? boardData.board!.writers : []);
              writerList.replaceChildren();
              if (!students.length) {
                writerList.textContent = "Students will appear here after they join the lecture.";
                return;
              }
              students.forEach(student => {
                const row = document.createElement("div");
                row.className = "lhx-writer-row";
                const identity = document.createElement("span");
                identity.className = "lhx-writer-identity";
                const name = document.createElement("strong");
                name.textContent = student.full_name || "Student";
                const status = document.createElement("small");
                const allowed = writers.has(student.user_id);
                status.textContent = allowed ? "Can write on the Smartboard" : "View-only";
                identity.append(name, status);
                const action = document.createElement("button");
                action.type = "button";
                action.className = "lhx-writer-access-button";
                action.innerHTML = (allowed ? '<span aria-hidden="true">−</span>' : iconBoard) + '<span class="lhx-writer-action-label"></span>';
                const actionLabel = action.querySelector(".lhx-writer-action-label");
                if (actionLabel) actionLabel.textContent = allowed ? "Remove access" : "Invite to write";
                action.addEventListener("click", async () => {
                  action.disabled = true;
                  try {
                    await requestJson("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId) + "/board", {
                      method: "POST", headers: jsonHeaders(),
                      body: JSON.stringify({ userId: student.user_id, action: allowed ? "revoke" : "grant" })
                    });
                    if (!allowed) {
                      meeting?.participants?.broadcastMessage?.("clerkme:lecture-invite", {
                        action: "write",
                        lecturerName: userName,
                        targetUserId: student.user_id,
                        lectureTitle: joinSession.title
                      });
                    }
                    setNotice(allowed
                      ? "Whiteboard writing access removed for " + (student.full_name || "the student") + "."
                      : "Whiteboard writing access granted to " + (student.full_name || "the student") + ". An invitation has been sent.");
                    await refreshWriterAccess();
                  } catch (error) {
                    setMeetingError(error instanceof Error ? error.message : "Whiteboard access could not be updated.");
                    action.disabled = false;
                  }
                });
                row.append(identity, action);
                writerList.append(row);
              });
            } catch (error) {
              writerList.textContent = error instanceof Error ? error.message : "The student list could not be loaded.";
            } finally {
              writerRefreshBusy = false;
            }
          };
          void refreshWriterAccess();
          const refreshButton = document.createElement("button");
          refreshButton.type = "button";
          refreshButton.className = "lhx-more-secondary-action";
          refreshButton.textContent = "Refresh student list";
          refreshButton.addEventListener("click", () => void refreshWriterAccess());
          writersSection.append(refreshButton);
          moreMenu.addEventListener("clerkme:refresh-writers", () => void refreshWriterAccess());
        }
        const lectureSettings = addMoreSection("Lecture settings", "Your camera effects are local to this device. Class permissions can be changed at any time.");
        lectureSettings.append(makeMoreAction("Open attendance and participants", iconInvite, () => {
          closeMoreMenu();
          setActiveTool("people");
          void loadAttendance();
        }));
      }
      const onMoreToggle = () => {
        if (!moreMenu || !moreButton) return;
        moreMenu.hidden = !moreMenu.hidden;
        moreButton.setAttribute("aria-expanded", String(!moreMenu.hidden));
        if (!moreMenu.hidden) moreMenu.dispatchEvent(new Event("clerkme:refresh-writers"));
      };
      const onMoreOutside = (event: Event) => {
        const target = event.target as Node | null;
        if (!target || moreMenu?.contains(target) || moreButton?.contains(target)) return;
        closeMoreMenu();
      };
      moreButton?.addEventListener("click", onMoreToggle);
      document.addEventListener("pointerdown", onMoreOutside);

      const invitationMessageHandler = (message: { type?: string; payload?: { action?: string; lecturerName?: string; targetUserId?: string } }) => {
        if (message.type !== "clerkme:lecture-invite") return;
        const targetUserId = message.payload?.targetUserId;
        if (targetUserId && targetUserId !== meeting?.self?.userId) return;
        const lecturer = message.payload?.lecturerName || "Your lecturer";
        if (message.payload?.action === "write") {
          setNotice(lecturer + " has invited you to contribute on the Smartboard. Your writing access is now enabled.");
          setActiveTool("board");
        } else if (message.payload?.action === "camera") {
          setNotice(lecturer + " is inviting students to turn on their cameras. Use the Camera control when you are ready.");
        } else if (message.payload?.action === "speak") {
          setNotice(lecturer + " is inviting students to speak. Use the Microphone control when you are ready.");
        }
      };
      meeting.participants?.on?.("broadcastedMessage", invitationMessageHandler);

      providerContent.querySelector("[data-lhx-leave]")?.addEventListener("click", () => void leaveLecture());
      providerContent.querySelector("[data-lhx-end]")?.addEventListener("click", () => void endLecture());

      const onProviderState = (event: Event) => {
        const detail = (event as CustomEvent<{ activeSidebar?: boolean }>).detail;
        if (sidebar && typeof detail?.activeSidebar === "boolean") {
          sidebar.style.display = detail.activeSidebar ? "block" : "none";
          sidebar.setAttribute("aria-hidden", String(!detail.activeSidebar));
        }
      };
      provider.addEventListener("rtkStatesUpdate", onProviderState);

      // Keep the lecturer's camera active by default. The microphone remains muted
      // until the lecturer deliberately enables it with the meeting control.
      if (joinSession.role === "presenter" && meeting.self?.enableVideo && !meeting.self.videoEnabled) {
        void Promise.resolve(meeting.self.enableVideo()).catch(error => {
          console.warn("[ClerkMe Lecture Hall] Camera did not start automatically.", error);
          setMeetingError("The lecture is connected, but the camera is off. Use the Camera control and allow browser access.");
        });
      }

      const presence = async () => {
        try {
          await requestJson("/api/lecture-hall/" + encodeURIComponent(joinSession.lectureId) + "/presence", {
            method: "POST", headers: { Accept: "application/json" }
          });
        } catch (error) {
          setMeetingError(error instanceof Error ? error.message : "Your attendance could not be recorded.");
        }
      };
      void presence();

      // Cleanup handlers attached to the rendered room if the provider rerenders.
      roomUiCleanup = () => {
        if (grid) {
          window.removeEventListener("resize", syncGrid);
          window.removeEventListener("orientationchange", syncGrid);
        }
        fullscreenButton?.removeEventListener("click", onFullscreen);
        workspaceMenuButton?.removeEventListener("click", onWorkspaceNavigation);
        document.removeEventListener("fullscreenchange", updateFullscreen);
        recordButton?.removeEventListener("click", onRecord);
        shareButton?.removeEventListener("click", onShareClick);
        meeting?.self?.off?.("screenShareUpdate", onShareUpdate);
        moreButton?.removeEventListener("click", onMoreToggle);
        document.removeEventListener("pointerdown", onMoreOutside);
        meeting?.participants?.off?.("broadcastedMessage", invitationMessageHandler);
        provider?.removeEventListener("rtkStatesUpdate", onProviderState);
      };
      setMeetingState("joined");
      setMeetingError("");
      setMeetingMessage("You are connected to the live classroom.");
      void loadSessions(true);
    };

    let roomUiCleanup: (() => void) | null = null;
    const renderWaiting = () => {
      if (!providerContent || rendered === "waiting") return;
      rendered = "waiting";
      providerContent.innerHTML = '<div class="lhx-state-card"><span class="lhx-state-symbol">◷</span><h2>Waiting for the lecturer</h2><p>Your room has been opened. The lecturer has not started the session yet.</p></div>';
      setMeetingState("waiting");
    };
    const renderEnded = () => {
      if (!providerContent) return;
      rendered = "ended";
      providerContent.innerHTML = '<div class="lhx-state-card"><span class="lhx-state-symbol">✓</span><h2>This lecture has ended</h2><p>You can return to the Lecture Hall to review other sessions.</p></div>';
      setMeetingState("ended");
    };

    const initialise = async () => {
      setMeetingState("loading");
      setMeetingError("");
      setStatus("Loading the live meeting service…");
      try {
        const sdk = await loadRealtimeKit();
        if (cancelled) return;
        setStatus("Creating your secure meeting connection…");
        const initPromise = Promise.resolve(sdk.init({ authToken: joinSession.authToken }) as Promise<MeetingLike>);
        try {
          meeting = await Promise.race([
            initPromise,
            new Promise<never>((_, reject) => window.setTimeout(() => reject(new Error("RealtimeKit did not finish initialising within 25 seconds.")), 25_000))
          ]);
        } catch (error) {
          void initPromise.then(late => late.leave?.()).catch(() => undefined);
          throw error;
        }
        if (cancelled) {
          try { await meeting.leave?.(); } catch {}
          return;
        }
        provider = document.createElement("rtk-ui-provider") as ProviderElement;
        provider.className = "lhx-provider";
        provider.setAttribute("mode", "fill");
        provider.style.width = "100%";
        provider.style.height = "100%";
        provider.style.minHeight = "0";
        provider.style.display = "flex";
        provider.style.flexDirection = "column";
        provider.style.overflow = "hidden";
        provider.style.visibility = "hidden";

        providerContent = document.createElement("div");
        providerContent.className = "lhx-provider-content";
        providerContent.style.flex = "1 1 auto";
        providerContent.style.minHeight = "0";
        providerContent.style.display = "flex";
        providerContent.style.flexDirection = "column";
        provider.append(
          providerContent,
          document.createElement("rtk-participants-audio"),
          document.createElement("rtk-dialog-manager"),
          document.createElement("rtk-notifications")
        );

        // This must be assigned before meeting. RealtimeKit checks it while the
        // provider is initialised; reversing the order can trigger an auto-join.
        provider.showSetupScreen = true;
        provider.mode = "fill";
        provider.meeting = meeting;
        meetingRef.current = meeting;
        providerRef.current = provider;

        socketHandler = payload => {
          const state = String(payload?.state || socketState()).toLowerCase();
          if (rendered !== "setup") return;
          setStatus(state === "connected"
            ? "Secure connection ready. Check your camera and microphone, then enter the room."
            : state === "failed" || state === "disconnected"
              ? "The meeting connection is interrupted. You can retry below."
              : "Connecting to the secure meeting service…");
        };
        meeting.meta?.on?.("socketConnectionUpdate", socketHandler);

        clientErrorHandler = event => {
          const detail = (event as CustomEvent<unknown>).detail;
          const info = detail && typeof detail === "object" ? detail as Record<string, unknown> : {};
          const nested = info.error && typeof info.error === "object" ? info.error as Record<string, unknown> : {};
          const message = String(info.message || nested.message || info.reason || "RealtimeKit reported a meeting error.");
          const safe = friendlyMeetingError(message, "connection");
          console.error("[ClerkMe Lecture Hall] RealtimeKit client error.", { message, code: info.code || nested.code });
          setMeetingError(safe);
          if (rendered === "setup") setStatus(safe);
        };
        window.addEventListener("ClientError", clientErrorHandler);

        roomJoinedHandler = () => {
          if (!cancelled) markJoined();
        };
        roomLeftHandler = payload => {
          if (cancelled || leavingRef.current) return;
          const state = String(payload?.state || meeting?.self?.roomState || "").toLowerCase();
          if (state === "left") {
            void leaveLecture();
          } else if (state === "ended" || state === "kicked" || state === "rejected") {
            renderEnded();
            setMeetingError(state === "ended" ? "The lecturer has ended this lecture." : "You are no longer in this lecture.");
          } else if (state === "disconnected" || state === "failed") {
            rendered = "";
            setMeetingState("disconnected");
            setMeetingError("Your meeting connection was interrupted. Check your connection and reconnect.");
          }
        };
        if (meeting.self?.addListener) {
          meeting.self.addListener("roomJoined", roomJoinedHandler);
          meeting.self.addListener("roomLeft", roomLeftHandler);
        } else {
          meeting.self?.on?.("roomJoined", roomJoinedHandler);
          meeting.self?.on?.("roomLeft", roomLeftHandler);
        }
        stateHandler = event => {
          const detail = (event as CustomEvent<{ meeting?: string; activeSidebar?: boolean }>).detail;
          if (!detail) return;
          if (detail.meeting === "setup") {
            renderSetup();
          } else if (detail.meeting === "joined") {
            markJoined();
          } else if (detail.meeting === "waiting") {
            renderWaiting();
          } else if (detail.meeting === "ended") {
            renderEnded();
          }
        };
        provider.addEventListener("rtkStatesUpdate", stateHandler);

        meetingMountRef.current?.replaceChildren(provider);
        provider.style.visibility = "visible";

        if (meeting.self?.roomJoined || String(meeting.self?.roomState || "").toLowerCase() === "joined") {
          markJoined();
        } else if (String(meeting.self?.roomState || "").toLowerCase() === "waitlisted") {
          renderWaiting();
        } else {
          renderSetup();
        }
      } catch (error) {
        if (cancelled) return;
        const detail = error instanceof Error ? error.message : "The meeting could not be initialised.";
        console.error("[ClerkMe Lecture Hall] Meeting initialisation failed.", detail);
        setMeetingState("error");
        setMeetingError(friendlyMeetingError(detail, "connection"));
        setStatus("The meeting did not finish opening. Use Retry connection to try again.");
      }
    };

    void initialise();
    return () => {
      cancelled = true;
      if (nativeJoinHideTimer) window.clearTimeout(nativeJoinHideTimer);
      roomUiCleanup?.();
      try {
        if (roomJoinedHandler) {
          if (meeting?.self?.removeListener) meeting.self.removeListener("roomJoined", roomJoinedHandler);
          else meeting?.self?.off?.("roomJoined", roomJoinedHandler);
        }
        if (roomLeftHandler) {
          if (meeting?.self?.removeListener) meeting.self.removeListener("roomLeft", roomLeftHandler);
          else meeting?.self?.off?.("roomLeft", roomLeftHandler);
        }
        if (socketHandler) meeting?.meta?.off?.("socketConnectionUpdate", socketHandler);
        if (clientErrorHandler) window.removeEventListener("ClientError", clientErrorHandler);
        if (stateHandler && provider) provider.removeEventListener("rtkStatesUpdate", stateHandler);
      } catch {}
      try { void meeting?.leave?.(); } catch {}
      if (meetingRef.current === meeting) meetingRef.current = null;
      if (providerRef.current === provider) providerRef.current = null;
      if (provider?.parentElement) provider.parentElement.removeChild(provider);
    };
  }, [joinSession, retryKey, userName, leaveLecture, endLecture, loadSessions, onOpenWorkspaceNavigation]);

  const enterRoom = async () => {
    if (!meetingRef.current || meetingJoinBusy) return;
    setMeetingJoinBusy(true);
    setMeetingError("");
    setMeetingMessage("Joining the live classroom…");
    try {
      const meeting = meetingRef.current;
      const displayName = userName.trim() || "ClerkMe student";
      try {
        const nameUpdate = meeting.self?.setName?.(displayName);
        if (nameUpdate && typeof (nameUpdate as Promise<unknown>).then === "function") {
          void Promise.resolve(nameUpdate).catch(() => undefined);
        }
      } catch {}
      if (typeof meeting.join !== "function") throw new Error("The meeting service did not provide a Join action.");
      await Promise.race([
        Promise.resolve(meeting.join()),
        new Promise<never>((_, reject) => window.setTimeout(() => reject(new Error("The meeting did not confirm entry within 30 seconds. Check your network and retry.")), 30_000))
      ]);
      const roomState = String(meeting.self?.roomState || "").toLowerCase();
      if (meeting.self?.roomJoined || roomState === "joined") {
        setMeetingState("joined");
        setMeetingJoinBusy(false);
      } else if (roomState === "waitlisted" || roomState === "waiting") {
        setMeetingState("waiting");
      } else {
        throw new Error("The Join request returned, but the meeting has not confirmed that you entered. Current room state: " + (roomState || "not reported") + ".");
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not enter the meeting.";
      console.error("[ClerkMe Lecture Hall] Explicit Join failed.", {
        detail: message,
        roomState: meetingRef.current?.self?.roomState || "unknown"
      });
      setMeetingError(friendlyMeetingError(message, "join"));
      setMeetingMessage("We could not enter the room. Check the message below and try again.");
    } finally {
      setMeetingJoinBusy(false);
    }
  };

  const filteredSessions = sessions.filter(item => {
    const needle = search.trim().toLowerCase();
    const matchesSearch = !needle || [item.title, item.topic, item.description, item.lecturer_name].some(value => String(value || "").toLowerCase().includes(needle));
    const matchesFilter = filter === "all"
      || (filter === "live" && item.status === "live")
      || (filter === "upcoming" && item.status === "scheduled")
      || (filter === "past" && (item.status === "ended" || item.status === "cancelled"));
    return matchesSearch && matchesFilter;
  });
  const liveCount = sessions.filter(item => item.status === "live").length;
  const upcomingCount = sessions.filter(item => item.status === "scheduled").length;
  const pastCount = sessions.filter(item => item.status === "ended" || item.status === "cancelled").length;
  const statusName = (item: LectureSession) => item.status === "live" ? "Live now" : item.status === "scheduled" ? "Upcoming" : item.status === "ended" ? "Ended" : "Cancelled";

  return (
    <section className={"lecture-hall-workspace lhx-workspace" + (!isActive ? (meetingMinimized ? " is-detached" : " is-inactive") : "")} aria-label="ClerkMe Lecture Hall">
      {!joinSession ? selectedArchive ? <section className="lhx-archive-page">
        <div className="lhx-archive-header">
          <button type="button" className="lhx-back-button" onClick={() => { setSelectedArchive(null); setArchiveData(null); setArchiveError(""); }}>← Back to lectures</button>
          <div>
            <span className="lhx-eyebrow lhx-eyebrow-light">LECTURE ARCHIVE</span>
            <h1>{selectedArchive.title}</h1>
            <p>{lectureDate(selectedArchive.starts_at, selectedArchive.timezone)} · {selectedArchive.lecturer_name || "Lecturer"} · {selectedArchive.status === "cancelled" ? "Cancelled" : "Completed"}</p>
          </div>
        </div>
        {archiveLoading ? <div className="lhx-empty"><span className="lhx-spinner"/><strong>Loading lecture archive…</strong></div> : <>
          {archiveError && <div className="lhx-alert" role="alert">{archiveError}</div>}
          <div className="lhx-archive-grid">
            <section className="lhx-archive-panel">
              <header><div><span className="lhx-eyebrow lhx-eyebrow-light">ATTENDANCE</span><h2>{archiveData?.isLecturer ? "Class register" : "Your attendance"}</h2><p>{archiveData?.isLecturer ? "Students who actually joined this lecture." : "Your recorded participation in this lecture."}</p></div><span className="lhx-autosave">{archiveData?.attendees.length || 0} {archiveData?.isLecturer ? "attendees" : "record"}</span></header>
              {archiveData?.attendees.length ? <div className="lhx-archive-attendance">
                {archiveData.attendees.map(person => <article key={person.user_id}>
                  <span className="lhx-lecturer-avatar">{(person.full_name || "S").trim().slice(0,1).toUpperCase()}</span>
                  <div><strong>{person.full_name}</strong><small>{person.participant_role === "presenter" ? "Lecturer" : "Student"} · {person.join_count || 0} {person.join_count === 1 ? "visit" : "visits"}</small></div>
                  <div className="lhx-archive-duration"><strong>{durationLabel(Number(person.attended_seconds) || 0)}</strong><small>{person.first_joined_at ? "Joined " + new Date(person.first_joined_at * 1000).toLocaleString("en-GB") : "Not recorded"}</small></div>
                </article>)}
                {archiveData.isLecturer && <button type="button" className="lhx-button lhx-button-secondary" onClick={() => {
                  const quote = (value: unknown) => '"' + String(value ?? "").replace(/"/g, '""') + '"';
                  const rows = [
                    ["Student","Role","Attendance minutes","Visits","First joined","Last joined"],
                    ...archiveData.attendees.map(person => [person.full_name,person.participant_role === "presenter" ? "Lecturer" : "Student",Math.round((Number(person.attended_seconds)||0)/60),person.join_count,person.first_joined_at ? new Date(person.first_joined_at*1000).toISOString() : "",person.last_joined_at ? new Date(person.last_joined_at*1000).toISOString() : ""])
                  ];
                  const blob = new Blob(["\uFEFF" + rows.map(row => row.map(quote).join(",")).join("\r\n")], {type:"text/csv;charset=utf-8"});
                  const url = URL.createObjectURL(blob);
                  const link = document.createElement("a"); link.href = url; link.download = "clerkme-lecture-attendance.csv"; link.click();
                  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
                }}>Export attendance CSV</button>}
              </div> : <p className="lhx-empty-inline">No completed attendance records are available for this lecture.</p>}
            </section>
            <section className="lhx-archive-panel lhx-archive-video-panel">
              <header><div><span className="lhx-eyebrow lhx-eyebrow-light">LECTURE RECORDING</span><h2>Watch this lecture</h2><p>The recording is available only to the lecturer and students recorded as having attended.</p></div></header>
              {archiveSegmentUrl ? <video className="lhx-archive-video" src={archiveSegmentUrl} controls playsInline preload="metadata"/> : archiveData?.recording?.driveCopyUrl ? <a className="lhx-button lhx-button-primary" href={archiveData.recording.driveCopyUrl} target="_blank" rel="noreferrer">Open saved recording</a> : <div className="lhx-archive-recording-empty"><Icon name="video"/><strong>{archiveData?.recording?.status === "uploading" || archiveData?.recording?.status === "processing" ? "Recording is still being processed" : archiveData?.recording?.status === "expired" ? "The recording has expired" : "No playable recording is available"}</strong><span>{archiveData?.recording?.status === "expired" ? "The temporary recording retention period has ended." : "Attendance remains available even when a recording was not saved."}</span></div>}
              {(archiveData?.recording?.segments || []).filter(segment => segment.status === "ready" && segment.watchUrl).length > 1 && <div className="lhx-archive-segments">
                <strong>Recording parts</strong>
                {(archiveData?.recording?.segments || []).filter(segment => segment.status === "ready" && segment.watchUrl).map(segment => <button key={segment.recordingId} type="button" className={archiveSegmentUrl === segment.watchUrl ? "is-active" : ""} onClick={() => setArchiveSegmentUrl(segment.watchUrl)}>Part {segment.segmentNumber}{segment.durationSeconds ? " · " + durationLabel(segment.durationSeconds) : ""}</button>)}
              </div>}
              {archiveData?.recording?.downloadUrl && <a className="lhx-archive-download" href={archiveData.recording.downloadUrl}>Download recording</a>}
              {archiveData?.recording?.expiresAt && archiveData.recording.expiresAt * 1000 > Date.now() && <small className="lhx-archive-expiry">Temporary recording available until {new Date(archiveData.recording.expiresAt * 1000).toLocaleDateString("en-GB")}</small>}
            </section>
          </div>
        </>}
      </section> : <>
        <div className="lhx-home-drawer-wrap">
          <button type="button" className="lhx-home-drawer-trigger" aria-expanded={desktopDrawerOpen} aria-controls="lhx-home-drawer" onClick={() => setDesktopDrawerOpen(value => !value)}>
            <span aria-hidden="true">☰</span> Lecture filters
          </button>
          {desktopDrawerOpen && <nav className="lhx-home-drawer" id="lhx-home-drawer" aria-label="Lecture filters">
            <button type="button" onClick={() => { setFilter("all"); setDesktopDrawerOpen(false); }}>All lectures</button>
            <button type="button" onClick={() => { setFilter("live"); setDesktopDrawerOpen(false); }}>Live lectures</button>
            <button type="button" onClick={() => { setFilter("upcoming"); setDesktopDrawerOpen(false); }}>Upcoming lectures</button>
            <button type="button" onClick={() => { setFilter("past"); setDesktopDrawerOpen(false); }}>Past lectures</button>
            <button type="button" onClick={() => { setCreateOpen(true); setDesktopDrawerOpen(false); }}>Create a lecture</button>
          </nav>}
        </div>
        <header className="lhx-hero">
          <div className="lhx-hero-copy">
            <span className="lhx-eyebrow">CLERKME · LIVE LEARNING</span>
            <h1>Your virtual lecture room.</h1>
            <p>Teach face-to-face, share your screen, bring students into the discussion and keep the class together.</p>
            <div className="lhx-hero-actions">
              <button type="button" className="lhx-button lhx-button-primary" onClick={() => setCreateOpen(true)} disabled={!providerReady}>
                <Icon name="video"/> Create a lecture
              </button>
              <span className="lhx-hero-note"><Icon name="shield"/> Private, browser-based meetings</span>
            </div>
          </div>
          <div className="lhx-hero-visual" aria-hidden="true">
            <div className="lhx-hero-screen"><span className="lhx-screen-dot"/><span className="lhx-screen-dot"/><span className="lhx-screen-dot"/><div className="lhx-screen-person"><i/><b/><small/></div><div className="lhx-screen-tile"><i/><b/></div></div>
            <div className="lhx-hero-caption"><span><i/> LIVE CLASSROOM</span><strong>One room. Your whole class.</strong></div>
          </div>
        </header>

        <div className="lhx-overview-grid">
          <article><span className="lhx-stat-icon is-live"><i/></span><div><strong>{liveCount}</strong><span>Live now</span></div></article>
          <article><span className="lhx-stat-icon"><Icon name="calendar"/></span><div><strong>{upcomingCount}</strong><span>Upcoming</span></div></article>
          <article><span className="lhx-stat-icon"><Icon name="notes"/></span><div><strong>{pastCount}</strong><span>Past sessions</span></div></article>
        </div>

        {pageError && <div className="lhx-alert" role="alert">{pageError}<button type="button" onClick={() => setPageError("")}>Dismiss</button></div>}
        {notice && <div className="lhx-notice" role="status">{notice}<button type="button" onClick={() => setNotice("")}>×</button></div>}
        {!providerReady && <div className="lhx-alert" role="status">The live meeting service is not ready at the moment. You can still review existing lectures.</div>}

        <div className="lhx-library-heading">
          <div><span className="lhx-eyebrow lhx-eyebrow-light">YOUR CLASSROOMS</span><h2>Lectures</h2><p>Open a live class or prepare the next session.</p></div>
          <button type="button" className="lhx-button lhx-button-secondary" onClick={() => void loadSessions()} disabled={loading}><Icon name="refresh"/> Refresh</button>
        </div>

        <div className="lhx-library-tools">
          <label className="lhx-search"><Icon name="search"/><input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search lectures, topics or lecturers"/></label>
          <div className="lhx-filter-tabs" role="group" aria-label="Filter lectures">
            {(["all", "live", "upcoming", "past"] as const).map(value => <button key={value} type="button" className={filter === value ? "is-active" : ""} onClick={() => setFilter(value)}>{value === "all" ? "All" : value === "live" ? "Live" : value === "upcoming" ? "Upcoming" : "Past"}</button>)}
          </div>
        </div>

        {loading ? <div className="lhx-empty"><span className="lhx-spinner"/><strong>Loading your lectures…</strong></div>
          : filter === "past" ? <section className="lhx-past-picker" aria-label="Past lecture selector">
            <header className="lhx-past-picker-header">
              <div><span className="lhx-eyebrow lhx-eyebrow-light">LECTURE HISTORY</span><h3>Select a past lecture</h3><p>Choose a session to open its attendance register and available recording.</p></div>
              <span className="lhx-past-picker-count">{filteredSessions.length} of {pastCount} sessions</span>
            </header>
            {filteredSessions.length ? <label className="lhx-past-picker-select">
              <span>Choose a lecture</span>
              <select defaultValue="" aria-label="Choose a past lecture" onChange={event => {
                const selected = filteredSessions.find(item => item.id === event.target.value);
                if (selected) void openArchive(selected);
                event.currentTarget.value = "";
              }}>
                <option value="" disabled>Select a lecture to view…</option>
                {filteredSessions.map(item => <option key={item.id} value={item.id}>{item.title} · {lectureDate(item.starts_at, item.timezone)} · {item.lecturer_name || "Lecturer"} · {statusName(item)}</option>)}
              </select>
            </label> : <div className="lhx-past-picker-empty"><strong>{pastCount ? "No matching past lectures" : "No past lectures yet"}</strong><span>{pastCount ? "Try another search term to find the lecture." : "Completed and cancelled sessions will appear here."}</span></div>}
          </section>
        : filteredSessions.length === 0 ? <div className="lhx-empty"><span className="lhx-empty-icon"><Icon name="calendar"/></span><h3>{sessions.length ? "No matching lectures" : "Your lecture hall is ready"}</h3><p>{sessions.length ? "Try another search or filter." : "Create a lecture and invite your class to join you."}</p>{!sessions.length && <button type="button" className="lhx-button lhx-button-primary" onClick={() => setCreateOpen(true)} disabled={!providerReady}>Create your first lecture</button>}</div>
          : <div className="lhx-session-grid">
            {filteredSessions.map(item => <article className="lhx-session-card" key={item.id}>
              <div className="lhx-card-topline"><span className={"lhx-status-pill is-" + item.status}><i/>{statusName(item)}</span><span className="lhx-card-visibility">{item.visibility === "public" ? "Public" : "Invitation only"}</span></div>
              <h3>{item.title}</h3>
              <p className="lhx-card-topic">{item.topic || item.description || "Live teaching session"}</p>
              <div className="lhx-card-meta"><span><Icon name="people"/>{item.participant_count || 1} enrolled</span><span><Icon name="calendar"/>{lectureDate(item.starts_at, item.timezone)}</span></div>
              <div className="lhx-card-footer">
                <span className="lhx-lecturer-avatar">{(item.lecturer_name || "L").trim().slice(0, 1).toUpperCase()}</span>
                <span className="lhx-lecturer-name">{item.lecturer_name || "Lecturer"}<small>{item.member_role === "presenter" ? "You are the lecturer" : "Classroom host"}</small></span>
                {(item.status === "live" || item.status === "scheduled") && <button type="button" className="lhx-card-join" onClick={() => void joinLecture(item.id)} disabled={!providerReady || joinBusyId === item.id}>{joinBusyId === item.id ? "Opening…" : item.member_role === "presenter" ? "Start lecture" : "Join"} <Icon name="arrow"/></button>}
                {(item.status === "ended" || item.status === "cancelled") && <button type="button" className="lhx-card-join" onClick={() => void openArchive(item)} disabled={archiveLoading}>{archiveLoading ? "Opening…" : "View lecture history"} <Icon name="arrow"/></button>}
              </div>
              {item.member_role === "presenter" && item.visibility === "invite" && item.status !== "ended" && item.status !== "cancelled" && <button type="button" className="lhx-card-invite" onClick={() => void createInvite(item)}><Icon name="copy"/> Generate invitation link</button>}
            </article>)}
          </div>}
      </> : <div className="lhx-live-workspace">
        <div className="lhx-live-intro">
          <button type="button" className="lhx-back-button" onClick={() => void leaveLecture()}><span>←</span> Lecture Hall</button>
          <div><span className="lhx-eyebrow lhx-eyebrow-light">{joinSession.role === "presenter" ? "LECTURER VIEW" : "STUDENT VIEW"}</span><h1>{joinSession.title}</h1></div>
        </div>
        <div className={"lhx-provider-shell" + (meetingState === "joined" ? " is-joined" : " is-prejoin") + (meetingMinimized && !isActive ? " is-minimized" : "")}>
          <div ref={meetingMountRef} className="lhx-provider-mount"/>
          {meetingMinimized && !isActive && <button type="button" className="lhx-mini-restore" onClick={() => { onReturnToWorkspace?.(); setMeetingMinimized(false); }} aria-label="Return to the live lecture">Return to lecture</button>}
        </div>
        {notice && <div className="lhx-notice" role="status">{notice}<button type="button" onClick={() => setNotice("")} aria-label="Dismiss message">×</button></div>}

        {meetingState !== "joined" && <div className="lhx-prejoin-panel">
          <div className="lhx-prejoin-copy"><span className="lhx-prejoin-icon"><Icon name="shield"/></span><div><strong>{meetingState === "waiting" ? "Waiting for the lecturer" : meetingState === "ended" ? "This lecture has ended" : meetingState === "error" || meetingState === "disconnected" ? "Connection needs attention" : meetingState === "setup" ? "Ready to enter?" : "Preparing your meeting"}</strong><p>{meetingMessage}</p></div></div>
          {meetingError && <div className="lhx-inline-error" role="alert">{meetingError}</div>}
          {meetingState === "setup" && <button type="button" className="lhx-button lhx-button-primary lhx-enter-button" onClick={() => void enterRoom()} disabled={meetingJoinBusy}>{meetingJoinBusy ? "Joining…" : joinSession.role === "presenter" ? "Start lecture" : "Join lecture"} <Icon name="arrow"/></button>}
          {(meetingState === "error" || meetingState === "disconnected") && <button type="button" className="lhx-button lhx-button-primary" onClick={() => setRetryKey(value => value + 1)}>Retry connection</button>}
          {(meetingState === "ended" || meetingState === "waiting") && <button type="button" className="lhx-button lhx-button-secondary" onClick={() => void leaveLecture()}>Return to Lecture Hall</button>}
        </div>}

        {meetingError && meetingState === "joined" && <div className="lhx-alert" role="alert">{meetingError}<button type="button" onClick={() => setMeetingError("")}>Dismiss</button></div>}
        {recordingError && <div className="lhx-alert" role="alert">{recordingError}<button type="button" onClick={() => setRecordingError("")}>Dismiss</button></div>}

        {meetingState === "joined" && <section className="lhx-class-tools">
          <div className="lhx-tools-heading"><div><span className="lhx-eyebrow lhx-eyebrow-light">CLASSROOM WORKSPACE</span><h2>Teaching tools</h2></div><span className="lhx-tools-save-note">Your notes are private to your account</span></div>
          <div className="lhx-tool-tabs" role="tablist" aria-label="Lecture tools">
            <button type="button" role="tab" aria-selected={activeTool === "overview"} className={activeTool === "overview" ? "is-active" : ""} onClick={() => setActiveTool("overview")}><Icon name="video"/> Overview</button>
            <button type="button" role="tab" aria-selected={activeTool === "notes"} className={activeTool === "notes" ? "is-active" : ""} onClick={() => setActiveTool("notes")}><Icon name="notes"/> Notes</button>
            <button type="button" role="tab" aria-selected={activeTool === "board"} className={activeTool === "board" ? "is-active" : ""} onClick={() => setActiveTool("board")}><Icon name="board"/> Whiteboard</button>
            <button type="button" role="tab" aria-selected={activeTool === "quiz"} className={activeTool === "quiz" ? "is-active" : ""} onClick={() => setActiveTool("quiz")}><Icon name="quiz"/> Quiz</button>
            <button type="button" role="tab" aria-selected={activeTool === "questions"} className={activeTool === "questions" ? "is-active" : ""} onClick={() => setActiveTool("questions")}><Icon name="question"/> Q&amp;A</button>
            <button type="button" role="tab" aria-selected={activeTool === "people"} className={activeTool === "people" ? "is-active" : ""} onClick={() => setActiveTool("people")}><Icon name="people"/> People</button>
          </div>
          <div className="lhx-tool-panel">
            {activeTool === "overview" && <div className="lhx-overview-panel"><div><span className="lhx-eyebrow lhx-eyebrow-light">LIVE CLASSROOM</span><h3>Everything in one room.</h3><p>{joinSession.role === "presenter" ? "Use the meeting controls to manage your camera, microphone, participants, chat and screen sharing. Teaching tools are available here beneath the video room." : "Use the meeting controls to turn on your camera or microphone, open the participant list, chat with the class and share your screen when permitted."}</p></div><div className="lhx-overview-cards"><article><Icon name="video"/><strong>Face-to-face</strong><span>Live camera and microphone controls</span></article><article><Icon name="share"/><strong>Present</strong><span>Share slides, documents or your screen</span></article><article><Icon name="quiz"/><strong>Engage</strong><span>Quizzes, questions and a shared board</span></article></div></div>}

            {activeTool === "notes" && <div className="lhx-notes-panel"><div className="lhx-panel-heading"><div><span className="lhx-eyebrow lhx-eyebrow-light">PERSONAL NOTES</span><h3>Lecture notes</h3><p>Capture important points as the class progresses.</p></div><span className="lhx-autosave">Saved on this device</span></div><textarea value={notes} onChange={event => setNotes(event.target.value)} maxLength={12000} placeholder={"Start writing your notes…\n\n• Key concepts\n• Clinical pearls\n• Questions to revisit"} aria-label="Private lecture notes"/></div>}

            {activeTool === "board" && <div className="lhx-board-panel">
              <div className="lhx-panel-heading"><div><span className="lhx-eyebrow lhx-eyebrow-light">COLLABORATIVE TEACHING</span><h3>Smartboard</h3><p>{boardCanEdit ? "Annotate, sketch, highlight and organise ideas across multiple pages. Changes are shared with this class." : "You are viewing the lecturer's shared smartboard."}</p></div><span className="lhx-autosave">{boardStatus}</span></div>
              <div className="lhx-smartboard-toolbar">
                <div className="lhx-smartboard-tools">
                  <label className="lhx-smartboard-field"><span>Tool</span><select value={boardTool} disabled={!boardCanEdit} onChange={event => setBoardTool(event.target.value as BoardTool)}><option value="pen">✎ Pen</option><option value="highlighter">▰ Highlighter</option><option value="eraser">⌫ Eraser</option><option value="line">／ Line</option><option value="rectangle">▱ Rectangle</option><option value="circle">◯ Circle</option><option value="text">T Text</option></select></label>
                  <label className="lhx-smartboard-field"><span>Colour</span><input type="color" value={boardColor} disabled={!boardCanEdit || boardTool === "eraser"} onChange={event => setBoardColor(event.target.value)} aria-label="Smartboard pen colour"/></label>
                  <label className="lhx-smartboard-field lhx-width-field"><span>Thickness · {boardWidth}</span><input type="range" min="1" max="12" value={boardWidth} disabled={!boardCanEdit} onChange={event => setBoardWidth(Number(event.target.value))} aria-label="Stroke thickness"/></label>
                  <label className="lhx-smartboard-field"><span>Paper</span><select value={board.background || "plain"} disabled={!boardCanEdit} onChange={event => { setBoard(current => ({ ...current, background: event.target.value as BoardData["background"] })); markBoardChanged(); }}><option value="plain">Plain</option><option value="grid">Grid</option><option value="lined">Ruled</option></select></label>
                </div>
                <div className="lhx-smartboard-actions">
                  <label className="lhx-smartboard-field lhx-page-field"><span>Page</span><select value={board.activePageId} onChange={event => { setBoard(current => ({ ...current, activePageId: event.target.value })); markBoardChanged(); }} aria-label="Smartboard page">{board.pages.map((page, index) => <option key={page.id} value={page.id}>{page.title || "Page " + (index + 1)}</option>)}</select></label>
                  {boardCanEdit && <button type="button" className="lhx-smartboard-action" onClick={addBoardPage}>＋ Page</button>}
                  {boardCanEdit && <button type="button" className="lhx-smartboard-action" onClick={undoBoard}>↶ Undo</button>}
                  {boardCanEdit && <button type="button" className="lhx-smartboard-action is-danger" onClick={clearBoardPage}>Clear</button>}
                  <button type="button" className="lhx-smartboard-action" onClick={exportBoardImage}>↓ Export</button>
                </div>
              </div>
              <canvas ref={canvasRef} className={"lhx-board-canvas" + (boardCanEdit ? " is-editable" : "")} onPointerDown={startStroke} onPointerMove={moveStroke} onPointerUp={finishStroke} onPointerCancel={finishStroke} aria-label="Shared smartboard canvas"/>
              <p className="lhx-smartboard-hint">{boardCanEdit ? "Tip: choose Text, then tap the canvas to place a note. Use shapes for diagrams and the eraser to remove marks." : "This board is read-only for your account."}</p>
            </div>}

            {activeTool === "quiz" && <div className="lhx-quiz-panel"><div className="lhx-panel-heading"><div><span className="lhx-eyebrow lhx-eyebrow-light">ACTIVE RECALL</span><h3>Live knowledge check</h3><p>Launch a question or answer the lecturer's active quiz.</p></div>{quiz && <span className="lhx-status-pill is-live"><i/> Quiz available</span>}</div>
              {joinSession.role === "presenter" && <div className="lhx-quiz-builder">
                <div className="lhx-quiz-mode-tabs" role="group" aria-label="Quiz creation method">
                  <button type="button" className={quizCreatorMode === "ai" ? "is-active" : ""} onClick={() => setQuizCreatorMode("ai")}>✦ Generate with AI</button>
                  <button type="button" className={quizCreatorMode === "manual" ? "is-active" : ""} onClick={() => setQuizCreatorMode("manual")}>Write one manually</button>
                </div>
                <form className="lhx-quiz-create" onSubmit={createQuiz}>
                  <h4>{quizCreatorMode === "ai" ? "AI quiz generator" : "Manual single-question quiz"}</h4>
                  <label>Quiz title<input value={quizTitle} onChange={event => setQuizTitle(event.target.value)} required maxLength={100} placeholder="e.g. Paediatric respiratory disorders"/></label>
                  {quizCreatorMode === "ai" ? <>
                    <label>Topic or lecture title<input value={quizTopic} onChange={event => setQuizTopic(event.target.value)} maxLength={160} placeholder="e.g. Bronchial asthma in children"/></label>
                    <label>Type lecture notes or teaching content<textarea className="lhx-ai-source-text" value={quizSourceText} onChange={event => setQuizSourceText(event.target.value)} maxLength={65000} placeholder="Paste your lecture notes, key learning points or the text you want the AI to use…"/></label>
                    <div className="lhx-quiz-upload">
                      <label>Or upload lecture material<input type="file" accept={STUDY_FILE_ACCEPT} onChange={event => setQuizSourceFile(event.target.files?.[0] || null)}/></label>
                      {quizSourceFile && <div className="lhx-quiz-file"><span>📄 {quizSourceFile.name}</span><button type="button" onClick={() => setQuizSourceFile(null)}>Remove</button></div>}
                      <small>Supports PDF, PowerPoint, Word, spreadsheets, text files and scanned pages. ClerkMe extracts the content before generating questions.</small>
                    </div>
                    <div className="lhx-quiz-ai-config">
                      <label>Number of questions<input type="number" min="1" max="30" step="1" value={quizQuestionCount} onChange={event => setQuizQuestionCount(event.target.value)} required/></label>
                      <label>Difficulty<select value={quizDifficulty} onChange={event => setQuizDifficulty(event.target.value)}><option value="mixed">Mixed level</option><option value="foundational">Foundational</option><option value="intermediate">Intermediate</option><option value="challenging">Challenging</option></select></label>
                    </div>
                  </> : <>
                    <label>Question<textarea value={quizPrompt} onChange={event => setQuizPrompt(event.target.value)} required minLength={5} maxLength={800} placeholder="Write a single-best-answer question…"/></label>
                    <div className="lhx-options-grid">{quizOptions.map((value, index) => <label key={index}>Option {String.fromCharCode(65 + index)}<input value={value} onChange={event => setQuizOptions(current => current.map((item, i) => i === index ? event.target.value : item))} maxLength={240}/></label>)}</div>
                    <label>Correct option<select value={quizCorrect} onChange={event => setQuizCorrect(event.target.value)}>{quizOptions.map((_, index) => <option key={index} value={index}>{String.fromCharCode(65 + index)}</option>)}</select></label>
                  </>}
                  <div className="lhx-quiz-config"><label>Time limit<select value={quizDuration} onChange={event => setQuizDuration(event.target.value)}><option value="3">3 minutes</option><option value="5">5 minutes</option><option value="10">10 minutes</option><option value="15">15 minutes</option><option value="30">30 minutes</option></select></label><button type="submit" className="lhx-button lhx-button-primary" disabled={quizBusy || (quizCreatorMode === "ai" ? Number(quizQuestionCount) < 1 || Number(quizQuestionCount) > 30 || (!quizSourceFile && quizSourceText.trim().length < 20) : !quizPrompt.trim() || quizOptions.filter(item => item.trim()).length < 2)}>{quizBusy ? quizSourceBusy ? "Reading material…" : quizCreatorMode === "ai" ? "Generating questions…" : "Launching…" : quizCreatorMode === "ai" ? "Generate and launch quiz" : "Launch manual quiz"}</button></div>
                </form>
              </div>}
              <div className="lhx-active-quiz">{quizLoading ? <p>Checking for a live quiz…</p> : !quiz ? <p>No active quiz yet. The lecturer can launch one at any time.</p> : <><div className="lhx-quiz-meta"><strong>{quiz.title}</strong><span>{Math.max(0, Math.ceil((quiz.endsAt - Date.now() / 1000) / 60))} min left</span></div>{quiz.questions.map((question, index) => <fieldset key={question.id}><legend>Question {index + 1}: {question.prompt}</legend>{question.options.map(option => <label key={option.id} className={quizAnswers[question.id] === option.id ? "is-picked" : ""}><input type="radio" name={question.id} value={option.id} checked={quizAnswers[question.id] === option.id} disabled={quiz.submitted || quiz.expired || joinSession.role === "presenter"} onChange={() => setQuizAnswers(current => ({ ...current, [question.id]: option.id }))}/>{option.text}</label>)}</fieldset>)}{quiz.result ? <strong className="lhx-quiz-result">Your score: {quiz.result.score} / {quiz.result.total} <span>({quiz.result.total ? Math.round((quiz.result.score / quiz.result.total) * 100) : 0}%)</span></strong> : quiz.expired ? <p>This quiz has closed.</p> : joinSession.role === "viewer" ? <button type="button" className="lhx-button lhx-button-primary" disabled={quizBusy || !Object.keys(quizAnswers).length} onClick={() => void submitQuiz()}>{quizBusy ? "Submitting…" : "Submit answers"}</button> : <p className="lhx-quiz-note">The answer key remains private until students submit.</p>}</>}</div>
            </div>}

            {activeTool === "questions" && <div className="lhx-questions-panel"><div className="lhx-panel-heading"><div><span className="lhx-eyebrow lhx-eyebrow-light">CLASS DISCUSSION</span><h3>Questions &amp; answers</h3><p>Students can send questions without interrupting the lecturer.</p></div><button type="button" className="lhx-button lhx-button-secondary" onClick={() => void loadQuestions()}>Refresh</button></div>{joinSession.role === "viewer" && <form className="lhx-ask-form" onSubmit={sendQuestion}><input value={questionDraft} onChange={event => setQuestionDraft(event.target.value)} maxLength={500} placeholder="Ask the lecturer a question…" required minLength={4}/><button type="submit" className="lhx-button lhx-button-primary" disabled={questionBusy || questionDraft.trim().length < 4}>{questionBusy ? "Sending…" : "Send question"}</button></form>}<div className="lhx-question-list">{questions.length ? questions.map(item => <article key={item.id}><div><strong>{item.display_name}</strong><span className={"lhx-question-state is-" + item.status}>{item.status}</span></div><p>{item.question}</p>{joinSession.role === "presenter" && item.status === "open" && <footer><button type="button" onClick={() => void moderateQuestion(item, "answered")}>Mark answered</button><button type="button" onClick={() => void moderateQuestion(item, "dismissed")}>Dismiss</button></footer>}</article>) : <p className="lhx-empty-inline">No questions have been sent yet.</p>}</div></div>}

            {activeTool === "people" && <div className="lhx-people-panel"><div className="lhx-panel-heading"><div><span className="lhx-eyebrow lhx-eyebrow-light">CLASS REGISTER</span><h3>Attendance</h3><p>{attendanceIsLecturer ? "Track the class register and export attendance." : "Your attendance record for this lecture."}</p></div>{attendanceIsLecturer && <div className="lhx-people-actions"><button type="button" className="lhx-button lhx-button-secondary" onClick={() => void loadAttendance()} disabled={attendeesLoading}>Refresh</button><button type="button" className="lhx-button lhx-button-secondary" onClick={exportAttendance} disabled={!attendees.length}>Export CSV</button></div>}</div>{attendeesLoading ? <p>Loading attendance…</p> : attendees.length ? <div className="lhx-attendance-list">{attendees.map(person => <div key={person.user_id}><span className="lhx-lecturer-avatar">{(person.full_name || "S").slice(0, 1).toUpperCase()}</span><span><strong>{person.full_name}</strong><small>{person.participant_role === "presenter" ? "Lecturer" : "Student"} · {person.join_count} {person.join_count === 1 ? "visit" : "visits"}</small></span><span>{attendanceIsLecturer ? (person.active_since ? "In room" : "Away") : "Attendance recorded"}</span><small>{durationLabel(Number(person.attended_seconds) || 0)}</small></div>)}</div> : <p className="lhx-empty-inline">{attendanceIsLecturer ? "No student attendance has been recorded yet." : "Your attendance has not yet been recorded."}</p>}</div>}
          </div>
        </section>}
      </div>}

      {createOpen && <div className="lhx-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setCreateOpen(false); }}><section className="lhx-modal" role="dialog" aria-modal="true" aria-labelledby="lhx-create-title"><header><div><span className="lhx-eyebrow lhx-eyebrow-light">NEW CLASSROOM</span><h2 id="lhx-create-title">Create a lecture</h2><p>Set up your room and invite your students.</p></div><button type="button" aria-label="Close" onClick={() => setCreateOpen(false)}><Icon name="close"/></button></header><form onSubmit={createLecture}><label>Lecture title<input value={createTitle} onChange={event => setCreateTitle(event.target.value)} placeholder="e.g. Paediatric respiratory disorders" required minLength={3} maxLength={100}/></label><label>Topic<input value={createTopic} onChange={event => setCreateTopic(event.target.value)} placeholder="Optional subject or unit" maxLength={100}/></label><label>Description<textarea value={createDescription} onChange={event => setCreateDescription(event.target.value)} placeholder="What will the class cover?" maxLength={500}/></label><div className="lhx-form-grid"><label>Start time<input type="datetime-local" value={createStart} onChange={event => setCreateStart(event.target.value)} required/></label><label>Duration<select value={createDuration} onChange={event => setCreateDuration(event.target.value)}><option value="30">30 minutes</option><option value="60">1 hour</option><option value="90">1.5 hours</option><option value="120">2 hours</option><option value="180">3 hours</option><option value="240">4 hours</option></select></label></div><div className="lhx-form-grid"><label>Maximum participants<select value={createCapacity} onChange={event => setCreateCapacity(event.target.value)}><option value="25">25</option><option value="50">50</option><option value="75">75</option><option value="100">100</option></select></label><label>Access<select value={visibility} onChange={event => setVisibility(event.target.value as "invite" | "public")}><option value="invite">Invitation only</option><option value="public">Public lecture</option></select></label></div><footer><button type="button" className="lhx-button lhx-button-secondary" onClick={() => setCreateOpen(false)}>Cancel</button><button type="submit" className="lhx-button lhx-button-primary" disabled={creating || !createTitle.trim()}>{creating ? "Creating…" : "Create lecture"}</button></footer></form></section></div>}

      {inviteOpen && <div className="lhx-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setInviteOpen(false); }}><section className="lhx-modal lhx-invite-modal" role="dialog" aria-modal="true" aria-labelledby="lhx-invite-title"><header><div><span className="lhx-eyebrow lhx-eyebrow-light">INVITATION</span><h2 id="lhx-invite-title">Invite your class</h2><p>{inviteTitle}</p></div><button type="button" aria-label="Close" onClick={() => setInviteOpen(false)}><Icon name="close"/></button></header><p className="lhx-invite-explainer">Share this secure link with the students who should attend.</p><div className="lhx-invite-copy"><input readOnly value={inviteLink}/><button type="button" className="lhx-button lhx-button-primary" onClick={() => void copyInvite()}><Icon name="copy"/> Copy</button></div><footer><button type="button" className="lhx-button lhx-button-secondary" onClick={() => setInviteOpen(false)}>Done</button></footer></section></div>}

      {playback && <div className="lhx-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setPlayback(null); }}><section className="lhx-playback-modal" role="dialog" aria-modal="true" aria-label="Lecture recording"><header><strong>{playback.title}</strong><button type="button" aria-label="Close recording" onClick={() => setPlayback(null)}><Icon name="close"/></button></header><video src={playback.url} controls playsInline autoPlay/></section></div>}
    </section>
  );
}
