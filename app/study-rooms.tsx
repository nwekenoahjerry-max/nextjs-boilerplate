"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { authoriseGoogleDrive, loadGoogleIdentityServices } from "../components/google-drive-auth";
import "./study-rooms.css";

type Room = {
  id: string;
  owner_id: string;
  title: string;
  description: string;
  room_type: string;
  visibility: string;
  status: "scheduled" | "live" | "ended" | "cancelled";
  starts_at: number;
  ends_at: number;
  timezone: string;
  max_participants: number;
  host_name: string;
  member_role: "host" | "participant";
  participant_count: number;
  recording_status?: string;
  recording_file_name?: string | null;
  recording_expires_at?: number | null;
  recording_url?: string | null;
  recording_drive_copy_status?: string | null;
  recording_drive_copy_url?: string | null;
};

type JoinSession = {
  authToken: string;
  meetingId: string;
  title: string;
  role: "host" | "cohost" | "participant";
  expiresAt: number;
};

type StudyRoomCohost = {
  user_id: string;
  full_name: string;
  is_cohost: boolean;
  joined_at: number | null;
};
type StudyRoomRecording = {
  status: string;
  fileName: string;
  watchUrl: string;
  downloadUrl: string;
  expiresAt: number | null;
  driveCopyStatus: string;
  driveCopyUrl: string;
  driveCopyError: string;
  error: string;
  completedAt: number | null;
};

type RealtimeKitStore = {
  get: (key: string) => { raised?: boolean; raisedOn?: number } | undefined;
  getAll: () => Record<string, { raised?: boolean; raisedOn?: number } | undefined>;
  set: (key: string, value: unknown, broadcast?: boolean, notify?: boolean) => void;
  subscribe: (key: string, callback: () => void) => void;
  unsubscribe: (key: string, callback: () => void) => void;
};
type RealtimeKitParticipant = { id: string; name?: string; userId?: string };
type RealtimeKitVideoBackgroundProcessor = {
  createStaticBackgroundVideoMiddleware: (imageUrl: string) => Promise<unknown>;
  createBackgroundBlurVideoMiddleware: (blurStrength?: number) => Promise<unknown>;
};
type RealtimeKitVideoBackgroundModule = {
  isSupported: () => boolean;
  init: (options: { meeting: RealtimeKitMeeting }) => Promise<RealtimeKitVideoBackgroundProcessor>;
};
type RealtimeKitMeeting = {
  join?: () => Promise<unknown>;
  leave?: () => Promise<unknown> | unknown;
  meta?: {
    socketState?: { state?: string } | string;
    socketConnectionState?: { state?: string } | string;
    on?: (event: "socketConnectionUpdate", handler: (payload: { state?: string }) => void) => void;
    off?: (event: "socketConnectionUpdate", handler: (payload: { state?: string }) => void) => void;
    removeListener?: (event: "socketConnectionUpdate", handler: (payload: { state?: string }) => void) => void;
  };
  self?: {
    id?: string;
    userId?: string;
    name?: string;
    roomJoined?: boolean;
    roomState?: string;
    permissions?: { canEditDisplayName?: boolean };
    setName?: (name: string) => Promise<unknown> | unknown;
    setVideoMiddlewareGlobalConfig?: (config: { disablePerFrameCanvasRendering?: boolean }) => Promise<unknown> | unknown;
    addVideoMiddleware?: (middleware: unknown) => Promise<unknown> | unknown;
    removeVideoMiddleware?: () => Promise<unknown> | unknown;
    addListener?: (event: "roomJoined" | "roomLeft", handler: (payload?: { state?: string }) => void) => void;
    removeListener?: (event: "roomJoined" | "roomLeft", handler: (payload?: { state?: string }) => void) => void;
    on?: (event: "roomJoined" | "roomLeft", handler: (payload?: { state?: string }) => void) => void;
    off?: (event: "roomJoined" | "roomLeft", handler: (payload?: { state?: string }) => void) => void;
  };
  stores?: {
    create?: (name: string) => Promise<unknown>;
    stores?: { get: (name: string) => RealtimeKitStore | undefined };
  };
  participants?: {
    joined?: { get: (id: string) => RealtimeKitParticipant | undefined };
    broadcastMessage?: (type: string, payload: unknown) => void;
    on?: (event: "broadcastedMessage", handler: (message: { type?: string; payload?: { emoji?: string; peerId?: string } }) => void) => void;
    off?: (event: "broadcastedMessage", handler: (message: { type?: string; payload?: { emoji?: string; peerId?: string } }) => void) => void;
  };
};
type RealtimeKitSDK = {
  init: (options: { authToken: string }) => Promise<RealtimeKitMeeting>;
};
declare global {
  interface Window {
    RealtimeKitClient?: RealtimeKitSDK;
  }
}

const typeLabels: Record<string, string> = {
  study_group: "Study group",
  lecture: "Lecture",
  journal_club: "Journal club",
  revision: "Revision session"
};

function localDateTimeInput(date: Date) {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function dateLabel(timestamp: number, timezone = "Africa/Lagos") {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short", day: "numeric", month: "short",
    hour: "2-digit", minute: "2-digit", timeZone: timezone
  }).format(new Date(timestamp * 1000));
}

function roomStatus(room: Room) {
  if (room.status === "live") return "Live now";
  if (room.status === "ended") return "Ended";
  if (room.status === "cancelled") return "Cancelled";
  return "Scheduled";
}

const REALTIMEKIT_WEB_VERSION = "2.1.0";

function fetchWithTimeout(url: string, options: RequestInit = {}, timeoutMs = 15_000): Promise<Response> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { ...options, signal: controller.signal })
    .catch(error => {
      if (controller.signal.aborted) {
        throw new Error("The request timed out after " + Math.round(timeoutMs / 1000) + " seconds. Check your connection and retry.");
      }
      throw error;
    })
    .finally(() => window.clearTimeout(timeout));
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timeout = window.setTimeout(() => reject(new Error(message)), timeoutMs);
    promise.then(value => {
      window.clearTimeout(timeout);
      resolve(value);
    }).catch(error => {
      window.clearTimeout(timeout);
      reject(error);
    });
  });
}

let realtimeKitLoadPromise: Promise<RealtimeKitSDK> | null = null;

function prepareRealtimeKitNetwork() {
  const origins = [
    "https://cdn.jsdelivr.net",
    "https://unpkg.com",
    "https://api.realtime.cloudflare.com",
    "https://rtk-assets.realtime.cloudflare.com",
    "https://r2.cloudflarestorage.com"
  ];
  origins.forEach(origin => {
    if (document.querySelector('link[rel="preconnect"][href="' + origin + '"]')) return;
    const link = document.createElement("link");
    link.rel = "preconnect";
    link.href = origin;
    link.crossOrigin = "anonymous";
    document.head.appendChild(link);
  });
}

function loadClassicScript(id: string, src: string, timeoutMs = 16_000): Promise<void> {
  return new Promise((resolve, reject) => {
    document.getElementById(id)?.remove();
    const script = document.createElement("script");
    script.id = id;
    script.src = src;
    script.async = true;
    script.crossOrigin = "anonymous";
    script.referrerPolicy = "strict-origin-when-cross-origin";
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      script.removeEventListener("load", onLoad);
      script.removeEventListener("error", onError);
      if (error) {
        script.remove();
        reject(error);
      } else {
        script.dataset.loaded = "1";
        resolve();
      }
    };
    const onLoad = () => finish();
    const onError = () => finish(new Error("RealtimeKit Core asset could not be downloaded."));
    const timeout = window.setTimeout(
      () => finish(new Error("RealtimeKit Core asset took too long to respond.")),
      timeoutMs
    );
    script.addEventListener("load", onLoad, { once: true });
    script.addEventListener("error", onError, { once: true });
    document.head.appendChild(script);
  });
}

function loadUiModule(url: string, timeoutMs = 28_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const id = "clerkme-realtimekit-ui-module-v" + REALTIMEKIT_WEB_VERSION;
    document.getElementById(id)?.remove();
    const script = document.createElement("script");
    script.id = id;
    script.type = "module";
    script.textContent = [
      'import { defineCustomElements } from ' + JSON.stringify(url) + ';',
      "defineCustomElements();"
    ].join("\n");
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      script.removeEventListener("load", onLoad);
      script.removeEventListener("error", onError);
      if (error) {
        script.remove();
        reject(error);
      } else {
        resolve();
      }
    };
    const onLoad = () => finish();
    const onError = () => finish(new Error("RealtimeKit UI module could not be loaded."));
    const timeout = window.setTimeout(
      () => finish(new Error("RealtimeKit UI module took too long to respond.")),
      timeoutMs
    );
    script.addEventListener("load", onLoad, { once: true });
    script.addEventListener("error", onError, { once: true });
    document.head.appendChild(script);
  });
}

async function loadRealtimeKitCore(): Promise<void> {
  if (window.RealtimeKitClient?.init) return;
  const id = "clerkme-realtimekit-core-v" + REALTIMEKIT_WEB_VERSION;
  const sources = [
    "https://cdn.jsdelivr.net/npm/@cloudflare/realtimekit@" + REALTIMEKIT_WEB_VERSION + "/dist/browser.js",
    "https://unpkg.com/@cloudflare/realtimekit@" + REALTIMEKIT_WEB_VERSION + "/dist/browser.js"
  ];
  let lastError: unknown;
  for (const source of sources) {
    try {
      await loadClassicScript(id, source);
      if (window.RealtimeKitClient?.init) return;
      throw new Error("RealtimeKit Core loaded without exposing its client API.");
    } catch (error) {
      lastError = error;
      document.getElementById(id)?.remove();
    }
  }
  throw lastError instanceof Error ? lastError : new Error("The classroom engine is temporarily unavailable.");
}

async function loadRealtimeKitComponents(): Promise<void> {
  const requiredComponents = [
    "rtk-ui-provider", "rtk-setup-screen", "rtk-waiting-screen", "rtk-ended-screen",
    "rtk-stage", "rtk-grid", "rtk-sidebar", "rtk-notifications",
    "rtk-participants-audio", "rtk-dialog-manager",
    "rtk-mic-toggle", "rtk-camera-toggle", "rtk-screen-share-toggle",
    "rtk-chat-toggle", "rtk-polls-toggle", "rtk-participants-toggle",
    "rtk-fullscreen-toggle", "rtk-settings-toggle",
    "rtk-pip-toggle", "rtk-recording-toggle", "rtk-mute-all-button", "rtk-leave-button"
  ];
  if (requiredComponents.every(tag => Boolean(customElements.get(tag)))) return;

  const sources = [
    "https://cdn.jsdelivr.net/npm/@cloudflare/realtimekit-ui@" + REALTIMEKIT_WEB_VERSION + "/loader/index.es2017.js",
    "https://unpkg.com/@cloudflare/realtimekit-ui@" + REALTIMEKIT_WEB_VERSION + "/loader/index.es2017.js"
  ];
  let lastError: unknown;
  for (const source of sources) {
    try {
      await loadUiModule(source);
      await Promise.all(requiredComponents.map(tag => withTimeout(
        customElements.whenDefined(tag),
        10_000,
        "RealtimeKit component " + tag + " did not register."
      )));
      if (requiredComponents.every(tag => Boolean(customElements.get(tag)))) return;
    } catch (error) {
      lastError = error;
      document.getElementById("clerkme-realtimekit-ui-module-v" + REALTIMEKIT_WEB_VERSION)?.remove();
    }
  }
  throw lastError instanceof Error ? lastError : new Error("RealtimeKit meeting components are temporarily unavailable.");
}

let realtimeKitVideoBackgroundModulePromise: Promise<RealtimeKitVideoBackgroundModule> | null = null;

function loadRealtimeKitVideoBackgroundModule(): Promise<RealtimeKitVideoBackgroundModule> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Video background effects are only available in a browser."));
  }
  if (realtimeKitVideoBackgroundModulePromise) return realtimeKitVideoBackgroundModulePromise;
  // Bundled as an application dependency: no inline module script, CSP exception,
  // or third-party CDN request is needed when the student selects an effect.
  realtimeKitVideoBackgroundModulePromise = import("@cloudflare/realtimekit-virtual-background")
    .then(module => (module.default || module) as RealtimeKitVideoBackgroundModule)
    .catch(error => {
      realtimeKitVideoBackgroundModulePromise = null;
      throw error instanceof Error
        ? error
        : new Error("The video background engine could not be loaded.");
    });
  return realtimeKitVideoBackgroundModulePromise;
}

export function loadRealtimeKit(): Promise<RealtimeKitSDK> {
  if (typeof window === "undefined") return Promise.reject(new Error("Meetings are only available in a browser."));
  if (
    window.RealtimeKitClient?.init
    && customElements.get("rtk-ui-provider")
    && customElements.get("rtk-chat-toggle")
  ) {
    return Promise.resolve(window.RealtimeKitClient);
  }
  if (realtimeKitLoadPromise) return realtimeKitLoadPromise;

  realtimeKitLoadPromise = (async () => {
    prepareRealtimeKitNetwork();
    await Promise.all([loadRealtimeKitCore(), loadRealtimeKitComponents()]);
    if (!window.RealtimeKitClient?.init || !customElements.get("rtk-meeting")) {
      throw new Error("RealtimeKit did not finish initialising.");
    }
    return window.RealtimeKitClient;
  })().catch(error => {
    realtimeKitLoadPromise = null;
    throw error;
  });

  return realtimeKitLoadPromise;
}

export default function StudyRooms({ userName, isActive = true, onReturnToWorkspace }: { userName: string; isActive?: boolean; onReturnToWorkspace?: () => void }) {
  const [rooms, setRooms] = useState<Room[]>([]);
  const [loading, setLoading] = useState(true);
  const [providerReady, setProviderReady] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [joiningRoomId, setJoiningRoomId] = useState("");
  const [endingRoomId, setEndingRoomId] = useState("");
  const [inviteRoomId, setInviteRoomId] = useState("");
  const [inviteDialogOpen, setInviteDialogOpen] = useState(false);
  const [inviteLink, setInviteLink] = useState("");
  const [inviteRoomTitle, setInviteRoomTitle] = useState("");
  const [inviteCopied, setInviteCopied] = useState(false);
  const [inviteCopyFallback, setInviteCopyFallback] = useState(false);
  const [checkingConnection, setCheckingConnection] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<{ ok: boolean; message: string; latencyMs?: number } | null>(null);
  const [driveConnected, setDriveConnected] = useState(false);
  const [driveEmail, setDriveEmail] = useState("");
  const [driveClientId, setDriveClientId] = useState("");
  const [driveAccountEmail, setDriveAccountEmail] = useState("");
  const [driveAuthReady, setDriveAuthReady] = useState(false);
  const [driveLoading, setDriveLoading] = useState(false);
  const [recordingBusy, setRecordingBusy] = useState(false);
  const [driveCopyBusyId, setDriveCopyBusyId] = useState("");
  const [roomRecording, setRoomRecording] = useState<StudyRoomRecording>({
    status: "not_recorded", fileName: "", watchUrl: "", downloadUrl: "", expiresAt: null,
    driveCopyStatus: "not_requested", driveCopyUrl: "", driveCopyError: "", error: "", completedAt: null
  });
  const [activeRoomId, setActiveRoomId] = useState("");
  const [joinSession, setJoinSession] = useState<JoinSession | null>(null);
  const [roomSearch, setRoomSearch] = useState("");
  const [roomStatusFilter, setRoomStatusFilter] = useState<"all" | "live" | "scheduled">("all");
  const [clockNow, setClockNow] = useState(() => Math.floor(Date.now() / 1000));
  const [meetingLoading, setMeetingLoading] = useState(false);
  const [meetingMinimized, setMeetingMinimized] = useState(false);
  const wasWorkspaceActiveRef = useRef(isActive);
  const [meetingRetry, setMeetingRetry] = useState(0);
  const [meetingConnectionState, setMeetingConnectionState] = useState<"loading" | "setup" | "joined" | "waiting" | "disconnected" | "ended" | "error">("loading");
  const [meetingStage, setMeetingStage] = useState("");
  const [meetingError, setMeetingError] = useState("");
  const [cohostPanelOpen, setCohostPanelOpen] = useState(false);
  const [cohostMembers, setCohostMembers] = useState<StudyRoomCohost[]>([]);
  const [loadingCohosts, setLoadingCohosts] = useState(false);
  const [cohostBusyUserId, setCohostBusyUserId] = useState("");
  const [cohostNotice, setCohostNotice] = useState("");
  const [createTitle, setCreateTitle] = useState("");
  const [createDescription, setCreateDescription] = useState("");
  const [createType, setCreateType] = useState("study_group");
  const [createStart, setCreateStart] = useState(() => localDateTimeInput(new Date(Date.now() + 5 * 60_000)));
  const [createDuration, setCreateDuration] = useState("60");
  const [createCapacity, setCreateCapacity] = useState("25");
  const meetingMountRef = useRef<HTMLDivElement>(null);
  const inviteInputRef = useRef<HTMLInputElement>(null);
  const meetingInstanceRef = useRef<RealtimeKitMeeting | null>(null);
  const meetingElementRef = useRef<HTMLElement | null>(null);

  // Keep the RealtimeKit provider mounted as the student navigates between
  // ClerkME workspaces. Leaving Study Rooms minimises the existing session;
  // returning to Study Rooms restores it without creating a new meeting.
  useEffect(() => {
    const wasActive = wasWorkspaceActiveRef.current;
    if (wasActive && !isActive && joinSession) {
      setMeetingMinimized(true);
    } else if (!wasActive && isActive && meetingMinimized) {
      setMeetingMinimized(false);
    }
    wasWorkspaceActiveRef.current = isActive;
  }, [isActive, joinSession, meetingMinimized]);

  const loadRooms = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetchWithTimeout("/api/study-rooms", {
        credentials: "same-origin", cache: "no-store",
        headers: { "Accept": "application/json" }
      }, 12_000);
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Your study rooms could not be loaded.");
      setRooms(Array.isArray(data.rooms) ? data.rooms as Room[] : []);
      setProviderReady(Boolean(data.providerReady));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Your study rooms could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadRooms(); }, [loadRooms]);

  // Refresh only the room/recording list silently while the workspace is visible.
  // This lets a recording appear as soon as the background Drive share completes,
  // without asking students to refresh the page or reconnect their Google account.
  const refreshRoomsSilently = useCallback(async () => {
    try {
      const response = await fetchWithTimeout("/api/study-rooms", {
        credentials: "same-origin", cache: "no-store",
        headers: { "Accept": "application/json" }
      }, 12_000);
      const data = await response.json().catch(() => ({}));
      if (response.ok && Array.isArray(data.rooms)) setRooms(data.rooms as Room[]);
    } catch {
      // Silent polling must never interrupt browsing or a live meeting.
    }
  }, []);

  useEffect(() => {
    if (!isActive || joinSession) return;
    void refreshRoomsSilently();
    const interval = window.setInterval(() => void refreshRoomsSilently(), 20_000);
    return () => window.clearInterval(interval);
  }, [isActive, joinSession, refreshRoomsSilently]);

  const refreshDriveStatus = useCallback(async () => {
    setDriveLoading(true);
    try {
      const response = await fetchWithTimeout("/api/google-drive/status", {
        credentials: "same-origin", cache: "no-store", headers: { "Accept": "application/json" }
      }, 12_000);
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Google Drive status could not be checked.");
      setDriveConnected(Boolean(data.connected));
      setDriveEmail(typeof data.email === "string" ? data.email : "");
      setDriveClientId(typeof data.clientId === "string" ? data.clientId : "");
      setDriveAccountEmail(typeof data.accountEmail === "string" ? data.accountEmail : "");
    } catch {
      setDriveConnected(false);
      setDriveEmail("");
      setDriveClientId("");
      setDriveAccountEmail("");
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

  const refreshStudyRoomRecording = useCallback(async (roomId: string) => {
    if (!roomId) return;
    try {
      const response = await fetchWithTimeout("/api/study-rooms/" + encodeURIComponent(roomId) + "/recording", {
        credentials: "same-origin", cache: "no-store", headers: { "Accept": "application/json" }
      }, 12_000);
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.recording) return;
      const recording = data.recording;
      setRoomRecording({
        status: typeof recording.status === "string" ? recording.status : "not_recorded",
        fileName: typeof recording.fileName === "string" ? recording.fileName : "",
        watchUrl: typeof recording.watchUrl === "string" ? recording.watchUrl : "",
        downloadUrl: typeof recording.downloadUrl === "string" ? recording.downloadUrl : "",
        expiresAt: typeof recording.expiresAt === "number" ? recording.expiresAt : null,
        driveCopyStatus: typeof recording.driveCopyStatus === "string" ? recording.driveCopyStatus : "not_requested",
        driveCopyUrl: typeof recording.driveCopyUrl === "string" ? recording.driveCopyUrl : "",
        driveCopyError: typeof recording.driveCopyError === "string" ? recording.driveCopyError : "",
        error: typeof recording.error === "string" ? recording.error : "",
        completedAt: typeof recording.completedAt === "number" ? recording.completedAt : null
      });
      if (/authorisation has expired or was revoked/i.test(String(recording.driveCopyError || ""))) {
        setDriveConnected(false);
      }
    } catch {
      // A short-lived status refresh failure must not interrupt the live room.
    }
  }, []);

  useEffect(() => {
    void refreshDriveStatus();
    const url = new URL(window.location.href);
    const driveResult = url.searchParams.get("drive");
    if (driveResult) {
      setNotice(
        driveResult === "connected" ? "Google Drive is connected. Study Room recordings will be saved to your Drive."
          : driveResult === "reauthorise" ? "Google did not grant ongoing recording permission. Please approve recording storage once more."
          : driveResult === "expired" ? "The Google Drive connection attempt expired. Please try again."
          : "Recording storage could not be enabled. Please try again."
      );
      url.searchParams.delete("drive");
      window.history.replaceState({}, "", url.pathname + url.search + url.hash);
      void refreshDriveStatus();
    }
  }, [refreshDriveStatus]);

  useEffect(() => {
    if (!activeRoomId) {
      setRoomRecording({ status: "not_recorded", fileName: "", watchUrl: "", downloadUrl: "", expiresAt: null, driveCopyStatus: "not_requested", driveCopyUrl: "", driveCopyError: "", error: "", completedAt: null });
      return;
    }
    let active = true;
    const refresh = () => { if (active) void refreshStudyRoomRecording(activeRoomId); };
    refresh();
    const interval = window.setInterval(refresh, 6000);
    return () => { active = false; window.clearInterval(interval); };
  }, [activeRoomId, refreshStudyRoomRecording]);

  useEffect(() => {
    const interval = window.setInterval(() => setClockNow(Math.floor(Date.now() / 1000)), 30_000);
    return () => window.clearInterval(interval);
  }, []);

  const checkConnection = async () => {
    if (checkingConnection) return;
    setCheckingConnection(true);
    setConnectionStatus(null);
    try {
      const response = await fetchWithTimeout("/api/study-rooms/health", {
        credentials: "same-origin", cache: "no-store",
        headers: { "Accept": "application/json" }
      }, 18_000);
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) {
        setConnectionStatus({
          ok: false,
          message: typeof data.error === "string" ? data.error : "RealtimeKit connection check failed."
        });
        return;
      }
      setConnectionStatus({
        ok: true,
        message: typeof data.message === "string" ? data.message : "RealtimeKit is reachable.",
        latencyMs: Number(data.latencyMs) || undefined
      });
    } catch (err) {
      setConnectionStatus({
        ok: false,
        message: err instanceof Error ? err.message : "The connection check could not be completed."
      });
    } finally {
      setCheckingConnection(false);
    }
  };

  // Verify RealtimeKit quietly in the background; users do not need a test button.
  useEffect(() => {
    if (!isActive) return;
    void checkConnection();
    const interval = window.setInterval(() => void checkConnection(), 60_000);
    return () => window.clearInterval(interval);
  }, [isActive]);

  const saveRoomRecordingToDrive = async (roomId: string) => {
    if (!roomId || driveCopyBusyId) return;
    setDriveCopyBusyId(roomId);
    try {
      // Open Google's permission popup immediately from the Save to Drive click.
      const driveAuthorisation = beginGoogleDriveAuthorisation();
      if (driveAuthorisation) {
        const connected = await driveAuthorisation;
        setDriveConnected(true);
        setDriveEmail(connected.email);
      }
      const response = await fetchWithTimeout("/api/study-rooms/" + encodeURIComponent(roomId) + "/recording", {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({ action: "save-to-drive" })
      }, 20_000);
      const data = await response.json().catch(() => ({}));
      if (data.code === "DRIVE_NOT_CONNECTED") {
        throw new Error("Google Drive is not connected yet. Approve the Google Drive popup and retry.");
      }
      if (!response.ok) throw new Error(data.error || "The recording could not be copied to Google Drive.");
      setRooms(current => current.map(room => room.id === roomId ? {
        ...room,
        recording_drive_copy_status: data.status || "queued",
        recording_drive_copy_url: data.driveCopyUrl || room.recording_drive_copy_url || null
      } : room));
      if (roomId === activeRoomId) await refreshStudyRoomRecording(roomId);
      setNotice(data.status === "completed" ? "A permanent copy is already available in your Google Drive." : "Your Drive copy has been queued. It will appear here when the transfer finishes.");
    } catch (error) {
      setMeetingError(error instanceof Error ? error.message : "The recording could not be copied to Google Drive.");
    } finally {
      setDriveCopyBusyId("");
    }
  };

  const setStudyRoomRecording = async (action: "start" | "stop") => {
    if (!activeRoomId || joinSession?.role !== "host" || recordingBusy) return;
    if (action === "start" && !window.confirm(
      "Start recording this Study Room? Please confirm that everyone has been informed and has had the opportunity to object. ClerkMe will keep the recording in temporary private storage for seven days. The host and students who joined can watch or download it, and anyone can optionally save a permanent copy to their own Google Drive."
    )) return;
    setRecordingBusy(true);
    setMeetingError("");
    try {
      const response = await fetchWithTimeout("/api/study-rooms/" + encodeURIComponent(activeRoomId) + "/recording", {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({ action })
      }, 20_000);
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "The Study Room recording action could not be completed.");
      await refreshStudyRoomRecording(activeRoomId);
      setNotice(action === "start"
        ? "Study Room recording has started. Participants can see that recording is active."
        : "Recording stopped. ClerkMe is saving it to private temporary storage. It will be available to joined students for seven days.");
    } catch (error) {
      setMeetingError(error instanceof Error ? error.message : "The Study Room recording action could not be completed.");
    } finally {
      setRecordingBusy(false);
    }
  };

  const joinRoom = useCallback(async (roomId: string, inviteToken = "") => {
    if (joiningRoomId) return;
    setJoiningRoomId(roomId);
    setError("");
    setMeetingError("");
    setNotice("");
    try {
      const response = await fetchWithTimeout("/api/study-rooms/" + encodeURIComponent(roomId) + "/join", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify(inviteToken ? { inviteToken } : {})
      }, 20_000);
      const data = await response.json().catch(() => ({}));
      if (!response.ok || typeof data.authToken !== "string") throw new Error(data.error || "ClerkME could not prepare your meeting access.");
      setActiveRoomId(roomId);
      setMeetingMinimized(false);
      setJoinSession({
        authToken: data.authToken,
        meetingId: data.meetingId,
        title: data.title || "ClerkME Study Room",
        role: data.role === "host" ? "host" : data.role === "cohost" ? "cohost" : "participant",
        expiresAt: Number(data.expiresAt) || Date.now() + 60 * 60_000
      });
      setMeetingLoading(true);
      void loadRooms();
    } catch (err) {
      setError(err instanceof Error ? err.message : "ClerkME could not join this room.");
    } finally {
      setJoiningRoomId("");
    }
  }, [joiningRoomId, loadRooms]);

  useEffect(() => {
    const url = new URL(window.location.href);
    const roomId = url.searchParams.get("room");
    const inviteToken = url.searchParams.get("invite") || "";
    if (roomId) {
      void joinRoom(roomId, inviteToken);
      url.searchParams.delete("room");
      url.searchParams.delete("invite");
      url.searchParams.delete("open");
      window.history.replaceState({}, "", url.pathname + url.search + url.hash);
    }
  // The invitation is processed once on mount; joinRoom is stable for the loaded workspace.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!joinSession || !meetingMountRef.current) return;
    let cancelled = false;
    let handledExit = false;
    let meeting: RealtimeKitMeeting | null = null;
    let provider: HTMLElement | null = null;
    let meetingContent: HTMLDivElement | null = null;
    let roomJoinedHandler: ((payload?: { state?: string }) => void) | null = null;
    let roomLeftHandler: ((payload?: { state?: string }) => void) | null = null;
    let uiStateHandler: ((event: Event) => void) | null = null;
    let socketConnectionHandler: ((payload: { state?: string }) => void) | null = null;
    let setupStatusElement: HTMLDivElement | null = null;
    let setupJoinButton: HTMLButtonElement | null = null;
    let setupJoinFeedbackElement: HTMLDivElement | null = null;
    let setupJoinBusy = false;
    let nativeJoinHideTimer = 0;
    let nativeJoinHideAttempts = 0;
    let gridResizeObserver: ResizeObserver | null = null;
    let participantGridElement: (HTMLElement & {
      aspectRatio?: string;
      gridSize?: { spotlight?: "sm" | "md" | "lg"; mixed?: "sm" | "md" | "lg" };
      size?: "sm" | "md" | "lg" | "xl";
      gap?: number;
    }) | null = null;
    let participantStageWrap: HTMLElement | null = null;
    let videoLayoutMode: "auto" | "portrait" | "widescreen" = "auto";
    const updateParticipantGridLayout = () => {
      if (!participantGridElement || !participantStageWrap) return;
      const bounds = participantStageWrap.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      const autoPortrait = bounds.height > bounds.width * 1.08 && bounds.width <= 900;
      const portrait = videoLayoutMode === "portrait" || (videoLayoutMode === "auto" && autoPortrait);
      // Portrait phones need a portrait tile to use the full height of the stage.
      // 4:3 leaves unused space on tall screens; 9:16 matches the available stage.
      participantGridElement.aspectRatio = portrait ? "9:16" : "16:9";
      participantGridElement.gridSize = { spotlight: "lg", mixed: "lg" };
      participantGridElement.size = "lg";
      participantGridElement.gap = portrait ? 6 : 10;
    };
    let videoBackgroundTransformer: RealtimeKitVideoBackgroundProcessor | null = null;
    let videoBackgroundTransformerPromise: Promise<RealtimeKitVideoBackgroundProcessor> | null = null;
    let uploadedBackgroundObjectUrl: string | null = null;
    let pendingClientError = "";
    let clientErrorHandler: ((event: Event) => void) | null = null;
    let extrasCleanup: (() => void) | null = null;
    let moreMenuCleanup: (() => void) | null = null;
    let renderedState = "";

    const leaveToWorkspace = () => {
      if (handledExit || cancelled) return;
      handledExit = true;
      setCohostPanelOpen(false);
      setCohostMembers([]);
      setCohostNotice("");
      setMeetingError("");
      setMeetingLoading(false);
      setMeetingMinimized(false);
      setJoinSession(null);
      setActiveRoomId("");
      void loadRooms();
    };

    const getSocketConnectionState = () => {
      const meta = meeting?.meta;
      const socketState = meta?.socketState;
      const currentState = typeof socketState === "string"
        ? socketState
        : socketState?.state;
      const alternateState = meta?.socketConnectionState;
      return String(
        currentState
        || (typeof alternateState === "string" ? alternateState : alternateState?.state)
        || "connecting"
      ).toLowerCase();
    };

    const updateSetupStatus = () => {
      if (!setupStatusElement) return;
      const state = getSocketConnectionState();
      setupStatusElement.dataset.state = state;
      if (state === "connected") {
        setupStatusElement.textContent = "Connected to the meeting service — ready to join";
      } else if (state === "failed") {
        setupStatusElement.textContent = "The meeting connection failed. You can retry Join to receive the exact error.";
      } else if (state === "reconnecting" || state === "disconnected") {
        setupStatusElement.textContent = "Reconnecting to the meeting service…";
      } else {
        setupStatusElement.textContent = "Establishing the meeting connection… You can still try joining below.";
      }
    };

    const showSetupJoinFeedback = (message: string) => {
      if (!setupJoinFeedbackElement) {
        pendingClientError = message;
        return;
      }
      setupJoinFeedbackElement.textContent = message;
      setupJoinFeedbackElement.hidden = !message;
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

    const renderSetupScreen = () => {
      // Do not mark the setup screen as rendered until the meeting exists.
      // Previously this ran during DOM construction while the meeting was null.
      // That left an unbound setup component and later state updates skipped
      // the code that should have supplied the real meeting instance.
      if (!meetingContent || !meeting) return;

      let setupScreen = meetingContent.querySelector("rtk-setup-screen") as
        (HTMLElement & { meeting?: RealtimeKitMeeting }) | null;
      if (!setupStatusElement || setupStatusElement.parentElement !== meetingContent) {
        setupStatusElement = document.createElement("div");
        setupStatusElement.className = "study-rooms-setup-status";
        setupStatusElement.setAttribute("role", "status");
        setupStatusElement.setAttribute("aria-live", "polite");
        meetingContent.prepend(setupStatusElement);
      }

      if (!setupScreen) {
        setupScreen = document.createElement("rtk-setup-screen") as HTMLElement & {
          meeting?: RealtimeKitMeeting;
        };
        setupScreen.meeting = meeting;
        setupScreen.classList.add("study-rooms-setup-screen");
        meetingContent.append(setupScreen);
      } else if (setupScreen.meeting !== meeting) {
        setupScreen.meeting = meeting;
      }

      // The built-in RealtimeKit Join control silently disables itself until
      // socketState is exactly "connected". On some browser/network starts that
      // state remains unset, so the blue control looks tappable but does nothing.
      // Replace it with a ClerkME control that calls meeting.join() directly and
      // always reports the SDK's real response or error.
      hideNativeSetupJoinButton(setupScreen);

      if (!setupJoinButton || setupJoinButton.parentElement !== meetingContent) {
        setupJoinButton = document.createElement("button");
        setupJoinButton.type = "button";
        setupJoinButton.className = "study-rooms-setup-join-button";
        setupJoinButton.textContent = "Join meeting";
        setupJoinButton.addEventListener("click", async () => {
          if (!meeting || setupJoinBusy || renderedState !== "setup") return;
          setupJoinBusy = true;
          setupJoinButton!.disabled = true;
          setupJoinButton!.textContent = "Joining…";
          showSetupJoinFeedback("");
          const requestedName = setupScreen?.shadowRoot?.querySelector<HTMLInputElement>("input")?.value?.trim();
          const displayName = requestedName || meeting.self?.name?.trim() || userName.trim() || "ClerkME student";

          try {
            try {
              const nameUpdate = meeting.self?.setName?.(displayName);
              if (nameUpdate && typeof (nameUpdate as Promise<unknown>).then === "function") {
                void Promise.resolve(nameUpdate).catch(nameError => {
                  console.warn("[ClerkME Study Rooms] Display name could not be updated before joining.", nameError);
                });
              }
            } catch (nameError) {
              console.warn("[ClerkME Study Rooms] Display name could not be updated before joining.", nameError);
            }

            if (typeof meeting.join !== "function") {
              throw new Error("The meeting SDK did not provide a join method.");
            }

            const joinPromise = Promise.resolve(meeting.join());
            await withTimeout(
              joinPromise,
              30_000,
              "RealtimeKit did not confirm the join request within 30 seconds. Connection state: " + getSocketConnectionState() + "."
            );

            const roomState = String(meeting.self?.roomState || "").toLowerCase();
            if (meeting.self?.roomJoined || roomState === "joined") {
              renderJoinedScreen();
              setMeetingConnectionState("joined");
              setMeetingError("");
              setMeetingLoading(false);
              setMeetingStage("");
            } else if (roomState === "waitlisted" || roomState === "waiting") {
              renderWaitingScreen();
              setMeetingConnectionState("waiting");
              setMeetingLoading(false);
              setMeetingStage("");
            } else {
              throw new Error(
                "The join request returned, but RealtimeKit has not confirmed entry. Current room state: "
                + (roomState || "not reported")
                + "; connection state: " + getSocketConnectionState() + "."
              );
            }
          } catch (joinError) {
            const errorInfo = joinError && typeof joinError === "object" ? joinError as Record<string, unknown> : {};
            const code = String(errorInfo.code || errorInfo.errorCode || "");
            const raw = joinError instanceof Error
              ? joinError.message
              : String(errorInfo.message || errorInfo.reason || joinError || "Unknown join error.");
            const safeMessage = (raw + (code ? " (code " + code + ")" : ""))
              .replace(/eyJ[a-zA-Z0-9._-]{20,}/g, "[redacted access token]")
              .slice(0, 220);
            console.error("[ClerkME Study Rooms] Explicit join request failed.", {
              roomState: meeting?.self?.roomState || "unknown",
              socketState: getSocketConnectionState(),
              detail: safeMessage
            });
            showSetupJoinFeedback("Could not join the room: " + safeMessage);
          } finally {
            setupJoinBusy = false;
            if (renderedState === "setup" && setupJoinButton) {
              setupJoinButton.disabled = false;
              setupJoinButton.textContent = "Try joining again";
            }
          }
        });
        meetingContent.append(setupJoinButton);
      }

      if (!setupJoinFeedbackElement || setupJoinFeedbackElement.parentElement !== meetingContent) {
        setupJoinFeedbackElement = document.createElement("div");
        setupJoinFeedbackElement.className = "study-rooms-setup-join-feedback";
        setupJoinFeedbackElement.setAttribute("role", "alert");
        setupJoinFeedbackElement.hidden = true;
        meetingContent.append(setupJoinFeedbackElement);
      }
      if (pendingClientError) {
        showSetupJoinFeedback(pendingClientError);
        pendingClientError = "";
      }

      renderedState = "setup";
      updateSetupStatus();
    };

    const renderWaitingScreen = () => {
      if (!meetingContent || renderedState === "waiting") return;
      renderedState = "waiting";
      meetingContent.replaceChildren(document.createElement("rtk-waiting-screen"));
    };

    const renderEndedScreen = () => {
      if (!meetingContent || renderedState === "ended") return;
      renderedState = "ended";
      meetingContent.replaceChildren(document.createElement("rtk-ended-screen"));
    };

    const mountStudyRoomExtras = (content: HTMLElement, moreMenu: HTMLElement) => {
      const stageWrap = content.querySelector(".study-rooms-rtk-stage-wrap") as HTMLElement | null;
      const controlRight = content.querySelector(".study-rooms-rtk-control-right") as HTMLElement | null;
      if (!stageWrap || !controlRight || !meeting?.self?.id) return;

      const reactionOverlay = document.createElement("div");
      reactionOverlay.className = "study-rooms-reaction-overlay";
      reactionOverlay.setAttribute("aria-live", "polite");
      reactionOverlay.setAttribute("aria-label", "Live reactions");
      stageWrap.append(reactionOverlay);

      const reactionControl = document.createElement("div");
      reactionControl.className = "study-rooms-extra-control study-rooms-reaction-control";
      const reactionButton = document.createElement("button");
      reactionButton.type = "button";
      reactionButton.className = "study-rooms-extra-button";
      reactionButton.textContent = "☺ React";
      reactionButton.setAttribute("aria-label", "Send a reaction");
      reactionButton.setAttribute("aria-expanded", "false");
      reactionButton.title = "Send a reaction";

      const reactionPicker = document.createElement("div");
      reactionPicker.className = "study-rooms-reaction-picker";
      reactionPicker.hidden = true;
      reactionPicker.setAttribute("role", "menu");
      reactionPicker.setAttribute("aria-label", "Choose a reaction");
      const reactionOptions = [
        { emoji: "👍", label: "Like" },
        { emoji: "❤️", label: "Love" },
        { emoji: "😂", label: "Laugh" },
        { emoji: "😮", label: "Surprised" },
        { emoji: "👏", label: "Applause" },
        { emoji: "🎉", label: "Celebrate" }
      ];
      const closeReactionPicker = () => {
        reactionPicker.hidden = true;
        reactionButton.setAttribute("aria-expanded", "false");
      };
      reactionButton.addEventListener("click", event => {
        event.stopPropagation();
        reactionPicker.hidden = !reactionPicker.hidden;
        reactionButton.setAttribute("aria-expanded", String(!reactionPicker.hidden));
      });
      reactionOptions.forEach(option => {
        const optionButton = document.createElement("button");
        optionButton.type = "button";
        optionButton.className = "study-rooms-reaction-option";
        optionButton.textContent = option.emoji;
        optionButton.title = option.label;
        optionButton.setAttribute("aria-label", option.label);
        optionButton.setAttribute("role", "menuitem");
        optionButton.addEventListener("click", () => {
          meeting?.participants?.broadcastMessage?.("reaction", {
            emoji: option.emoji,
            peerId: meeting?.self?.id
          });
          closeReactionPicker();
        });
        reactionPicker.append(optionButton);
      });
      reactionControl.append(reactionButton, reactionPicker);
      moreMenu.append(reactionControl);

      const makeMenuButton = (label: string, className = "study-rooms-extra-button") => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = className;
        button.textContent = label;
        return button;
      };

      // A Zoom-style view selector. Auto uses portrait speaker tiles on phones
      // and widescreen tiles when the meeting stage is landscape.
      const layoutControl = document.createElement("div");
      layoutControl.className = "study-rooms-menu-panel";
      const layoutHeading = document.createElement("strong");
      layoutHeading.className = "study-rooms-menu-panel-title";
      layoutHeading.textContent = "Video layout";
      const layoutChoices = document.createElement("div");
      layoutChoices.className = "study-rooms-layout-choices";
      const layoutButtons: HTMLButtonElement[] = [];
      [
        { value: "auto" as const, label: "Auto" },
        { value: "portrait" as const, label: "Portrait" },
        { value: "widescreen" as const, label: "Widescreen" }
      ].forEach(option => {
        const button = makeMenuButton(option.label, "study-rooms-layout-choice");
        button.setAttribute("aria-pressed", String(videoLayoutMode === option.value));
        button.addEventListener("click", () => {
          videoLayoutMode = option.value;
          layoutButtons.forEach(item => item.setAttribute("aria-pressed", String(item === button)));
          updateParticipantGridLayout();
        });
        layoutButtons.push(button);
      });
      layoutChoices.append(...layoutButtons);
      layoutControl.append(layoutHeading, layoutChoices);
      moreMenu.append(layoutControl);

      // Backgrounds are processed by Cloudflare's official RealtimeKit video
      // middleware. The support check is per browser/device; failures never
      // affect the meeting's camera, microphone, or connection.
      const backgroundControl = document.createElement("div");
      backgroundControl.className = "study-rooms-menu-panel";
      const backgroundHeading = document.createElement("strong");
      backgroundHeading.className = "study-rooms-menu-panel-title";
      backgroundHeading.textContent = "Background & effects";
      const backgroundToggle = makeMenuButton("▧ Background & effects");
      backgroundToggle.setAttribute("aria-expanded", "false");
      const backgroundPanel = document.createElement("div");
      backgroundPanel.className = "study-rooms-background-panel";
      backgroundPanel.hidden = true;
      const backgroundStatus = document.createElement("p");
      backgroundStatus.className = "study-rooms-background-status";
      backgroundStatus.setAttribute("role", "status");
      backgroundStatus.textContent = "Choose a background for your camera.";
      const backgroundOptions = document.createElement("div");
      backgroundOptions.className = "study-rooms-background-options";
      const backgroundBusyNotice = (message: string) => {
        backgroundStatus.textContent = message;
      };
      let backgroundBusy = false;
      const getVideoBackgroundTransformer = async () => {
        if (videoBackgroundTransformer) return videoBackgroundTransformer;
        if (!meeting?.self) throw new Error("Your camera session is not ready yet.");
        if (!videoBackgroundTransformerPromise) {
          videoBackgroundTransformerPromise = (async () => {
            const module = await loadRealtimeKitVideoBackgroundModule();
            if (!module.isSupported()) {
              throw new Error("This browser or device does not support virtual backgrounds. Your meeting will continue normally.");
            }
            await meeting.self?.setVideoMiddlewareGlobalConfig?.({
              disablePerFrameCanvasRendering: true
            });
            return module.init({ meeting });
          })().catch(error => {
            videoBackgroundTransformerPromise = null;
            throw error;
          });
        }
        videoBackgroundTransformer = await videoBackgroundTransformerPromise;
        return videoBackgroundTransformer;
      };
      const applyBackgroundEffect = async (mode: "none" | "blur" | "image", imageUrl?: string): Promise<boolean> => {
        if (backgroundBusy) return false;
        if (!meeting?.self?.addVideoMiddleware || !meeting.self.removeVideoMiddleware) {
          backgroundBusyNotice("Background effects are unavailable in this meeting session.");
          return false;
        }
        backgroundBusy = true;
        backgroundButtons.forEach(button => { button.disabled = true; });
        try {
          if (mode === "none") {
            await meeting.self.removeVideoMiddleware();
            if (uploadedBackgroundObjectUrl) {
              URL.revokeObjectURL(uploadedBackgroundObjectUrl);
              uploadedBackgroundObjectUrl = null;
            }
            backgroundBusyNotice("Original camera background restored.");
            return true;
          }
          if (mode === "image" && !imageUrl) throw new Error("Choose an image file first.");
          backgroundBusyNotice(mode === "blur" ? "Preparing background blur…" : "Loading background image…");
          const transformer = await getVideoBackgroundTransformer();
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
          // Build the replacement first, then replace the previous camera effect.
          // RealtimeKit's removeVideoMiddleware clears the active middleware chain.
          await meeting.self.removeVideoMiddleware();
          await meeting.self.addVideoMiddleware(middleware);
          if (uploadedBackgroundObjectUrl && uploadedBackgroundObjectUrl !== imageUrl) {
            URL.revokeObjectURL(uploadedBackgroundObjectUrl);
          }
          uploadedBackgroundObjectUrl = imageUrl?.startsWith("blob:") ? imageUrl : null;
          backgroundBusyNotice(mode === "blur" ? "Background blur is on." : "Virtual background applied.");
          return true;
        } catch (error) {
          const message = error instanceof Error ? error.message : "The camera effect could not be applied.";
          backgroundBusyNotice(message);
          return false;
        } finally {
          backgroundBusy = false;
          backgroundButtons.forEach(button => { button.disabled = false; });
        }
      };
      const backgroundButtons: HTMLButtonElement[] = [];
      const addBackgroundChoice = (label: string, tone: string, mode: "none" | "blur" | "image", imageUrl?: string) => {
        const button = makeMenuButton(label, "study-rooms-background-choice");
        button.dataset.tone = tone;
        button.addEventListener("click", () => void applyBackgroundEffect(mode, imageUrl));
        backgroundButtons.push(button);
        backgroundOptions.append(button);
      };
      addBackgroundChoice("None", "none", "none");
      addBackgroundChoice("Blur", "blur", "blur");
      addBackgroundChoice("Office", "office", "image", "/study-room-backgrounds/office.svg");
      addBackgroundChoice("Library", "library", "image", "/study-room-backgrounds/library.svg");
      addBackgroundChoice("Study lounge", "lounge", "image", "/study-room-backgrounds/study-lounge.svg");

      const uploadBackgroundInput = document.createElement("input");
      uploadBackgroundInput.type = "file";
      uploadBackgroundInput.accept = "image/png,image/jpeg,image/webp";
      uploadBackgroundInput.hidden = true;
      const uploadBackgroundButton = makeMenuButton("＋ Upload your background");
      uploadBackgroundButton.addEventListener("click", () => uploadBackgroundInput.click());
      backgroundButtons.push(uploadBackgroundButton);
      uploadBackgroundInput.addEventListener("change", () => {
        const file = uploadBackgroundInput.files?.[0];
        uploadBackgroundInput.value = "";
        if (!file) return;
        if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
          backgroundBusyNotice("Use a PNG, JPEG or WebP image.");
          return;
        }
        if (file.size > 5 * 1024 * 1024) {
          backgroundBusyNotice("Choose an image smaller than 5 MB.");
          return;
        }
        const objectUrl = URL.createObjectURL(file);
        void applyBackgroundEffect("image", objectUrl).then(applied => {
          if (!applied && uploadedBackgroundObjectUrl !== objectUrl) URL.revokeObjectURL(objectUrl);
        });
      });
      backgroundPanel.append(backgroundStatus, backgroundOptions, uploadBackgroundButton, uploadBackgroundInput);
      backgroundToggle.addEventListener("click", () => {
        backgroundPanel.hidden = !backgroundPanel.hidden;
        backgroundToggle.setAttribute("aria-expanded", String(!backgroundPanel.hidden));
      });
      backgroundControl.append(backgroundHeading, backgroundToggle, backgroundPanel);
      moreMenu.append(backgroundControl);

      // Keep meeting details available from More, including a one-tap meeting ID copy.
      const meetingInfoControl = document.createElement("div");
      meetingInfoControl.className = "study-rooms-menu-panel";
      const meetingInfoToggle = makeMenuButton("ⓘ Meeting information");
      meetingInfoToggle.setAttribute("aria-expanded", "false");
      const meetingInfoPanel = document.createElement("div");
      meetingInfoPanel.className = "study-rooms-meeting-info-panel";
      meetingInfoPanel.hidden = true;
      const meetingInfoTitle = document.createElement("strong");
      meetingInfoTitle.textContent = joinSession.title;
      const meetingInfoId = document.createElement("code");
      meetingInfoId.textContent = joinSession.meetingId;
      const copyMeetingId = makeMenuButton("Copy meeting ID");
      copyMeetingId.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(joinSession.meetingId);
          copyMeetingId.textContent = "Copied";
        } catch {
          window.prompt("Copy this meeting ID:", joinSession.meetingId);
        }
      });
      meetingInfoPanel.append(meetingInfoTitle, meetingInfoId, copyMeetingId);
      meetingInfoToggle.addEventListener("click", () => {
        meetingInfoPanel.hidden = !meetingInfoPanel.hidden;
        meetingInfoToggle.setAttribute("aria-expanded", String(!meetingInfoPanel.hidden));
      });
      meetingInfoControl.append(meetingInfoToggle, meetingInfoPanel);
      moreMenu.append(meetingInfoControl);

      const reactionTimers: number[] = [];
      const reactionMessageHandler = (message: { type?: string; payload?: { emoji?: string; peerId?: string } }) => {
        if (message?.type !== "reaction" || !message.payload?.emoji) return;
        const peerId = message.payload.peerId || "";
        const participant = peerId === meeting?.self?.id
          ? meeting?.self
          : meeting?.participants?.joined?.get(peerId);
        const bubble = document.createElement("div");
        bubble.className = "study-rooms-reaction-bubble";
        const emoji = document.createElement("span");
        emoji.textContent = message.payload.emoji;
        bubble.append(emoji);
        const firstName = participant?.name?.trim().split(/\s+/)[0];
        if (firstName) {
          const name = document.createElement("span");
          name.className = "study-rooms-reaction-name";
          name.textContent = firstName;
          bubble.append(name);
        }
        reactionOverlay.append(bubble);
        reactionTimers.push(window.setTimeout(() => bubble.remove(), 3_200));
      };
      meeting.participants?.on?.("broadcastedMessage", reactionMessageHandler);

      const removeOutsideListener = (event: Event) => {
        if (!reactionControl.contains(event.target as Node)) closeReactionPicker();
      };
      document.addEventListener("pointerdown", removeOutsideListener);

      let handStore: RealtimeKitStore | undefined;
      let handButton: HTMLButtonElement | null = null;
      let raisedHandsButton: HTMLButtonElement | null = null;
      let raisedHandsPanel: HTMLDivElement | null = null;
      let handStoreUpdate: (() => void) | null = null;
      let cancelledExtras = false;

      const mountHandRaise = async () => {
        try {
          await meeting?.stores?.create?.("handRaise");
          if (cancelledExtras || !meeting?.stores?.stores) return;
          handStore = meeting.stores.stores.get("handRaise");
          if (!handStore) return;

          handButton = document.createElement("button");
          handButton.type = "button";
          handButton.className = "study-rooms-extra-button";
          handButton.setAttribute("aria-label", "Raise your hand");
          handButton.title = "Raise your hand";
          const updateHandButton = () => {
            const raised = Boolean(handStore?.get(meeting?.self?.id || "")?.raised);
            if (!handButton) return;
            handButton.textContent = raised ? "✋ Lower hand" : "✋ Raise hand";
            handButton.classList.toggle("is-active", raised);
            handButton.setAttribute("aria-pressed", String(raised));
            handButton.setAttribute("aria-label", raised ? "Lower your hand" : "Raise your hand");
            handButton.title = raised ? "Lower your hand" : "Raise your hand";
          };
          handButton.addEventListener("click", () => {
            const selfId = meeting?.self?.id || "";
            const raised = Boolean(handStore?.get(selfId)?.raised);
            handStore?.set(selfId, raised ? null : { raised: true, raisedOn: Date.now() }, true, true);
            updateHandButton();
          });
          moreMenu.append(handButton);

          if (joinSession.role === "host" || joinSession.role === "cohost") {
            raisedHandsButton = document.createElement("button");
            raisedHandsButton.type = "button";
            raisedHandsButton.className = "study-rooms-extra-button";
            raisedHandsButton.textContent = "Hands";
            raisedHandsButton.setAttribute("aria-expanded", "false");
            raisedHandsButton.setAttribute("aria-label", "View raised hands");
            raisedHandsPanel = document.createElement("div");
            raisedHandsPanel.className = "study-rooms-raised-hands-panel";
            raisedHandsPanel.hidden = true;
            raisedHandsPanel.setAttribute("aria-label", "Students with raised hands");
            raisedHandsButton.addEventListener("click", () => {
              if (!raisedHandsPanel || !raisedHandsButton) return;
              raisedHandsPanel.hidden = !raisedHandsPanel.hidden;
              raisedHandsButton.setAttribute("aria-expanded", String(!raisedHandsPanel.hidden));
            });
            moreMenu.append(raisedHandsPanel);
            moreMenu.append(raisedHandsButton);
          }

          const updateHands = () => {
            const all = handStore?.getAll?.() || {};
            const raised = Object.entries(all)
              .filter(([, value]) => Boolean(value?.raised))
              .sort((a, b) => Number(a[1]?.raisedOn || 0) - Number(b[1]?.raisedOn || 0));
            updateHandButton();
            if (raisedHandsButton) {
              raisedHandsButton.textContent = raised.length ? "Hands " + raised.length : "Hands";
              raisedHandsButton.classList.toggle("is-active", raised.length > 0);
            }
            if (!raisedHandsPanel || raisedHandsPanel.hidden) return;
            raisedHandsPanel.replaceChildren();
            const heading = document.createElement("strong");
            heading.textContent = raised.length ? "Raised hands (" + raised.length + ")" : "No raised hands";
            raisedHandsPanel.append(heading);
            raised.forEach(([participantId]) => {
              const participant = participantId === meeting?.self?.id
                ? meeting?.self
                : meeting?.participants?.joined?.get(participantId);
              const row = document.createElement("div");
              row.className = "study-rooms-raised-hand-row";
              const name = document.createElement("span");
              name.textContent = participant?.name || "ClerkME student";
              const lowerButton = document.createElement("button");
              lowerButton.type = "button";
              lowerButton.textContent = "Lower";
              lowerButton.setAttribute("aria-label", "Lower hand for " + name.textContent);
              lowerButton.addEventListener("click", () => {
                handStore?.set(participantId, null, true, true);
              });
              row.append(name, lowerButton);
              raisedHandsPanel?.append(row);
            });
          };
          handStoreUpdate = updateHands;
          handStore.subscribe("*", updateHands);
          updateHands();
        } catch (error) {
          // Hand raising is an enhancement. It must never block the call.
          console.warn("[ClerkME Study Rooms] Hand-raise feature could not initialise.", error);
        }
      };
      void mountHandRaise();

      extrasCleanup = () => {
        cancelledExtras = true;
        gridResizeObserver?.disconnect();
        backgroundButtons.forEach(button => { button.disabled = true; });
        if (uploadedBackgroundObjectUrl) {
          URL.revokeObjectURL(uploadedBackgroundObjectUrl);
          uploadedBackgroundObjectUrl = null;
        }
        try { void meeting?.self?.removeVideoMiddleware?.(); } catch {}
        backgroundControl.remove();
        layoutControl.remove();
        meetingInfoControl.remove();
        document.removeEventListener("pointerdown", removeOutsideListener);
        meeting?.participants?.off?.("broadcastedMessage", reactionMessageHandler);
        reactionTimers.forEach(timer => window.clearTimeout(timer));
        if (handStore && handStoreUpdate) handStore.unsubscribe("*", handStoreUpdate);
        reactionControl.remove();
        reactionOverlay.remove();
        raisedHandsPanel?.remove();
      };
    };

    const renderJoinedScreen = () => {
      if (!meetingContent || renderedState === "joined") return;
      renderedState = "joined";
      const content = document.createElement("div");
      content.className = "study-rooms-rtk-content";
      content.innerHTML = [
        '<div class="study-rooms-rtk-room-heading">',
          '<div class="study-rooms-rtk-room-heading-title">',
            '<span>CLERKME STUDY ROOM</span>',
            '<strong data-room-title></strong>',
          '</div>',
          '<span class="study-rooms-rtk-live-indicator"><i aria-hidden="true"></i> LIVE SESSION</span>',
          '<div class="study-rooms-rtk-view-actions" aria-label="Meeting window controls">',
            '<button type="button" id="clerkme-minimize-meeting" class="study-rooms-minimize-button" title="Minimise meeting" aria-label="Minimise meeting">–</button>',
            '<rtk-fullscreen-toggle id="clerkme-rtk-fullscreen" title="Full screen" aria-label="Full screen"></rtk-fullscreen-toggle>',
          '</div>',
        '</div>',
        '<main class="study-rooms-rtk-stage-wrap" aria-label="Meeting participants">',
          '<rtk-stage class="study-rooms-rtk-stage">',
            '<rtk-grid></rtk-grid>',
            '<rtk-sidebar class="study-rooms-rtk-sidebar" style="display:none"></rtk-sidebar>',
          '</rtk-stage>',
        '</main>',
        '<nav class="study-rooms-rtk-controlbar" aria-label="Meeting controls">',
          '<div class="study-rooms-rtk-control-group study-rooms-rtk-control-left">',
            '<rtk-screen-share-toggle title="Share screen" aria-label="Share screen"></rtk-screen-share-toggle>',
          '</div>',
          '<div class="study-rooms-rtk-control-group study-rooms-rtk-control-main">',
            '<rtk-mic-toggle title="Microphone" aria-label="Microphone"></rtk-mic-toggle>',
            '<rtk-camera-toggle title="Camera" aria-label="Camera"></rtk-camera-toggle>',
            '<button type="button" id="clerkme-more-toggle" class="study-rooms-more-trigger" aria-label="More meeting options" aria-haspopup="dialog" aria-expanded="false">',
              '<span class="study-rooms-more-trigger-icon" aria-hidden="true">•••</span><span>More</span>',
            '</button>',
            '<div id="clerkme-more-menu" class="study-rooms-rtk-more-menu" role="dialog" aria-label="More meeting options" hidden></div>',
            '<rtk-leave-button title="Leave meeting" aria-label="Leave meeting"></rtk-leave-button>',
          '</div>',
          '<div class="study-rooms-rtk-control-group study-rooms-rtk-control-right">',
            '<rtk-chat-toggle title="Messages" aria-label="Messages"></rtk-chat-toggle>',
            '<rtk-polls-toggle title="Polls" aria-label="Polls"></rtk-polls-toggle>',
            '<rtk-participants-toggle title="Participants" aria-label="Participants"></rtk-participants-toggle>',
          '</div>',
        '</nav>'
      ].join("");
      const title = content.querySelector("[data-room-title]");
      if (title) title.textContent = joinSession.title;
      content.querySelector("#clerkme-minimize-meeting")?.addEventListener("click", () => setMeetingMinimized(true));

      const moreMenu = content.querySelector(".study-rooms-rtk-more-menu") as HTMLDivElement | null;
      const moreButton = content.querySelector("#clerkme-more-toggle") as HTMLButtonElement | null;
      if (!moreMenu || !moreButton || !provider) {
        console.error("[ClerkME Study Rooms] More menu controls were not mounted.");
        setMeetingError("The meeting controls could not be loaded. Please leave and rejoin the room.");
        return;
      }
      const addMoreAction = (tag: string, label: string) => {
        if (!moreMenu) return;
        const action = document.createElement(tag);
        action.setAttribute("variant", "horizontal");
        action.setAttribute("aria-label", label);
        moreMenu.append(action);
      };
      addMoreAction("rtk-settings-toggle", "Settings");
      addMoreAction("rtk-pip-toggle", "Picture in picture");
      if (joinSession.role === "host") {
        const inviteAction = document.createElement("button");
        inviteAction.type = "button";
        inviteAction.className = "study-rooms-extra-button";
        inviteAction.textContent = "＋ Invite classmates";
        inviteAction.addEventListener("click", () => void createRoomInvite(activeRoomId, joinSession.title));
        moreMenu?.append(inviteAction);
      }
      if (joinSession.role !== "participant") addMoreAction("rtk-mute-all-button", "Mute all participants");
      // Keep secondary controls in More on every screen size so the primary
      // toolbar has a consistent Zoom-style layout on phones, tablets and desktop.
      ["rtk-screen-share-toggle", "rtk-polls-toggle", "rtk-participants-toggle"].forEach(selector => {
        const control = content.querySelector(selector) as HTMLElement | null;
        if (control && moreMenu) moreMenu.append(control);
      });

      meetingContent.replaceChildren(content);

      // Move the menu into the provider (not the clipped meeting-content box).
      // Its UI Kit children remain inside rtk-ui-provider, while the fixed panel
      // can expand above the toolbar without being clipped by the video stage.
      const closeMoreMenu = (restoreFocus = false) => {
        moreMenu.hidden = true;
        moreButton?.setAttribute("aria-expanded", "false");
        moreButton?.classList.remove("is-active");
        document.removeEventListener("pointerdown", onMoreMenuOutsidePointer, true);
        document.removeEventListener("keydown", onMoreMenuKeyDown, true);
        window.removeEventListener("resize", positionMoreMenu);
        window.removeEventListener("scroll", positionMoreMenu, true);
        if (restoreFocus) moreButton?.focus();
      };
      const positionMoreMenu = () => {
        if (moreMenu.hidden || !moreButton) return;
        const anchor = moreButton.getBoundingClientRect();
        const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
        const viewportHeight = document.documentElement.clientHeight || window.innerHeight;
        const width = Math.min(380, Math.max(0, viewportWidth - 24));
        const sidePadding = 12;
        const left = Math.max(sidePadding, Math.min(viewportWidth - width - sidePadding, anchor.right - width));
        const availableAbove = Math.max(0, anchor.top - 12);
        const availableBelow = Math.max(0, viewportHeight - anchor.bottom - 12);
        const preferredHeight = Math.min(540, Math.round(viewportHeight * 0.72));
        const openAbove = availableAbove >= Math.min(preferredHeight, 260) || availableAbove > availableBelow;
        const maxHeight = Math.max(140, Math.min(preferredHeight, openAbove ? availableAbove : availableBelow));
        const top = openAbove
          ? Math.max(12, anchor.top - maxHeight - 8)
          : Math.min(viewportHeight - maxHeight - 12, anchor.bottom + 8);
        moreMenu.style.setProperty("position", "fixed", "important");
        moreMenu.style.setProperty("left", left + "px", "important");
        moreMenu.style.setProperty("top", top + "px", "important");
        moreMenu.style.setProperty("right", "auto", "important");
        moreMenu.style.setProperty("bottom", "auto", "important");
        moreMenu.style.setProperty("width", width + "px", "important");
        moreMenu.style.setProperty("max-width", "calc(100vw - 24px)", "important");
        moreMenu.style.setProperty("max-height", maxHeight + "px", "important");
        moreMenu.style.setProperty("overflow-x", "hidden", "important");
        moreMenu.style.setProperty("overflow-y", "auto", "important");
        moreMenu.style.setProperty("overscroll-behavior", "contain", "important");
        moreMenu.style.setProperty("box-sizing", "border-box", "important");
        moreMenu.style.setProperty("z-index", "100000", "important");
      };
      const onMoreMenuOutsidePointer = (event: Event) => {
        const path = event.composedPath();
        if (path.includes(moreMenu) || (moreButton && path.includes(moreButton))) return;
        closeMoreMenu();
      };
      const onMoreMenuKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape" && !moreMenu.hidden) {
          event.preventDefault();
          closeMoreMenu(true);
        }
      };
      const onMoreMenuButtonClick = (event: Event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!moreMenu.hidden) {
          closeMoreMenu();
          return;
        }
        moreMenu.hidden = false;
        moreButton?.setAttribute("aria-expanded", "true");
        moreButton?.classList.add("is-active");
        positionMoreMenu();
        document.addEventListener("pointerdown", onMoreMenuOutsidePointer, true);
        document.addEventListener("keydown", onMoreMenuKeyDown, true);
        window.addEventListener("resize", positionMoreMenu, { passive: true });
        window.addEventListener("scroll", positionMoreMenu, true);
        window.requestAnimationFrame(positionMoreMenu);
      };
      moreButton?.addEventListener("click", onMoreMenuButtonClick);
      provider.append(moreMenu);
      moreMenuCleanup = () => {
        document.removeEventListener("pointerdown", onMoreMenuOutsidePointer, true);
        document.removeEventListener("keydown", onMoreMenuKeyDown, true);
        window.removeEventListener("resize", positionMoreMenu);
        window.removeEventListener("scroll", positionMoreMenu, true);
        moreButton?.removeEventListener("click", onMoreMenuButtonClick);
        moreMenu.remove();
      };

      // RealtimeKit defaults participant tiles to 16:9. In a portrait meeting
      // stage this leaves a large unused area above and below a single speaker.
      // Use a portrait tile in portrait view and a widescreen tile in landscape.
      participantGridElement = content.querySelector("rtk-grid") as (HTMLElement & {
        aspectRatio?: string;
        gridSize?: { spotlight?: "sm" | "md" | "lg"; mixed?: "sm" | "md" | "lg" };
        size?: "sm" | "md" | "lg" | "xl";
        gap?: number;
      }) | null;
      participantStageWrap = content.querySelector(".study-rooms-rtk-stage-wrap") as HTMLElement | null;
      gridResizeObserver?.disconnect();
      if (participantStageWrap && typeof ResizeObserver !== "undefined") {
        gridResizeObserver = new ResizeObserver(updateParticipantGridLayout);
        gridResizeObserver.observe(participantStageWrap);
      }
      updateParticipantGridLayout();

      // Fullscreen must target the complete ClerkME meeting surface.
      const fullscreenToggle = content.querySelector("rtk-fullscreen-toggle") as (HTMLElement & { targetElement?: HTMLElement }) | null;
      if (fullscreenToggle && provider) fullscreenToggle.targetElement = provider;

      const sidebar = content.querySelector("rtk-sidebar") as HTMLElement | null;
      if (sidebar) sidebar.style.display = "none";
      mountStudyRoomExtras(content, moreMenu);
    };

    const syncUiState = (event: Event) => {
      const states = (event as CustomEvent<{
        meeting?: string;
        activeSidebar?: boolean;
        sidebar?: string;
      }>).detail;
      if (!states) return;
      switch (states.meeting) {
        case "setup":
          renderSetupScreen();
          setMeetingConnectionState("setup");
          break;
        case "waiting":
          renderWaitingScreen();
          setMeetingConnectionState("waiting");
          setMeetingLoading(false);
          setMeetingStage("");
          break;
        case "joined":
          renderJoinedScreen();
          setMeetingConnectionState("joined");
          setMeetingError("");
          setMeetingLoading(false);
          setMeetingStage("");
          break;
        case "ended":
          renderEndedScreen();
          setMeetingConnectionState("ended");
          setMeetingError("The host has ended this study room.");
          setMeetingLoading(false);
          setMeetingStage("");
          break;
      }
      const sidebar = meetingContent?.querySelector("rtk-sidebar") as HTMLElement | null;
      if (sidebar) sidebar.style.display = states.activeSidebar ? "block" : "none";
    };

    const initialise = async () => {
      setMeetingLoading(true);
      setMeetingConnectionState("loading");
      setMeetingError("");
      setMeetingStage("Connecting to your classroom…");
      try {
        const sdk = await loadRealtimeKit();
        if (cancelled) return;
        setMeetingStage("Preparing your meeting…");
        const initPromise = sdk.init({ authToken: joinSession.authToken });
        try {
          meeting = await withTimeout(
            initPromise,
            25_000,
            "RealtimeKit did not finish connecting within 25 seconds."
          );
        } catch (error) {
          void initPromise.then(lateMeeting => lateMeeting.leave?.()).catch(() => {});
          throw error;
        }
        if (cancelled) {
          try { await meeting.leave?.(); } catch {}
          return;
        }

        setMeetingStage("Opening your camera and microphone setup…");

        // Use the split UI provider so ClerkME controls the exact placement
        // of the video stage, sidebar and bottom meeting actions.
        provider = document.createElement("rtk-ui-provider");
        provider.className = "study-rooms-rtk-provider";
        provider.setAttribute("mode", "fill");
        provider.style.width = "100%";
        provider.style.height = "100%";
        provider.style.minHeight = "0";
        provider.style.display = "flex";
        provider.style.flexDirection = "column";
        provider.style.overflow = "hidden";

        meetingContent = document.createElement("div");
        meetingContent.className = "study-rooms-rtk-content";
        meetingContent.setAttribute("data-meeting-content", "true");
        meetingContent.style.flex = "1 1 auto";
        meetingContent.style.minHeight = "0";
        meetingContent.style.display = "flex";
        meetingContent.style.flexDirection = "column";
        // The setup screen is created only after meeting initialisation.
        provider.append(meetingContent);

        // Required support elements: remote audio, dialogs and notifications.
        provider.append(
          document.createElement("rtk-participants-audio"),
          document.createElement("rtk-dialog-manager"),
          document.createElement("rtk-notifications")
        );

        const providerApi = provider as HTMLElement & {
          meeting?: RealtimeKitMeeting;
          showSetupScreen?: boolean;
          mode?: string;
          config?: unknown;
        };
        // showSetupScreen must be set BEFORE meeting. The RealtimeKit
        // provider checks this flag inside its meeting prop initialiser. If
        // meeting is assigned first, the provider auto-calls meeting.join()
        // before the student presses Join, and changing the flag afterwards
        // is too late because showSetupScreen is not a watched prop.
        providerApi.showSetupScreen = true;
        providerApi.mode = "fill";
        providerApi.meeting = meeting;

        meetingInstanceRef.current = meeting;
        meetingElementRef.current = provider;

        socketConnectionHandler = payload => {
          updateSetupStatus();
          if (payload?.state === "failed") {
            showSetupJoinFeedback("RealtimeKit could not establish the meeting connection. Tap Join again to retrieve the specific SDK response.");
          }
        };
        meeting.meta?.on?.("socketConnectionUpdate", socketConnectionHandler);

        clientErrorHandler = event => {
          const detail = (event as CustomEvent<unknown>).detail;
          const info = detail && typeof detail === "object" ? detail as Record<string, unknown> : {};
          const nested = info.error && typeof info.error === "object" ? info.error as Record<string, unknown> : {};
          const message = String(info.message || nested.message || info.reason || "RealtimeKit reported a client connection error.");
          const code = String(info.code || nested.code || "");
          const safe = (message + (code ? " (code " + code + ")" : ""))
            .replace(/eyJ[a-zA-Z0-9._-]{20,}/g, "[redacted access token]")
            .slice(0, 220);
          console.error("[ClerkME Study Rooms] RealtimeKit ClientError.", { code, message: safe });
          showSetupJoinFeedback(safe);
        };
        window.addEventListener("ClientError", clientErrorHandler);

        uiStateHandler = syncUiState;
        provider.addEventListener("rtkStatesUpdate", uiStateHandler);

        roomJoinedHandler = () => {
          if (cancelled) return;
          renderJoinedScreen();
          setMeetingConnectionState("joined");
          setMeetingError("");
          setMeetingLoading(false);
          setMeetingStage("");
        };
        roomLeftHandler = payload => {
          if (cancelled) return;
          const state = String(payload?.state || meeting?.self?.roomState || "");
          if (state === "left") {
            leaveToWorkspace();
          } else if (state === "disconnected") {
            setMeetingConnectionState("disconnected");
            setMeetingError("Your connection was interrupted. Reconnect to rejoin the study room.");
          } else if (state === "ended") {
            renderEndedScreen();
            setMeetingConnectionState("ended");
            setMeetingError("The host has ended this study room.");
          } else if (state === "kicked" || state === "rejected") {
            setMeetingConnectionState("ended");
            setMeetingError(state === "kicked"
              ? "You are no longer in this study room. Contact the host if you think this was a mistake."
              : "The host did not approve your request to join this room.");
          } else if (state === "failed") {
            setMeetingConnectionState("disconnected");
            setMeetingError("The meeting connection failed. Check your internet connection and reconnect.");
          }
        };
        if (meeting.self?.addListener) {
          meeting.self.addListener("roomJoined", roomJoinedHandler);
          meeting.self.addListener("roomLeft", roomLeftHandler);
        } else {
          meeting.self?.on?.("roomJoined", roomJoinedHandler);
          meeting.self?.on?.("roomLeft", roomLeftHandler);
        }

        if (meeting.self?.roomJoined || meeting.self?.roomState === "joined") {
          renderJoinedScreen();
          setMeetingConnectionState("joined");
          setMeetingLoading(false);
        } else if (meeting.self?.roomState === "waitlisted") {
          renderWaitingScreen();
          setMeetingConnectionState("waiting");
        } else {
          setMeetingConnectionState("setup");
        }

        // The provider inputs are assigned before connection so its
        // connectedCallback sees the correct setup-first mode and meeting.
        meetingMountRef.current?.replaceChildren(provider);
        // The provider is now connected and has created its scoped store.
        // Explicitly mount the setup screen with the real meeting instance.
        if (!meeting.self?.roomJoined && meeting.self?.roomState !== "waitlisted") {
          renderSetupScreen();
        }

      } catch (err) {
        const detail = err instanceof Error ? err.message : "Unknown meeting initialisation error.";
        console.error("[ClerkME Study Rooms] Meeting initialisation failed.", detail);
        const deviceIssue = /NotAllowedError|NotFoundError|NotReadableError|Permission|camera|microphone|getUserMedia|device/i.test(detail);
        setMeetingConnectionState("error");
        setMeetingError(deviceIssue
          ? "ClerkME couldn't access a camera or microphone. Check this site's device permissions in Chrome, then reconnect."
          : "We couldn't finish opening the classroom. Your room is still available — reconnect to try again.");
      } finally {
        if (!cancelled) {
          setMeetingLoading(false);
          setMeetingStage("");
        }
      }
    };

    void initialise();
    return () => {
      cancelled = true;
      if (nativeJoinHideTimer) window.clearTimeout(nativeJoinHideTimer);
      try { extrasCleanup?.(); } catch {}
      try { moreMenuCleanup?.(); } catch {}
      try { gridResizeObserver?.disconnect(); } catch {}
      if (uploadedBackgroundObjectUrl) {
        try { URL.revokeObjectURL(uploadedBackgroundObjectUrl); } catch {}
        uploadedBackgroundObjectUrl = null;
      }
      try { void meeting?.self?.removeVideoMiddleware?.(); } catch {}
      try {
        if (roomJoinedHandler) {
          if (meeting?.self?.removeListener) meeting.self.removeListener("roomJoined", roomJoinedHandler);
          else meeting?.self?.off?.("roomJoined", roomJoinedHandler);
        }
        if (roomLeftHandler) {
          if (meeting?.self?.removeListener) meeting.self.removeListener("roomLeft", roomLeftHandler);
          else meeting?.self?.off?.("roomLeft", roomLeftHandler);
        }
        if (socketConnectionHandler) {
          if (meeting?.meta?.off) meeting.meta.off("socketConnectionUpdate", socketConnectionHandler);
          else meeting?.meta?.removeListener?.("socketConnectionUpdate", socketConnectionHandler);
        }
        if (clientErrorHandler) window.removeEventListener("ClientError", clientErrorHandler);
        if (uiStateHandler && provider) provider.removeEventListener("rtkStatesUpdate", uiStateHandler);
      } catch {}
      try { void meeting?.leave?.(); } catch {}
      if (meetingInstanceRef.current === meeting) meetingInstanceRef.current = null;
      if (meetingElementRef.current === provider) meetingElementRef.current = null;
      if (provider?.parentElement) provider.parentElement.removeChild(provider);
    };
  }, [joinSession, meetingRetry]);


  const createRoom = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (creating) return;
    setCreating(true);
    setError("");
    setNotice("");
    try {
      const response = await fetchWithTimeout("/api/study-rooms", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({
          title: createTitle,
          description: createDescription,
          roomType: createType,
          startsAt: new Date(createStart).toISOString(),
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Africa/Lagos",
          durationMinutes: Number(createDuration),
          maxParticipants: Number(createCapacity)
        })
      }, 25_000);
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.room?.id) throw new Error(data.error || "Your study room could not be created.");
      setCreateOpen(false);
      setInviteLink(typeof data.inviteUrl === "string" ? data.inviteUrl : "");
      setInviteRoomTitle(data.room.title || createTitle);
      setInviteCopied(false);
      setInviteCopyFallback(false);
      setInviteDialogOpen(Boolean(data.inviteUrl));
      setCreateTitle("");
      setCreateDescription("");
      setNotice(data.inviteUrl
        ? "Your study room is ready. Its private invitation link is displayed below."
        : "Your room was created, but ClerkME did not return an invitation link. Use Invite classmates to generate another.");
      await loadRooms();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Your study room could not be created.");
    } finally {
      setCreating(false);
    }
  };

  const createRoomInvite = async (roomId: string, roomTitle: string) => {
    if (!roomId || inviteRoomId) return;
    setInviteRoomId(roomId);
    setError("");
    setNotice("");
    try {
      const response = await fetchWithTimeout("/api/study-rooms/" + encodeURIComponent(roomId) + "/invite", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: "{}"
      }, 15_000);
      const data = await response.json().catch(() => ({}));
      if (!response.ok || typeof data.inviteUrl !== "string") throw new Error(data.error || "The invitation link could not be created.");
      setInviteLink(data.inviteUrl);
      setInviteRoomTitle(roomTitle);
      setInviteCopied(false);
      setInviteCopyFallback(false);
      setInviteDialogOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The invitation link could not be created.");
    } finally {
      setInviteRoomId("");
    }
  };

  const copyInvite = (room: Room) => createRoomInvite(room.id, room.title);


  const copyInviteLink = async () => {
    if (!inviteLink) return;
    setInviteCopyFallback(false);
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard access is unavailable.");
      await navigator.clipboard.writeText(inviteLink);
      setInviteCopied(true);
      setNotice("Invitation link copied. Share it only with students you want in this room.");
    } catch {
      setInviteCopied(false);
      setInviteCopyFallback(true);
      inviteInputRef.current?.focus();
      inviteInputRef.current?.select();
    }
  };

  const closeRoom = async (room: Room, action: "end" | "cancel") => {
    const confirmed = window.confirm(action === "end"
      ? "End this meeting for everyone? Participants will need a new invitation to start another room."
      : "Cancel this scheduled study room?");
    if (!confirmed) return;
    setEndingRoomId(room.id);
    setError("");
    try {
      const response = await fetchWithTimeout("/api/study-rooms/" + encodeURIComponent(room.id), {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({ action })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "The room could not be closed.");
      setNotice(action === "end" ? "The room has been marked as ended." : "The room has been cancelled.");
      await loadRooms();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The room could not be closed.");
    } finally {
      setEndingRoomId("");
    }
  };

  const leaveRoom = async () => {
    try { await meetingInstanceRef.current?.leave?.(); } catch {}
    meetingInstanceRef.current = null;
    meetingElementRef.current = null;
    setCohostPanelOpen(false);
    setCohostMembers([]);
    setCohostNotice("");
    setJoinSession(null);
    setMeetingMinimized(false);
    setActiveRoomId("");
    void loadRooms();
  };

  const endCurrentRoom = async () => {
    if (!activeRoomId) return;
    if (!window.confirm("End this meeting for everyone? All participants will be disconnected.")) return;
    setMeetingError("");
    try {
      const response = await fetchWithTimeout("/api/study-rooms/" + encodeURIComponent(activeRoomId), {
        method: "PATCH", credentials: "same-origin",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({ action: "end" })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "The meeting could not be ended.");
      if (!data.participantsDisconnected) {
        setNotice("The room was marked as ended, but ClerkME could not confirm that every live connection was closed.");
      } else if (data.recordingStopped === false) {
        setNotice("The room ended, but its recording could not be stopped automatically. Check the recording status before starting another session.");
      }
      await leaveRoom();
    } catch (err) {
      setMeetingError(err instanceof Error ? err.message : "The meeting could not be ended.");
    }
  };



  const reconnectMeeting = async () => {
    const meeting = meetingInstanceRef.current;
    if (!meeting?.join) {
      setMeetingError("");
      setMeetingLoading(true);
      setMeetingRetry(value => value + 1);
      return;
    }
    setMeetingLoading(true);
    setMeetingStage("Reconnecting to your study room…");
    setMeetingError("");
    try {
      await withTimeout(meeting.join(), 25_000, "Reconnection took too long. Please retry.");
      if (meeting.self?.roomJoined || meeting.self?.roomState === "joined") {
        setMeetingConnectionState("joined");
        setMeetingError("");
      } else if (meeting.self?.roomState === "waitlisted") {
        setMeetingConnectionState("waiting");
      }
    } catch (err) {
      console.error("[ClerkME Study Rooms] Reconnection failed.", err);
      setMeetingConnectionState("disconnected");
      setMeetingError("We couldn't reconnect yet. Check your internet connection and try again.");
    } finally {
      setMeetingLoading(false);
      setMeetingStage("");
    }
  };

  const loadCohostMembers = async () => {
    if (!activeRoomId) return;
    setLoadingCohosts(true);
    setCohostNotice("");
    try {
      const response = await fetchWithTimeout("/api/study-rooms/" + encodeURIComponent(activeRoomId) + "/cohosts", {
        credentials: "same-origin", cache: "no-store",
        headers: { "Accept": "application/json" }
      }, 12_000);
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "The co-host list could not be loaded.");
      setCohostMembers(Array.isArray(data.members) ? data.members as StudyRoomCohost[] : []);
    } catch (err) {
      setCohostNotice(err instanceof Error ? err.message : "The co-host list could not be loaded.");
    } finally {
      setLoadingCohosts(false);
    }
  };

  const toggleCohostPanel = async () => {
    const nextOpen = !cohostPanelOpen;
    setCohostPanelOpen(nextOpen);
    if (nextOpen) await loadCohostMembers();
  };

  const updateCohostRole = async (member: StudyRoomCohost) => {
    if (!activeRoomId || cohostBusyUserId) return;
    const action = member.is_cohost ? "demote" : "promote";
    setCohostBusyUserId(member.user_id);
    setCohostNotice("");
    try {
      const response = await fetchWithTimeout("/api/study-rooms/" + encodeURIComponent(activeRoomId) + "/cohosts", {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({ userId: member.user_id, action })
      }, 12_000);
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "The co-host role could not be updated.");
      setCohostNotice(data.message || "The co-host role has been updated.");
      await loadCohostMembers();
    } catch (err) {
      setCohostNotice(err instanceof Error ? err.message : "The co-host role could not be updated.");
    } finally {
      setCohostBusyUserId("");
    }
  };

  const now = clockNow;
  const searchTerm = roomSearch.trim().toLocaleLowerCase();
  const matchesSearch = (room: Room) => !searchTerm || [
    room.title, room.description, room.host_name, typeLabels[room.room_type] || ""
  ].join(" ").toLocaleLowerCase().includes(searchTerm);
  const upcoming = rooms.filter(room =>
    (room.status === "scheduled" || room.status === "live")
    && (roomStatusFilter === "all" || room.status === roomStatusFilter)
    && matchesSearch(room)
  );
  const past = roomStatusFilter === "all"
    ? rooms.filter(room => (room.status === "ended" || room.status === "cancelled") && matchesSearch(room))
    : [];
  const liveCount = rooms.filter(room => room.status === "live").length;
  const upcomingCount = rooms.filter(room => room.status === "scheduled" || room.status === "live").length;
  const recordings = rooms.filter(room => Boolean(room.recording_url));
  const hasRoomFilters = Boolean(searchTerm) || roomStatusFilter !== "all";

  return (
    <section className={"study-rooms-workspace" + (!isActive ? (meetingMinimized ? " is-detached" : " is-inactive") : "")}>
      {joinSession ? (
        <div className={"study-rooms-live-shell" + (meetingMinimized ? " is-minimized" : "")}>
          {cohostPanelOpen && joinSession.role === "host" && <section className="study-rooms-cohost-panel" aria-label="Manage co-hosts">
            <div className="study-rooms-poll-panel-heading">
              <div><span className="study-rooms-eyebrow">HOST MANAGEMENT</span><h2>Manage co-hosts</h2><p>Promote students who have already joined this room. Their new permissions take effect when they rejoin.</p></div>
              <button type="button" className="study-rooms-secondary" onClick={() => void loadCohostMembers()} disabled={loadingCohosts}>↻ Refresh</button>
            </div>
            {cohostNotice && <p className="study-rooms-cohost-notice" role="status">{cohostNotice}</p>}
            {loadingCohosts ? <div className="study-rooms-empty"><span className="study-rooms-spinner"/> <p>Loading classmates…</p></div> : cohostMembers.length ? <div className="study-rooms-cohost-list">
              {cohostMembers.map(member => <article key={member.user_id}>
                <div className="study-rooms-cohost-avatar">{(member.full_name || "S").trim().charAt(0).toUpperCase()}</div>
                <div className="study-rooms-cohost-person"><strong>{member.full_name || "ClerkME student"}</strong><span>{member.is_cohost ? "Co-host" : "Participant"}</span></div>
                <button type="button" className={member.is_cohost ? "study-rooms-secondary" : "study-rooms-primary"} onClick={() => void updateCohostRole(member)} disabled={cohostBusyUserId === member.user_id}>{cohostBusyUserId === member.user_id ? "Saving…" : member.is_cohost ? "Remove co-host" : "Make co-host"}</button>
              </article>)}
            </div> : <div className="study-rooms-poll-empty"><strong>No classmates have joined yet</strong><span>Share your invitation link first. Students will appear here after their first successful join.</span></div>}
          </section>}

          <div className="study-rooms-meeting-frame">
            <div ref={meetingMountRef} className="study-rooms-meeting-mount"/>
            {meetingMinimized && <button type="button" className="study-rooms-mini-restore" onClick={() => { onReturnToWorkspace?.(); setMeetingMinimized(false); }} aria-label="Return to meeting">↗ Return to meeting</button>}
            {meetingLoading && <div className="study-rooms-meeting-loading-overlay" role="status"><span className="study-rooms-spinner"/><strong>{meetingStage || "Preparing your classroom…"}</strong><span>Connecting your meeting controls and media.</span></div>}
            {meetingError && <div className="study-rooms-meeting-status" role="alert">
              <div className="study-rooms-meeting-status-card">
                <span className="study-rooms-meeting-status-icon">↻</span>
                <strong>Let's get you into the room</strong>
                <p>{meetingError}</p>
                <div>
                  {meetingConnectionState === "disconnected" || meetingConnectionState === "error"
                    ? <button type="button" className="study-rooms-primary" onClick={() => void reconnectMeeting()} disabled={meetingLoading}>{meetingLoading ? "Reconnecting…" : "Reconnect"}</button>
                    : <button type="button" className="study-rooms-primary" onClick={() => void leaveRoom()}>Back to rooms</button>}
                  {meetingConnectionState !== "ended" && <button type="button" className="study-rooms-secondary" onClick={() => void leaveRoom()}>Leave room</button>}
                </div>
              </div>
            </div>}
          </div>
          <footer className="study-rooms-bottom-dock" aria-label="ClerkME room actions">
            <div className="study-rooms-bottom-dock-info">
              <span className="study-rooms-room-indicator" aria-hidden="true"/>
              <strong>Private study room</strong>
              <span className="study-rooms-dock-separator">·</span>
              <span>{meetingConnectionState === "joined" ? "Connected" : meetingConnectionState === "waiting" ? "Waiting for host" : meetingConnectionState === "disconnected" ? "Connection interrupted" : meetingConnectionState === "ended" ? "Meeting ended" : meetingConnectionState === "error" ? "Connection unavailable" : "Complete setup to join"}</span>
              {(roomRecording.status === "recording" || roomRecording.status === "paused") && <span className="study-rooms-recording-live" role="status"><i/> {roomRecording.status === "paused" ? "Recording paused" : "Recording"}</span>}
              {(roomRecording.status === "uploading" || roomRecording.status === "sharing") && <span className="study-rooms-recording-pending" role="status">{roomRecording.status === "uploading" ? "Saving recording…" : "Preparing access…"}</span>}
              {roomRecording.status === "ready" && !roomRecording.watchUrl && <span className="study-rooms-recording-pending" role="status">Recording saved · access pending</span>}
              {roomRecording.status === "error" && joinSession.role === "host" && <span className="study-rooms-recording-pending" role="status">Recording needs attention</span>}
              <span className="study-rooms-dock-safety">Use fictional cases only — never share identifiable patient information.</span>
            </div>
            <div className="study-rooms-bottom-dock-actions">
              {joinSession.role === "host" && <>
                <button type="button" className="study-rooms-dock-button" onClick={() => void createRoomInvite(activeRoomId, joinSession.title)} disabled={!activeRoomId || inviteRoomId === activeRoomId}>{inviteRoomId === activeRoomId ? "Preparing link…" : "＋ Invite classmates"}</button>
                <button type="button" className={"study-rooms-dock-button" + (cohostPanelOpen ? " is-active" : "")} onClick={() => void toggleCohostPanel()} aria-expanded={cohostPanelOpen}>♙ Co-hosts</button>
                <button type="button" className={"study-rooms-dock-button study-rooms-record-button" + (roomRecording.status === "recording" ? " is-recording" : "")} onClick={() => void setStudyRoomRecording(roomRecording.status === "recording" || roomRecording.status === "paused" ? "stop" : "start")} disabled={recordingBusy || (roomRecording.status !== "recording" && roomRecording.status !== "paused" && roomRecording.status !== "ready" && roomRecording.status !== "error" && ["uploading", "sharing"].includes(roomRecording.status)) || meetingConnectionState !== "joined"}>{recordingBusy ? "Updating…" : roomRecording.status === "recording" || roomRecording.status === "paused" ? "■ Stop recording" : roomRecording.status === "uploading" || roomRecording.status === "sharing" ? "Saving recording…" : roomRecording.status === "ready" ? "↻ Record again" : "● Start recording"}</button>
                <button type="button" className="study-rooms-dock-button is-danger" onClick={() => void endCurrentRoom()}>End for everyone</button>
              </>}
              {roomRecording.watchUrl && <>
                <a className="study-rooms-dock-button study-rooms-watch-button" href={roomRecording.watchUrl} target="_blank" rel="noreferrer">▶ Watch recording</a>
                {roomRecording.downloadUrl && <a className="study-rooms-dock-button" href={roomRecording.downloadUrl}>↓ Download</a>}
                {roomRecording.driveCopyStatus === "completed" && roomRecording.driveCopyUrl
                  ? <a className="study-rooms-dock-button" href={roomRecording.driveCopyUrl} target="_blank" rel="noreferrer">Open my Drive copy</a>
                  : <button type="button" className="study-rooms-dock-button" onClick={() => void saveRoomRecordingToDrive(activeRoomId)} disabled={driveCopyBusyId === activeRoomId || ["queued", "processing", "retry"].includes(roomRecording.driveCopyStatus)}>{driveCopyBusyId === activeRoomId || ["queued", "processing", "retry"].includes(roomRecording.driveCopyStatus) ? "Preparing Drive copy…" : "Save to my Drive"}</button>}
                {roomRecording.expiresAt && <span className="study-rooms-dock-safety">Temporary video expires {new Date(roomRecording.expiresAt * 1000).toLocaleString("en-GB")}</span>}
              </>}
            </div>
          </footer>
        </div>
      ) : (
        <>
          <section className="study-rooms-hero">
            <div className="study-rooms-hero-copy">
              <span className="study-rooms-eyebrow">LEARN TOGETHER · TEACH TOGETHER</span>
              <h1>Study Rooms</h1>
              <p>Welcome, {userName.split(/\s+/)[0] || "student"}. Focus with classmates, lead peer revision and work through clinical topics together in real time.</p>
              <div className="study-rooms-hero-actions">
                <button type="button" className="study-rooms-primary" onClick={() => setCreateOpen(true)}>＋ Create a room</button>
                <a href="#study-rooms-recordings" className="study-rooms-quiet-link">My recordings <span>↓</span></a>
                <a href="#study-rooms-list" className="study-rooms-quiet-link">Browse my rooms <span>↓</span></a>
              </div>
            </div>
            <div className="study-rooms-hero-visual" aria-hidden="true">
              <div className="study-rooms-orbit study-rooms-orbit-one"/>
              <div className="study-rooms-orbit study-rooms-orbit-two"/>
              <span className="study-rooms-visual-tile tile-one">J</span>
              <span className="study-rooms-visual-tile tile-two">A</span>
              <span className="study-rooms-visual-tile tile-three">M</span>
              <span className="study-rooms-visual-tile tile-four">N</span>
              <div className="study-rooms-visual-screen"><span>CLERKME</span><strong>Shared learning</strong><i/><i/><i/></div>
            </div>
          </section>

          {!providerReady && (
            <div className="study-rooms-setup-alert" role="status">
              <strong>Live meeting credentials are not configured.</strong>
              <span>Room scheduling and invitations are separate from the video service. Run the connection check below to confirm the production RealtimeKit secret and presets.</span>
            </div>
          )}
          {notice && <div className="study-rooms-notice" role="status">{notice}</div>}
          {error && <div className="study-rooms-alert" role="alert">{error}<button type="button" onClick={() => setError("")}>Dismiss</button></div>}

          <div className="study-rooms-stat-row">
            <div><strong>{rooms.length}</strong><span>Your rooms</span></div>
            <div><strong>{liveCount}</strong><span>Live now</span></div>
            <div><strong>{upcomingCount}</strong><span>Upcoming</span></div>
          </div>



          <section className="study-rooms-list-section" id="study-rooms-list">
            <div className="study-rooms-section-heading">
              <div><span className="study-rooms-eyebrow">YOUR COLLABORATION SPACE</span><h2>My study rooms</h2><p>Rooms you host or have been invited to join.</p></div>
              <div className="study-rooms-heading-actions">
                <button type="button" className="study-rooms-secondary" onClick={() => void loadRooms()} disabled={loading}>↻ Refresh</button>
              </div>
            </div>
            {connectionStatus && (
              <div className={connectionStatus.ok ? "study-rooms-connection-ok" : "study-rooms-connection-error"} role="status">
                <strong>{connectionStatus.ok ? "RealtimeKit connection verified" : "RealtimeKit connection check failed"}</strong>
                <span>{connectionStatus.message}{connectionStatus.latencyMs ? " Response: " + connectionStatus.latencyMs + " ms." : ""}</span>
              </div>
            )}
            <div className="study-rooms-filters">
              <label className="study-rooms-search" htmlFor="study-rooms-search">
                <span aria-hidden="true">⌕</span>
                <input
                  id="study-rooms-search"
                  type="search"
                  value={roomSearch}
                  onChange={event => setRoomSearch(event.target.value)}
                  placeholder="Search by room, topic or host"
                  autoComplete="off"
                />
                {roomSearch && <button type="button" onClick={() => setRoomSearch("")} aria-label="Clear search">×</button>}
              </label>
              <div className="study-rooms-filter-options" role="group" aria-label="Filter study rooms">
                <button type="button" className={roomStatusFilter === "all" ? "is-active" : ""} aria-pressed={roomStatusFilter === "all"} onClick={() => setRoomStatusFilter("all")}>All rooms</button>
                <button type="button" className={roomStatusFilter === "live" ? "is-active" : ""} aria-pressed={roomStatusFilter === "live"} onClick={() => setRoomStatusFilter("live")}>Live now</button>
                <button type="button" className={roomStatusFilter === "scheduled" ? "is-active" : ""} aria-pressed={roomStatusFilter === "scheduled"} onClick={() => setRoomStatusFilter("scheduled")}>Scheduled</button>
              </div>
            </div>
            {loading ? (
              <div className="study-rooms-empty"><span className="study-rooms-spinner"/><p>Loading your rooms…</p></div>
            ) : upcoming.length ? (
              <div className="study-rooms-list">
                {upcoming.map(room => {
                  const canJoin = now >= room.starts_at - 600 && now <= room.ends_at + 1800;
                  return (
                    <article className="study-rooms-room-card" key={room.id}>
                      <div className="study-rooms-room-main">
                        <div className="study-rooms-room-topline">
                          <span className={"study-rooms-status status-" + room.status}>{roomStatus(room)}</span>
                          <span className="study-rooms-room-type">{typeLabels[room.room_type] || "Study room"}</span>
                        </div>
                        <h3>{room.title}</h3>
                        <p>{room.description || "A shared ClerkME learning session."}</p>
                        <div className="study-rooms-room-meta">
                          <span>◷ {dateLabel(room.starts_at, room.timezone)}</span>
                          <span>◉ {room.participant_count} / {room.max_participants} students</span>
                          <span>Host: {room.host_name}</span>
                        </div>
                      </div>
                      <div className="study-rooms-room-actions">
                        <button type="button" className="study-rooms-primary" onClick={() => void joinRoom(room.id)} disabled={!canJoin || joiningRoomId === room.id || !providerReady}>
                          {joiningRoomId === room.id ? "Joining…" : canJoin ? "Join room" : "Opens soon"}
                        </button>
                        {room.member_role === "host" && <button type="button" className="study-rooms-secondary" onClick={() => void copyInvite(room)} disabled={inviteRoomId === room.id}>{inviteRoomId === room.id ? "Creating link…" : "Invite classmates"}</button>}
                        {room.member_role === "host" && <button type="button" className="study-rooms-text-button" onClick={() => void closeRoom(room, room.status === "scheduled" ? "cancel" : "end")} disabled={endingRoomId === room.id}>{endingRoomId === room.id ? "Closing…" : room.status === "scheduled" ? "Cancel room" : "End meeting"}</button>}
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="study-rooms-empty">
                <span className="study-rooms-empty-icon">▦</span>
                <h3>{hasRoomFilters ? "No rooms match your search" : "Your first study room starts here"}</h3>
                <p>{hasRoomFilters ? "Try another search or clear the filters to see your rooms." : "Create a private revision session, share the link with your classmates and meet when it is time to learn."}</p>
                {hasRoomFilters
                  ? <button type="button" className="study-rooms-secondary" onClick={() => { setRoomSearch(""); setRoomStatusFilter("all"); }}>Clear search and filters</button>
                  : <button type="button" className="study-rooms-primary" onClick={() => setCreateOpen(true)}>Create your first room</button>}
              </div>
            )}
          </section>

          {past.length > 0 && <section className="study-rooms-list-section study-rooms-past-section">
            <div className="study-rooms-section-heading"><div><span className="study-rooms-eyebrow">ROOM HISTORY</span><h2>Past rooms</h2></div></div>
            <div className="study-rooms-past-list">
              {past.slice(0, 8).map(room => <article key={room.id}><span className={"study-rooms-status status-" + room.status}>{roomStatus(room)}</span><strong>{room.title}</strong><small>{dateLabel(room.starts_at, room.timezone)}</small>{room.recording_url && <a className="study-rooms-history-watch" href={room.recording_url} target="_blank" rel="noreferrer">▶ Watch recording</a>}</article>)}
            </div>
          </section>}

          <section className="study-rooms-list-section study-rooms-recordings-section" id="study-rooms-recordings" aria-labelledby="study-rooms-recordings-title">
            <div className="study-rooms-section-heading">
              <div>
                <span className="study-rooms-eyebrow">READY TO WATCH</span>
                <h2 id="study-rooms-recordings-title">Your recordings</h2>
                <p>Watch or download sessions you joined. Videos stay in ClerkMe for seven days; save a personal Google Drive copy to keep one beyond that period.</p>
              </div>
              <span className="study-rooms-recordings-count">{recordings.length} available</span>
            </div>
            {recordings.length ? (
              <div className="study-rooms-recordings-grid">
                {recordings.map(room => <article className="study-rooms-recording-card" key={room.id}>
                  <div className="study-rooms-recording-card-icon" aria-hidden="true">▶</div>
                  <div className="study-rooms-recording-card-copy">
                    <span className="study-rooms-recording-card-label">STUDY ROOM RECORDING</span>
                    <strong>{room.title}</strong>
                    <small>{dateLabel(room.ends_at, room.timezone)} · Host: {room.host_name}</small>
                  </div>
                  <div className="study-rooms-recording-card-actions">
                    <a className="study-rooms-recording-card-watch" href={room.recording_url || "#"} target="_blank" rel="noreferrer">Watch <span aria-hidden="true">↗</span></a>
                    {room.recording_url && <a className="study-rooms-recording-card-watch" href={room.recording_url + "?download=1"}>Download</a>}
                    {room.recording_drive_copy_status === "completed" && room.recording_drive_copy_url
                      ? <a className="study-rooms-recording-card-watch" href={room.recording_drive_copy_url} target="_blank" rel="noreferrer">My Drive copy</a>
                      : <button type="button" className="study-rooms-recording-card-watch" onClick={() => void saveRoomRecordingToDrive(room.id)} disabled={driveCopyBusyId === room.id || ["queued", "processing", "retry"].includes(room.recording_drive_copy_status || "")}>{driveCopyBusyId === room.id || ["queued", "processing", "retry"].includes(room.recording_drive_copy_status || "") ? "Saving…" : "Save to Drive"}</button>}
                    {room.recording_expires_at && <small className="study-rooms-recording-expires">Available until {new Date(room.recording_expires_at * 1000).toLocaleString("en-GB")}</small>}
                  </div>
                </article>)}
              </div>
            ) : (
              <div className="study-rooms-recordings-empty">
                <span aria-hidden="true">▣</span>
                <strong>No recordings yet</strong>
                <p>After you join a recorded Study Room, its video will appear here automatically once the host's upload and access sharing are complete. You will not need to connect Google Drive. If prompted by Google when watching, use the email registered on ClerkME.</p>
              </div>
            )}
          </section>

                  <p className="study-rooms-footnote">ClerkME Study Rooms are for education and collaboration. Do not upload, discuss or record real patient-identifiable information.</p>
        </>
      )}


      {createOpen && <div className="study-rooms-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !creating) setCreateOpen(false); }}>
        <form className="study-rooms-create-modal" onSubmit={createRoom}>
          <div className="study-rooms-modal-heading"><div><span className="study-rooms-eyebrow">START SOMETHING TOGETHER</span><h2>Create a study room</h2><p>Set the session details, then share the private invite link.</p></div><button type="button" onClick={() => setCreateOpen(false)} aria-label="Close">×</button></div>
          <label>Room title<input required minLength={3} maxLength={90} value={createTitle} onChange={event => setCreateTitle(event.target.value)} placeholder="e.g. Paediatrics — neonatal jaundice revision"/></label>
          <label>What is this session about?<textarea maxLength={300} rows={3} value={createDescription} onChange={event => setCreateDescription(event.target.value)} placeholder="Add a topic, agenda or what classmates should prepare…"/></label>
          <div className="study-rooms-form-grid">
            <label>Session type<select value={createType} onChange={event => setCreateType(event.target.value)}><option value="study_group">Study group</option><option value="lecture">Lecture / presentation</option><option value="journal_club">Journal club</option><option value="revision">Exam revision</option></select></label>
            <label>Start date and time<input type="datetime-local" required value={createStart} min={localDateTimeInput(new Date())} onChange={event => setCreateStart(event.target.value)}/></label>
            <label>Duration<select value={createDuration} onChange={event => setCreateDuration(event.target.value)}><option value="30">30 minutes</option><option value="45">45 minutes</option><option value="60">1 hour</option><option value="90">1 hour 30 minutes</option><option value="120">2 hours</option><option value="180">3 hours</option><option value="240">4 hours</option></select></label>
            <label>Room capacity<select value={createCapacity} onChange={event => setCreateCapacity(event.target.value)}><option value="5">5 students</option><option value="10">10 students</option><option value="25">25 students</option><option value="50">50 students</option><option value="100">100 students</option></select></label>
          </div>
          {error && <p className="study-rooms-form-error" role="alert">{error}</p>}
          <div className="study-rooms-modal-actions"><button type="button" className="study-rooms-secondary" onClick={() => setCreateOpen(false)} disabled={creating}>Cancel</button><button type="submit" className="study-rooms-primary" disabled={creating || !providerReady}>{creating ? "Creating room…" : "Create room & invite"}</button></div>
        </form>
      </div>}

      {inviteDialogOpen && <div className="study-rooms-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setInviteDialogOpen(false); }}>
        <section className="study-rooms-create-modal study-rooms-invite-modal" role="dialog" aria-modal="true" aria-labelledby="study-rooms-invite-title">
          <div className="study-rooms-modal-heading">
            <div>
              <span className="study-rooms-eyebrow">PRIVATE ROOM INVITATION</span>
              <h2 id="study-rooms-invite-title">Invite classmates</h2>
              <p>{inviteRoomTitle || "Your study room"} · Share this link with the students you want to join.</p>
            </div>
            <button type="button" onClick={() => setInviteDialogOpen(false)} aria-label="Close invitation">×</button>
          </div>
          <label className="study-rooms-invite-url-label">
            Invitation link
            <input
              ref={inviteInputRef}
              type="text"
              readOnly
              value={inviteLink}
              onFocus={event => event.currentTarget.select()}
              onClick={event => event.currentTarget.select()}
              aria-label="Private invitation link"
            />
          </label>
          <p className="study-rooms-invite-help">Classmates must sign in to ClerkME before joining. Keep this link private; anyone who has it may request access until its use limit or expiry is reached.</p>
          {inviteCopyFallback && <p className="study-rooms-copy-fallback" role="status">Your browser blocked automatic copying. The link is selected above — press Ctrl+C to copy it.</p>}
          {inviteCopied && <p className="study-rooms-copy-success" role="status">Invitation link copied to your clipboard.</p>}
          <div className="study-rooms-modal-actions">
            <button type="button" className="study-rooms-secondary" onClick={() => setInviteDialogOpen(false)}>Close</button>
            <button type="button" className="study-rooms-primary" onClick={() => void copyInviteLink()} disabled={!inviteLink}>Copy invitation link</button>
          </div>
        </section>
      </div>}
    </section>
  );
}

/* Study Rooms refresh: lightweight collaboration hub with clear room discovery */
.study-rooms-workspace{gap:21px}.study-rooms-hero{min-height:190px;padding:28px 32px;border:1px solid #dfe7f1;border-radius:18px;background:linear-gradient(130deg,#f8fbff 0%,#edf3fb 100%);box-shadow:0 6px 22px rgba(17,42,76,.035);color:#102d5a}
.study-rooms-hero-copy{max-width:780px}.study-rooms-hero .study-rooms-eyebrow{color:#637995}.study-rooms-hero h1{margin:8px 0;color:#102d5a;font-size:clamp(28px,3vw,36px);letter-spacing:-1.2px}
.study-rooms-hero p{max-width:650px;color:#52677f;font-size:13px;line-height:1.65}.study-rooms-hero-visual{display:none!important}
.study-rooms-hero-actions{gap:10px;margin-top:17px;flex-wrap:wrap}.study-rooms-primary,.study-rooms-secondary{min-height:44px;padding:10px 15px;border-radius:10px;font-size:12px}
.study-rooms-primary{border-color:#102d5a;background:#102d5a;color:#fff;box-shadow:0 5px 14px rgba(16,45,90,.16)}.study-rooms-primary:hover:not(:disabled){border-color:#173e70;background:#173e70}
.study-rooms-quiet-link{display:inline-flex;align-items:center;min-height:44px;padding:8px 10px;border-radius:9px;color:#173e70;font-size:12px}.study-rooms-quiet-link:hover{background:#e2ebf6}
.study-rooms-quiet-link span{color:#173e70}.study-rooms-stat-row{gap:11px}.study-rooms-stat-row>div{min-height:75px;align-items:center;gap:11px;padding:13px 16px;border-color:#e0e7f0;border-radius:13px;box-shadow:0 4px 16px rgba(17,42,76,.03)}
.study-rooms-stat-row strong{font-size:24px;letter-spacing:-.5px}.study-rooms-stat-row span{font-size:11px;line-height:1.4}
.study-rooms-list-section{gap:13px;scroll-margin-top:90px}.study-rooms-section-heading{align-items:flex-end}.study-rooms-section-heading h2{font-size:21px;letter-spacing:-.55px}
.study-rooms-section-heading p{max-width:720px;font-size:12px;line-height:1.55}.study-rooms-filters{display:grid;grid-template-columns:minmax(220px,1fr) auto;align-items:center;gap:12px}
.study-rooms-search{min-height:46px;display:flex;align-items:center;gap:9px;padding:0 12px;border:1px solid #dce5ef;border-radius:11px;background:#fff;color:#6b7d93}
.study-rooms-search input{min-height:42px;font-size:12px}.study-rooms-search>span{font-size:20px}
.study-rooms-filter-options{display:flex;align-items:center;gap:5px;padding:4px;border:1px solid #e0e7f0;border-radius:12px;background:#f3f6fa}
.study-rooms-filter-options button{min-height:36px;padding:7px 12px;border:0;border-radius:8px;background:transparent;color:#62748b;font-size:10px;font-weight:750}
.study-rooms-filter-options button.is-active{background:#fff;color:#102d5a;box-shadow:0 2px 7px rgba(17,42,76,.1)}
.study-rooms-room-card{gap:20px;padding:18px 19px;border-color:#dfe7f0;border-radius:14px;box-shadow:0 5px 17px rgba(17,42,76,.035);transition:border-color .16s ease,box-shadow .16s ease,transform .16s ease}
.study-rooms-room-card:hover{border-color:#c2d0e1;box-shadow:0 9px 23px rgba(17,42,76,.07);transform:translateY(-1px)}
.study-rooms-room-card h3{margin:8px 0 5px;font-size:15px;line-height:1.35;letter-spacing:-.15px}.study-rooms-room-card p{font-size:11px;line-height:1.6}
.study-rooms-room-meta{gap:8px 13px;font-size:10px}.study-rooms-room-actions{min-width:154px;gap:7px}
.study-rooms-room-actions .study-rooms-primary,.study-rooms-room-actions .study-rooms-secondary{min-height:42px;font-size:11px}
.study-rooms-recordings-section{padding:18px;border:1px solid #e0e7ef;border-radius:15px;background:#fff;box-shadow:0 5px 20px rgba(17,42,76,.035)}
.study-rooms-recordings-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.study-rooms-recording-card{min-height:82px;border-radius:12px}
.study-rooms-recording-card-copy strong{font-size:13px}.study-rooms-recording-card-copy small{font-size:10px}.study-rooms-recording-card-watch{min-height:40px;font-size:10px}
.study-rooms-past-list{gap:8px}.study-rooms-past-list>article{padding:12px 14px;border-radius:11px}.study-rooms-empty{border-radius:14px;padding:28px 18px}
.study-rooms-create-modal{border-radius:18px}.study-rooms-create-modal button,.study-rooms-create-modal input,.study-rooms-create-modal textarea,.study-rooms-create-modal select{min-height:44px}
.study-rooms-workspace button:focus-visible,.study-rooms-workspace a:focus-visible,.study-rooms-workspace input:focus-visible,.study-rooms-workspace select:focus-visible,.study-rooms-workspace textarea:focus-visible{outline:3px solid rgba(40,93,153,.28);outline-offset:3px}
.study-rooms-meeting-frame{border:1px solid #2e4560;border-radius:16px;box-shadow:0 10px 28px rgba(8,25,45,.12)}.study-rooms-bottom-dock{border-radius:14px;padding:10px 14px}.study-rooms-dock-button{min-height:42px;border-radius:9px}
@media(max-width:980px){.study-rooms-filters{grid-template-columns:minmax(0,1fr)}.study-rooms-filter-options{width:max-content;max-width:100%;overflow-x:auto}}
@media(max-width:760px){
 .study-rooms-workspace{gap:17px}.study-rooms-hero{min-height:0;padding:22px 18px;border-radius:15px}.study-rooms-hero h1{font-size:29px}.study-rooms-hero p{font-size:12px}
 .study-rooms-hero-actions{gap:7px;margin-top:14px}.study-rooms-hero-actions .study-rooms-primary{width:100%}
 .study-rooms-quiet-link{flex:1;justify-content:center;min-height:42px;padding:7px}.study-rooms-stat-row{gap:7px}
 .study-rooms-stat-row>div{min-height:70px;display:grid;align-content:center;gap:4px;padding:10px 9px}
 .study-rooms-stat-row strong{font-size:21px}.study-rooms-stat-row span{font-size:9px}
 .study-rooms-section-heading{align-items:flex-start;flex-direction:column;gap:8px}.study-rooms-section-heading h2{font-size:19px}.study-rooms-section-heading p{font-size:11px}
 .study-rooms-filters{gap:8px}.study-rooms-filter-options{width:100%;justify-content:flex-start}.study-rooms-filter-options button{flex:1 0 auto;min-height:40px;padding:7px 11px}
 .study-rooms-room-card{align-items:stretch;flex-direction:column;gap:14px;padding:15px}.study-rooms-room-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));min-width:0}
 .study-rooms-room-actions .study-rooms-primary{grid-column:1/-1}.study-rooms-recordings-section{padding:14px}.study-rooms-recordings-grid{grid-template-columns:minmax(0,1fr)}
 .study-rooms-recording-card{align-items:flex-start;flex-wrap:wrap}.study-rooms-recording-card-copy{flex-basis:calc(100% - 58px)}
 .study-rooms-recording-card-actions{display:flex;flex-wrap:wrap;gap:7px;margin-left:54px}.study-rooms-recording-card-watch{margin:0}
 .study-rooms-bottom-dock{gap:10px}.study-rooms-bottom-dock-info{gap:7px}.study-rooms-bottom-dock-actions .study-rooms-dock-button{min-width:115px}
}
@media(max-width:420px){.study-rooms-stat-row>div{justify-items:start}.study-rooms-hero-actions .study-rooms-quiet-link{font-size:11px}
 .study-rooms-room-actions{grid-template-columns:1fr}.study-rooms-room-actions .study-rooms-primary{grid-column:auto}}
@media(prefers-reduced-motion:reduce){.study-rooms-workspace *{scroll-behavior:auto!important;transition:none!important;animation:none!important}}
html[data-theme="dark"] .study-rooms-hero{background:linear-gradient(130deg,#1c2d43 0%,#17283e 100%);border-color:#334960;color:#e8f0fa}
html[data-theme="dark"] .study-rooms-hero .study-rooms-eyebrow{color:#a9bdd4}html[data-theme="dark"] .study-rooms-hero h1{color:#f0f5fb}
html[data-theme="dark"] .study-rooms-hero p{color:#c1d0e0}
html[data-theme="dark"] .study-rooms-stat-row>div,html[data-theme="dark"] .study-rooms-room-card,html[data-theme="dark"] .study-rooms-recordings-section,html[data-theme="dark"] .study-rooms-recording-card{background:#162941;border-color:#30455f;color:#e5edf8}
html[data-theme="dark"] .study-rooms-section-heading h2,html[data-theme="dark"] .study-rooms-room-card h3,html[data-theme="dark"] .study-rooms-recording-card-copy strong{color:#e6eef8}
html[data-theme="dark"] .study-rooms-section-heading p,html[data-theme="dark"] .study-rooms-room-card p,html[data-theme="dark"] .study-rooms-room-meta,html[data-theme="dark"] .study-rooms-recording-card-copy small{color:#a9bad0}
html[data-theme="dark"] .study-rooms-search,html[data-theme="dark"] .study-rooms-search input{background:#172b43;color:#e6eef8;border-color:#344a65}
html[data-theme="dark"] .study-rooms-filter-options{background:#14243a;border-color:#344a65}html[data-theme="dark"] .study-rooms-filter-options button{color:#b8c8da}
html[data-theme="dark"] .study-rooms-filter-options button.is-active{background:#29415e;color:#fff}
html[data-theme="dark"] .study-rooms-quiet-link{color:#d7e6f7}html[data-theme="dark"] .study-rooms-quiet-link:hover{background:#263c55}
html[data-theme="dark"] .study-rooms-primary{background:#d8e5f4;border-color:#d8e5f4;color:#102d5a}
