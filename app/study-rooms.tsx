"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { authoriseGoogleDrive, loadGoogleIdentityServices } from "../components/google-drive-auth";
import "./study-rooms.css";
import { FloatingControlDock, GreenRoomLobby, MeetingDataSaverToggle, MeetingStatusPill, MobileBottomSheet, StageCanvas, useMeetingControlAutoHide, useMeetingKeyboardShortcuts } from "../components/meeting-experience/meeting-primitives";
import "../components/meeting-experience/meeting-primitives.css";

type RoomRecordingSegment = {
  recordingId: string;
  segmentNumber: number;
  status: string;
  fileName: string;
  durationSeconds: number | null;
  watchUrl: string;
  downloadUrl: string;
  expiresAt: number | null;
  driveCopyStatus?: string;
  driveCopyUrl?: string;
  driveCopyError?: string;
  hostDriveStatus?: string;
  hostDriveUrl?: string;
  hostDriveError?: string;
};
type PlaybackSegment = { url: string; downloadUrl: string; label: string };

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
  recording_segments?: RoomRecordingSegment[];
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
  hostDriveSaved: boolean;
  hostDriveStatus: string;
  hostDriveUrl: string;
  hostDriveError: string;
  error: string;
  completedAt: number | null;
  segments: RoomRecordingSegment[];
};

type RealtimeKitStore = {
  get: (key: string) => { raised?: boolean; raisedOn?: number; text?: string; updatedAt?: number; updatedBy?: string } | string | undefined;
  getAll: () => Record<string, { raised?: boolean; raisedOn?: number } | undefined>;
  set: (key: string, value: unknown, broadcast?: boolean, notify?: boolean) => void;
  subscribe: (key: string, callback: () => void) => void;
  unsubscribe: (key: string, callback: () => void) => void;
};
type RealtimeKitParticipant = { id: string; name?: string; userId?: string; screenShareEnabled?: boolean };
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
    audioEnabled?: boolean;
    videoEnabled?: boolean;
    screenShareEnabled?: boolean;
    enableAudio?: () => Promise<unknown> | unknown;
    disableAudio?: () => Promise<unknown> | unknown;
    enableVideo?: () => Promise<unknown> | unknown;
    disableVideo?: () => Promise<unknown> | unknown;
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
    on?: (event: "roomJoined" | "roomLeft" | "screenShareUpdate", handler: (payload?: { state?: string; screenShareEnabled?: boolean }) => void) => void;
    off?: (event: "roomJoined" | "roomLeft" | "screenShareUpdate", handler: (payload?: { state?: string; screenShareEnabled?: boolean }) => void) => void;
  };
  stores?: {
    create?: (name: string) => Promise<unknown>;
    stores?: { get: (name: string) => RealtimeKitStore | undefined };
  };
  participants?: {
    setViewMode?: (mode: "ACTIVE_GRID" | "MANUAL" | "PAGINATED") => Promise<unknown> | unknown;
    subscribe?: (participantIds: string[], tracks: string[]) => Promise<unknown> | unknown;
    unsubscribe?: (participantIds: string[], tracks: string[]) => Promise<unknown> | unknown;
    toArray?: () => RealtimeKitParticipant[];
    on?: {
      (event: "participantJoined" | "participantLeft", handler: (participant: RealtimeKitParticipant) => void): void;
      (event: "broadcastedMessage", handler: (message: { type?: string; payload?: { emoji?: string; peerId?: string } }) => void): void;
    };
    off?: {
      (event: "participantJoined" | "participantLeft", handler: (participant: RealtimeKitParticipant) => void): void;
      (event: "broadcastedMessage", handler: (message: { type?: string; payload?: { emoji?: string; peerId?: string } }) => void): void;
    };
    joined?: {
      get: (id: string) => RealtimeKitParticipant | undefined;
      toArray?: () => RealtimeKitParticipant[];
      on?: (event: "participantJoined" | "participantLeft" | "screenShareUpdate", handler: (participant?: RealtimeKitParticipant) => void) => void;
      off?: (event: "participantJoined" | "participantLeft" | "screenShareUpdate", handler: (participant?: RealtimeKitParticipant) => void) => void;
    };
    broadcastMessage?: (type: string, payload: unknown) => void;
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

function loadUiModule(url: string, timeoutMs = 32_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const id = "clerkme-realtimekit-ui-module-v" + REALTIMEKIT_WEB_VERSION;
    document.getElementById(id)?.remove();
    const script = document.createElement("script");
    script.id = id;
    script.type = "module";
    script.textContent = [
      'import { defineCustomElements } from ' + JSON.stringify(url) + ';',
      "await Promise.resolve(defineCustomElements());"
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
    const onError = () => finish(new Error("The meeting interface could not be loaded."));
    const timeout = window.setTimeout(
      () => finish(new Error("The meeting interface did not finish loading.")),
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
    "rtk-settings-toggle", "rtk-pip-toggle", "rtk-mute-all-button"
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
        "A required meeting control did not register."
      )));
      if (requiredComponents.every(tag => Boolean(customElements.get(tag)))) return;
    } catch (error) {
      lastError = error;
      document.getElementById("clerkme-realtimekit-ui-module-v" + REALTIMEKIT_WEB_VERSION)?.remove();
      if (requiredComponents.every(tag => Boolean(customElements.get(tag)))) return;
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
  const [driveConnected, setDriveConnected] = useState(false);
  const [driveEmail, setDriveEmail] = useState("");
  const [driveClientId, setDriveClientId] = useState("");
  const [driveAccountEmail, setDriveAccountEmail] = useState("");
  const [driveAuthReady, setDriveAuthReady] = useState(false);
  const [driveLoading, setDriveLoading] = useState(false);
  const [recordingBusy, setRecordingBusy] = useState(false);
  const [driveCopyBusyId, setDriveCopyBusyId] = useState("");
  const automaticRecordingPromptedRoomRef = useRef("");
  const [roomRecording, setRoomRecording] = useState<StudyRoomRecording>({
    status: "not_recorded", fileName: "", watchUrl: "", downloadUrl: "", expiresAt: null,
    driveCopyStatus: "not_requested", driveCopyUrl: "", driveCopyError: "",
    hostDriveSaved: false, hostDriveStatus: "not_connected", hostDriveUrl: "", hostDriveError: "",
    error: "", completedAt: null, segments: []
  });
  const [recordingPlayback, setRecordingPlayback] = useState<{ title: string; segments: PlaybackSegment[]; index: number } | null>(null);
  const playbackHistoryRef = useRef(false);
  const roomNavigationRef = useRef(false);
  const openRecordingPlayback = useCallback((details: { title: string; segments: PlaybackSegment[] }) => {
    const readySegments = details.segments.filter(segment => Boolean(segment.url));
    if (!readySegments.length) return;
    if (!playbackHistoryRef.current) {
      const currentState = window.history.state && typeof window.history.state === "object" ? window.history.state : {};
      window.history.pushState({ ...currentState, clerkmeStudyRoomPlayer: true }, "", window.location.href);
      playbackHistoryRef.current = true;
    }
    setRecordingPlayback({ title: details.title, segments: readySegments, index: 0 });
  }, []);
  const closeRecordingPlayback = useCallback(() => {
    if (playbackHistoryRef.current && window.history.state?.clerkmeStudyRoomPlayer) {
      window.history.back();
    } else {
      playbackHistoryRef.current = false;
      setRecordingPlayback(null);
    }
  }, []);
  useEffect(() => {
    if (!recordingPlayback) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onPopState = () => {
      if (window.history.state?.clerkmeStudyRoomPlayer) return;
      playbackHistoryRef.current = false;
      setRecordingPlayback(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeRecordingPlayback();
    };
    window.addEventListener("popstate", onPopState);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [recordingPlayback, closeRecordingPlayback]);

  const [activeRoomId, setActiveRoomId] = useState("");
  const [joinSession, setJoinSession] = useState<JoinSession | null>(null);
  const [roomSearch, setRoomSearch] = useState("");
  const [roomStatusFilter, setRoomStatusFilter] = useState<"all" | "live" | "scheduled">("all");
  const [selectedPastRoomId, setSelectedPastRoomId] = useState("");
  const [clockNow, setClockNow] = useState(() => Math.floor(Date.now() / 1000));
  const [meetingLoading, setMeetingLoading] = useState(false);
  const [meetingMinimized, setMeetingMinimized] = useState(false);
  const wasWorkspaceActiveRef = useRef(isActive);
  const [meetingRetry, setMeetingRetry] = useState(0);
  const [meetingConnectionState, setMeetingConnectionState] = useState<"loading" | "setup" | "joined" | "waiting" | "disconnected" | "ended" | "error">("loading");
  const [dataSaverEnabled, setDataSaverEnabled] = useState(false);
  const [mobileCollaborationOpen, setMobileCollaborationOpen] = useState(false);
  const [screenShareActive, setScreenShareActive] = useState(false);
  const [sharedRoomNotes, setSharedRoomNotes] = useState("");
  const [sharedNotesStatus, setSharedNotesStatus] = useState("Connecting to shared notes…");
  const [sharedNotesSaving, setSharedNotesSaving] = useState(false);
  const sharedNotesStoreRef = useRef<RealtimeKitStore | null>(null);
  const sharedNotesDirtyRef = useRef(false);
  const pushToTalkWasMutedRef = useRef(false);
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
  const meetingMountRef = useRef<HTMLElement>(null);
  const meetingFrameRef = useRef<HTMLDivElement>(null);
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


  const toggleStudyRoomMicrophone = () => {
    const self = meetingInstanceRef.current?.self;
    if (!self) return;
    void Promise.resolve(self.audioEnabled === false ? self.enableAudio?.() : self.disableAudio?.()).catch(error => {
      console.warn("[ClerkME Study Rooms] Microphone shortcut failed.", error);
    });
  };
  const toggleStudyRoomCamera = () => {
    const self = meetingInstanceRef.current?.self;
    if (!self) return;
    void Promise.resolve(self.videoEnabled === false ? self.enableVideo?.() : self.disableVideo?.()).catch(error => {
      console.warn("[ClerkME Study Rooms] Camera shortcut failed.", error);
    });
  };
  const startStudyRoomPushToTalk = () => {
    const self = meetingInstanceRef.current?.self;
    if (!self || self.audioEnabled !== false) return;
    pushToTalkWasMutedRef.current = true;
    void Promise.resolve(self.enableAudio?.()).catch(error => {
      pushToTalkWasMutedRef.current = false;
      console.warn("[ClerkME Study Rooms] Push-to-talk could not enable audio.", error);
    });
  };
  const stopStudyRoomPushToTalk = () => {
    if (!pushToTalkWasMutedRef.current) return;
    pushToTalkWasMutedRef.current = false;
    void Promise.resolve(meetingInstanceRef.current?.self?.disableAudio?.()).catch(error => {
      console.warn("[ClerkME Study Rooms] Push-to-talk could not restore mute.", error);
    });
  };
  useMeetingKeyboardShortcuts(Boolean(joinSession && meetingConnectionState === "joined"), {
    onMuteToggle: toggleStudyRoomMicrophone,
    onCameraToggle: toggleStudyRoomCamera,
    onRaiseHand: () => meetingMountRef.current?.querySelector<HTMLButtonElement>('[aria-label="Raise your hand"], [aria-label="Lower your hand"]')?.click(),
    onChatToggle: () => meetingMountRef.current?.querySelector<HTMLElement>('[data-study-control="chat"] rtk-chat-toggle')?.click(),
    onPushToTalkStart: startStudyRoomPushToTalk,
    onPushToTalkEnd: stopStudyRoomPushToTalk
  });

  const updateStudyRoomDataSaver = async (enabled: boolean) => {
    const participants = meetingInstanceRef.current?.participants;
    if (!participants?.setViewMode) {
      setMeetingError("Audio + Slides Only is not available in this RealtimeKit session.");
      return;
    }
    try {
      if (enabled) {
        await Promise.resolve(participants.setViewMode("MANUAL"));
        const ids = (participants.joined?.toArray?.() || [])
          .map(item => item.id)
          .filter((id): id is string => Boolean(id) && id !== meetingInstanceRef.current?.self?.id);
        if (ids.length) {
          await Promise.resolve(participants.subscribe?.(ids, ["audio", "screenshareAudio", "screenshareVideo"]));
          await Promise.resolve(participants.unsubscribe?.(ids, ["video"]));
        }
      } else {
        await Promise.resolve(participants.setViewMode("ACTIVE_GRID"));
      }
      setDataSaverEnabled(enabled);
    } catch (error) {
      console.warn("[ClerkME Study Rooms] Data Saver mode could not be changed.", error);
      setMeetingError("ClerkME could not change the incoming video subscriptions. Your current audio and video settings are unchanged.");
    }
  };

  useEffect(() => {
    if (!dataSaverEnabled || meetingConnectionState !== "joined") return;
    const participants = meetingInstanceRef.current?.participants;
    const joined = participants?.joined;
    if (!joined?.on || !participants?.subscribe || !participants?.unsubscribe) return;
    const onParticipantJoined = (participant?: RealtimeKitParticipant) => {
      const id = participant?.id;
      if (!id || id === meetingInstanceRef.current?.self?.id) return;
      void Promise.resolve(participants.subscribe?.([id], ["audio", "screenshareAudio", "screenshareVideo"]))
        .then(() => participants.unsubscribe?.([id], ["video"]))
        .catch(error => console.warn("[ClerkME Study Rooms] New participant Data Saver subscription failed.", error));
    };
    joined.on("participantJoined", onParticipantJoined);
    return () => joined.off?.("participantJoined", onParticipantJoined);
  }, [dataSaverEnabled, meetingConnectionState]);

  const { controlsHidden: studyRoomControlsHidden } = useMeetingControlAutoHide(
    screenShareActive && meetingConnectionState === "joined",
    meetingFrameRef,
    4_000
  );

  useEffect(() => {
    if (meetingConnectionState !== "joined") {
      setScreenShareActive(false);
      return;
    }
    const activeMeeting = meetingInstanceRef.current;
    if (!activeMeeting?.self) return;
    const joined = activeMeeting.participants?.joined;
    const refreshScreenShareState = () => {
      setScreenShareActive(Boolean(
        activeMeeting.self?.screenShareEnabled
        || joined?.toArray?.().some(participant => Boolean(participant.screenShareEnabled))
      ));
    };
    const onShareUpdate = () => refreshScreenShareState();
    const onParticipantChange = () => refreshScreenShareState();
    activeMeeting.self.on?.("screenShareUpdate", onShareUpdate);
    joined?.on?.("screenShareUpdate", onShareUpdate);
    joined?.on?.("participantJoined", onParticipantChange);
    joined?.on?.("participantLeft", onParticipantChange);
    refreshScreenShareState();
    return () => {
      activeMeeting.self?.off?.("screenShareUpdate", onShareUpdate);
      joined?.off?.("screenShareUpdate", onShareUpdate);
      joined?.off?.("participantJoined", onParticipantChange);
      joined?.off?.("participantLeft", onParticipantChange);
    };
  }, [meetingConnectionState, activeRoomId]);

  useEffect(() => {
    if (!activeRoomId || meetingConnectionState !== "joined") {
      sharedNotesStoreRef.current = null;
      setSharedNotesStatus("Join the room to share session notes.");
      return;
    }
    let active = true;
    let notesStore: RealtimeKitStore | null = null;
    const syncSharedNotes = () => {
      const stored = notesStore?.get("notes");
      if (!stored || typeof stored !== "object") return;
      const value = stored as { text?: unknown; updatedBy?: unknown };
      if (typeof value.text !== "string") return;
      if (!sharedNotesDirtyRef.current) {
        setSharedRoomNotes(value.text);
        setSharedNotesStatus(typeof value.updatedBy === "string" && value.updatedBy
          ? "Last shared by " + value.updatedBy
          : "Shared with the room");
      } else {
        setSharedNotesStatus("New shared notes arrived. Save your draft to replace them.");
      }
    };
    const initialiseSharedNotes = async () => {
      try {
        const meeting = meetingInstanceRef.current;
        if (!meeting?.stores?.create || !meeting.stores.stores) {
          throw new Error("Shared notes are not available in this room session.");
        }
        await meeting.stores.create("clerkmeStudyRoomNotes");
        if (!active) return;
        notesStore = meeting.stores.stores.get("clerkmeStudyRoomNotes") || null;
        if (!notesStore) throw new Error("The shared notes channel could not be opened.");
        sharedNotesStoreRef.current = notesStore;
        notesStore.subscribe("notes", syncSharedNotes);
        syncSharedNotes();
        setSharedNotesStatus("Shared notes are ready for everyone in the room.");
      } catch (error) {
        if (active) setSharedNotesStatus(error instanceof Error ? error.message : "Shared notes are unavailable right now.");
      }
    };
    void initialiseSharedNotes();
    return () => {
      active = false;
      if (notesStore) notesStore.unsubscribe("notes", syncSharedNotes);
      if (sharedNotesStoreRef.current === notesStore) sharedNotesStoreRef.current = null;
      sharedNotesDirtyRef.current = false;
    };
  }, [activeRoomId, meetingConnectionState]);

  const saveSharedRoomNotes = async () => {
    const notesStore = sharedNotesStoreRef.current;
    if (!notesStore || sharedNotesSaving || !activeRoomId || meetingConnectionState !== "joined") return;
    setSharedNotesSaving(true);
    try {
      await Promise.resolve(notesStore.set("notes", {
        text: sharedRoomNotes.slice(0, 12000),
        updatedAt: Date.now(),
        updatedBy: userName.trim() || "ClerkME participant"
      }, true, true));
      sharedNotesDirtyRef.current = false;
      setSharedNotesStatus("Shared with everyone in this room.");
    } catch (error) {
      setSharedNotesStatus(error instanceof Error ? error.message : "The notes could not be shared. Try again.");
    } finally {
      setSharedNotesSaving(false);
    }
  };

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
      // A temporary status request failure is not proof that the saved
      // server-side refresh-token connection has been revoked.
      // Recording delivery checks the server connection before asking Google
      // for any new authorisation, so keep the last known connected state.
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
      const segments: RoomRecordingSegment[] = Array.isArray(recording.segments)
        ? recording.segments.map((segment: Record<string, unknown>) => ({
          recordingId: String(segment.recordingId || ""),
          segmentNumber: Number(segment.segmentNumber || 0),
          status: String(segment.status || "uploading"),
          fileName: String(segment.fileName || ""),
          durationSeconds: Number(segment.durationSeconds) || null,
          watchUrl: String(segment.watchUrl || ""),
          downloadUrl: String(segment.downloadUrl || ""),
          expiresAt: Number(segment.expiresAt) || null,
          driveCopyStatus: String(segment.driveCopyStatus || "not_requested"),
          driveCopyUrl: String(segment.driveCopyUrl || ""),
          driveCopyError: String(segment.driveCopyError || ""),
          hostDriveStatus: String(segment.hostDriveStatus || "not_connected"),
          hostDriveUrl: String(segment.hostDriveUrl || ""),
          hostDriveError: String(segment.hostDriveError || "")
        })) : [];
      setRoomRecording({
        status: typeof recording.status === "string" ? recording.status : "not_recorded",
        fileName: typeof recording.fileName === "string" ? recording.fileName : "",
        watchUrl: typeof recording.watchUrl === "string" ? recording.watchUrl : "",
        downloadUrl: typeof recording.downloadUrl === "string" ? recording.downloadUrl : "",
        expiresAt: typeof recording.expiresAt === "number" ? recording.expiresAt : null,
        driveCopyStatus: typeof recording.driveCopyStatus === "string" ? recording.driveCopyStatus : "not_requested",
        driveCopyUrl: typeof recording.driveCopyUrl === "string" ? recording.driveCopyUrl : "",
        driveCopyError: typeof recording.driveCopyError === "string" ? recording.driveCopyError : "",
        hostDriveSaved: Boolean(recording.hostDriveSaved),
        hostDriveStatus: typeof recording.hostDriveStatus === "string" ? recording.hostDriveStatus : "not_connected",
        hostDriveUrl: typeof recording.hostDriveUrl === "string" ? recording.hostDriveUrl : "",
        hostDriveError: typeof recording.hostDriveError === "string" ? recording.hostDriveError : "",
        error: typeof recording.error === "string" ? recording.error : "",
        completedAt: typeof recording.completedAt === "number" ? recording.completedAt : null,
        segments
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
      setRoomRecording({ status: "not_recorded", fileName: "", watchUrl: "", downloadUrl: "", expiresAt: null, driveCopyStatus: "not_requested", driveCopyUrl: "", driveCopyError: "", hostDriveSaved: false, hostDriveStatus: "not_connected", hostDriveUrl: "", hostDriveError: "", error: "", completedAt: null, segments: [] });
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

  const connectHostGoogleDrive = async () => {
    if (joinSession?.role !== "host") return;
    setDriveLoading(true);
    try {
      const authorisation = beginGoogleDriveAuthorisation();
      if (authorisation) {
        const connected = await authorisation;
        setDriveConnected(true);
        setDriveEmail(connected.email);
      }
      await refreshDriveStatus();
      setNotice("The host's Google Drive is connected. New recordings will be copied there automatically; participants can watch in ClerkMe.");
    } catch (error) {
      setMeetingError(error instanceof Error ? error.message : "The host's Google Drive could not be connected.");
    } finally {
      setDriveLoading(false);
    }
  };

  const saveRoomRecordingToDrive = async (roomId: string) => {
    if (!roomId || driveCopyBusyId) return;
    setDriveCopyBusyId(roomId);
    try {
      // Ask ClerkMe's server first. The browser's cached status can be stale
      // after a transient network failure; a valid encrypted refresh token
      // should be reused without opening another Google sign-in popup.
      const response = await fetchWithTimeout("/api/study-rooms/" + encodeURIComponent(roomId) + "/recording", {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({ action: "save-to-drive" })
      }, 20_000);
      const data = await response.json().catch(() => ({}));
      if (data.code === "DRIVE_NOT_CONNECTED") {
        setDriveConnected(false);
        throw new Error("This ClerkMe account needs a valid Google Drive connection. Use Connect Drive once in the room storage panel, then retry. If the connection was recently approved, refresh the Drive status first.");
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

  const setStudyRoomRecording = async (action: "start" | "stop", automatic = false) => {
    if (!activeRoomId || joinSession?.role !== "host" || recordingBusy) return;
    if (action === "start" && !window.confirm(
      automatic
        ? "ClerkMe records this Study Room in 10-minute parts. When each part is finalised, ClerkMe's servers copy it to private storage and start the next part automatically while the meeting is live. This does not rely on the host keeping their phone or network connected. If the host's Google Drive is connected, each saved part is also queued there. Everyone in the room will see the recording indicator. Please confirm all attendees have been informed and agree. Start automatic recording now?"
        : "Start recording this Study Room in automatically saved 10-minute parts? Please confirm that everyone has been informed and had the opportunity to object. Each completed part is copied to ClerkMe's private storage by its servers, and a connected host Google Drive receives permanent copies automatically. Students can watch the saved parts in order in ClerkMe without connecting Google Drive."
    )) {
      if (automatic) setNotice("Automatic recording was not started. The host can start it at any time using the recording control.");
      return;
    }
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
        ? automatic
          ? "Automatic recording has started. ClerkMe will save completed 10-minute parts to private storage while the meeting continues."
          : "Study Room recording has started. Completed parts will be saved automatically while the meeting continues."
        : "Recording stopped. ClerkMe is finalising the last part. Earlier parts have already been saved independently.");
    } catch (error) {
      setMeetingError(error instanceof Error ? error.message : "The Study Room recording action could not be completed.");
    } finally {
      setRecordingBusy(false);
    }
  };

  const ensureAutomaticStudyRoomRecording = async () => {
    const roomId = activeRoomId;
    if (!roomId || joinSession?.role !== "host" || automaticRecordingPromptedRoomRef.current === roomId) return;
    automaticRecordingPromptedRoomRef.current = roomId;
    // Avoid asking again when the host reconnects to a room that is already
    // recording or whose recording is being uploaded.
    try {
      const statusResponse = await fetchWithTimeout("/api/study-rooms/" + encodeURIComponent(roomId) + "/recording", {
        credentials: "same-origin", cache: "no-store", headers: { "Accept": "application/json" }
      }, 10_000);
      const statusData = await statusResponse.json().catch(() => ({}));
      const status = String(statusData?.recording?.status || "");
      if (statusResponse.ok && ["recording", "paused", "uploading", "sharing"].includes(status)) {
        await refreshStudyRoomRecording(roomId);
        return;
      }
    } catch {
      // Starting is idempotent on the server; a status read failure must not
      // prevent the host from beginning the automatic recording workflow.
    }
    await setStudyRoomRecording("start", true);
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
      const portraitPhone = window.matchMedia("(max-width: 850px) and (orientation: portrait)").matches;
      const autoPortrait = portraitPhone || (bounds.height > bounds.width * 0.96 && bounds.width <= 900);
      const portrait = videoLayoutMode === "portrait" || (videoLayoutMode === "auto" && autoPortrait);
      // Use a portrait tile on phones even when the fixed meeting chrome takes
      // a little height from the stage. This prevents a shallow landscape tile
      // from dominating the available space on a portrait handset.
      const visibleTiles = Math.max(1, participantGridElement.querySelectorAll("rtk-participant-tile").length || participantGridElement.children.length);
      const portraitTileRatio = visibleTiles <= 2 ? "4:3" : "1:1";
      participantGridElement.aspectRatio = portrait ? portraitTileRatio : "16:9";
      participantGridElement.gridSize = { spotlight: "lg", mixed: "lg" };
      participantGridElement.size = "xl";
      participantGridElement.gap = portrait ? 6 : 10;
    };
    let videoBackgroundTransformer: RealtimeKitVideoBackgroundProcessor | null = null;
    let videoBackgroundTransformerPromise: Promise<RealtimeKitVideoBackgroundProcessor> | null = null;
    let uploadedBackgroundObjectUrl: string | null = null;
    let pendingClientError = "";
    let clientErrorHandler: ((event: Event) => void) | null = null;
    let extrasCleanup: (() => void) | null = null;
    let moreMenuCleanup: (() => void) | null = null;
    let fullscreenCleanup: (() => void) | null = null;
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
      automaticRecordingPromptedRoomRef.current = "";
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
      const ensureSetupBackButton = () => {
        if (!meetingContent) return;
        let backButton = meetingContent.querySelector(".study-rooms-setup-back-button") as HTMLButtonElement | null;
        if (!backButton) {
          backButton = document.createElement("button");
          backButton.type = "button";
          backButton.className = "study-rooms-setup-back-button";
          backButton.textContent = "← Back to rooms";
          backButton.addEventListener("click", () => {
            if (roomNavigationRef.current && window.history.state?.clerkmeStudyRoomId) window.history.back();
            else void Promise.resolve(meeting?.leave?.()).catch(() => undefined).finally(() => leaveToWorkspace());
          });
          meetingContent.prepend(backButton);
        }
      };

      // Do not mark the setup screen as rendered until the meeting exists.
      // Previously this ran during DOM construction while the meeting was null.
      // That left an unbound setup component and later state updates skipped
      // the code that should have supplied the real meeting instance.
      if (!meetingContent || !meeting) return;
      ensureSetupBackButton();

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
      const waitingScreen = document.createElement("rtk-waiting-screen");
      const backButton = document.createElement("button");
      backButton.type = "button";
      backButton.className = "study-rooms-setup-back-button";
      backButton.textContent = "← Back to rooms";
      backButton.addEventListener("click", () => {
        if (roomNavigationRef.current && window.history.state?.clerkmeStudyRoomId) window.history.back();
        else void Promise.resolve(meeting?.leave?.()).catch(() => undefined).finally(() => leaveToWorkspace());
      });
      meetingContent.replaceChildren(backButton, waitingScreen);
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
          const isHandRaised = () => {
            const value = handStore?.get(meeting?.self?.id || "");
            return Boolean(value && typeof value === "object" && value.raised);
          };
          const updateHandButton = () => {
            const raised = isHandRaised();
            if (!handButton) return;
            handButton.textContent = raised ? "✋ Lower hand" : "✋ Raise hand";
            handButton.classList.toggle("is-active", raised);
            handButton.setAttribute("aria-pressed", String(raised));
            handButton.setAttribute("aria-label", raised ? "Lower your hand" : "Raise your hand");
            handButton.title = raised ? "Lower your hand" : "Raise your hand";
          };
          handButton.addEventListener("click", () => {
            const selfId = meeting?.self?.id || "";
            const value = handStore?.get(selfId);
            const raised = Boolean(value && typeof value === "object" && value.raised);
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
            '<img class="study-rooms-rtk-room-logo" src="/clerkme-mark-navy.svg" alt="ClerkMe"/>',
            '<span>CLERKME STUDY ROOM</span>',
            '<strong data-room-title></strong>',
          '</div>',
          '<span class="study-rooms-rtk-live-indicator"><i aria-hidden="true"></i> LIVE SESSION</span>',
          '<div class="study-rooms-rtk-view-actions" aria-label="Meeting window controls">',
            '<button type="button" id="clerkme-back-to-rooms" class="study-rooms-back-button" title="Leave this room and return to the room list" aria-label="Back to rooms">← <span>Back to rooms</span></button>',
            '<button type="button" id="clerkme-rtk-fullscreen" class="study-rooms-fullscreen-button" title="Expand meeting" aria-label="Enter full screen"><span aria-hidden="true">⛶</span><span>Full screen</span></button>',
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
            '<div class="study-rooms-rtk-control-item" data-study-control="share"><rtk-screen-share-toggle title="Share screen" aria-label="Share screen"></rtk-screen-share-toggle><span>Share</span></div>',
          '</div>',
          '<div class="study-rooms-rtk-control-group study-rooms-rtk-control-main">',
            '<div class="study-rooms-rtk-control-item" data-study-control="mic"><rtk-mic-toggle title="Microphone" aria-label="Microphone"></rtk-mic-toggle><span>Mic</span></div>',
            '<div class="study-rooms-rtk-control-item" data-study-control="camera"><rtk-camera-toggle title="Camera" aria-label="Camera"></rtk-camera-toggle><span>Camera</span></div>',
            '<button type="button" id="clerkme-more-toggle" class="study-rooms-more-trigger" aria-label="More meeting options" aria-haspopup="dialog" aria-expanded="false">',
              '<span class="study-rooms-more-trigger-icon" aria-hidden="true">•••</span><span>More</span>',
            '</button>',
            '<div id="clerkme-more-menu" class="study-rooms-rtk-more-menu" role="dialog" aria-label="More meeting options" hidden></div>',

          '</div>',
          '<div class="study-rooms-rtk-control-group study-rooms-rtk-control-right">',
            '<div class="study-rooms-rtk-control-item" data-study-control="chat"><rtk-chat-toggle title="Messages" aria-label="Messages"></rtk-chat-toggle><span>Chat</span></div>',
            '<div class="study-rooms-rtk-control-item" data-study-control="polls"><rtk-polls-toggle title="Polls" aria-label="Polls"></rtk-polls-toggle><span>Polls</span></div>',
            '<div class="study-rooms-rtk-control-item" data-study-control="people"><rtk-participants-toggle title="Participants" aria-label="Participants"></rtk-participants-toggle><span>People</span></div>',
          '</div>',
        '</nav>'
      ].join("");
      const title = content.querySelector("[data-room-title]");
      if (title) title.textContent = joinSession.title;
      content.querySelector("#clerkme-back-to-rooms")?.addEventListener("click", () => {
        if (roomNavigationRef.current && window.history.state?.clerkmeStudyRoomId) {
          window.history.back();
        } else {
          void Promise.resolve(meeting?.leave?.()).catch(() => undefined).finally(() => leaveToWorkspace());
        }
      });
      const fullscreenButton = content.querySelector("#clerkme-rtk-fullscreen") as HTMLButtonElement | null;
      const fullscreenTarget = meetingMountRef.current?.closest(".study-rooms-live-shell") as HTMLElement | null;
      const syncFullscreenButton = () => {
        const expanded = Boolean(fullscreenTarget && document.fullscreenElement === fullscreenTarget);
        if (fullscreenButton) {
          fullscreenButton.setAttribute("aria-label", expanded ? "Exit full screen" : "Enter full screen");
          fullscreenButton.title = expanded ? "Exit full screen" : "Expand meeting";
          fullscreenButton.innerHTML = '<span aria-hidden="true">' + (expanded ? "⊡" : "⛶") + '</span><span>' + (expanded ? "Exit full screen" : "Full screen") + '</span>';
        }
      };
      const onFullscreenChange = () => syncFullscreenButton();
      const onFullscreenButtonClick = () => {
        if (!fullscreenTarget) return;
        if (document.fullscreenElement === fullscreenTarget) {
          void document.exitFullscreen().catch(() => setMeetingError("The meeting could not exit full screen. Press Escape to return."));
        } else if (fullscreenTarget.requestFullscreen) {
          void fullscreenTarget.requestFullscreen().catch(() => setMeetingError("Full screen is unavailable in this browser. Press Escape or use the browser's full-screen shortcut."));
        }
      };
      fullscreenButton?.addEventListener("click", onFullscreenButtonClick);
      document.addEventListener("fullscreenchange", onFullscreenChange);
      syncFullscreenButton();
      fullscreenCleanup = () => {
        document.removeEventListener("fullscreenchange", onFullscreenChange);
        fullscreenButton?.removeEventListener("click", onFullscreenButtonClick);
      };

      const moreMenu = content.querySelector(".study-rooms-rtk-more-menu") as HTMLDivElement | null;
      const moreButton = content.querySelector("#clerkme-more-toggle") as HTMLButtonElement | null;
      if (!moreMenu || !moreButton || !provider) {
        console.error("[ClerkME Study Rooms] More menu controls were not mounted.");
        setMeetingError("The meeting controls could not be loaded. Please leave and rejoin the room.");
        return;
      }
      const addMoreAction = (tag: string, label: string) => {
        if (!moreMenu) return;
        const item = document.createElement("div");
        item.className = "study-rooms-rtk-more-item";
        const action = document.createElement(tag);
        action.setAttribute("variant", "horizontal");
        action.setAttribute("aria-label", label);
        const caption = document.createElement("span");
        caption.textContent = label;
        item.append(action, caption);
        moreMenu.append(item);
      };
      addMoreAction("rtk-settings-toggle", "Settings");
      addMoreAction("rtk-pip-toggle", "Picture in picture");
      const mobileCollaborationAction = document.createElement("button");
      mobileCollaborationAction.type = "button";
      mobileCollaborationAction.className = "study-rooms-extra-button study-rooms-mobile-collaboration-trigger";
      mobileCollaborationAction.textContent = "▦ Open collaboration panel";
      mobileCollaborationAction.addEventListener("click", () => {
        setMobileCollaborationOpen(true);
        closeMoreMenu();
      });
      moreMenu.append(mobileCollaborationAction);

      if (joinSession.role === "host") {
        const hostToolsHeading = document.createElement("div");
        hostToolsHeading.className = "study-rooms-menu-section-label";
        hostToolsHeading.textContent = "HOST TOOLS";
        moreMenu.append(hostToolsHeading);

        const inviteAction = document.createElement("button");
        inviteAction.type = "button";
        inviteAction.className = "study-rooms-extra-button";
        inviteAction.textContent = "＋ Invite classmates";
        inviteAction.addEventListener("click", () => void createRoomInvite(activeRoomId, joinSession.title));
        moreMenu.append(inviteAction);

        const cohostAction = document.createElement("button");
        cohostAction.type = "button";
        cohostAction.className = "study-rooms-extra-button";
        cohostAction.textContent = "♙ Manage co-hosts";
        cohostAction.setAttribute("aria-expanded", String(cohostPanelOpen));
        cohostAction.addEventListener("click", () => {
          void toggleCohostPanel();
          closeMoreMenu();
        });
        moreMenu.append(cohostAction);
      }
      if (joinSession.role !== "participant") addMoreAction("rtk-mute-all-button", "Mute all participants");

      // Keep the full collaboration toolbar on desktop, then condense mobile
      // to audio, video, chat, More and Leave. Polls stay in More at all sizes.
      const responsiveControlMedia = window.matchMedia("(max-width: 850px)");
      const controlOrigins = new Map<HTMLElement, { parent: Node; nextSibling: Node | null }>();
      ['[data-study-control="share"]', '[data-study-control="polls"]', '[data-study-control="people"]'].forEach(selector => {
        const control = content.querySelector(selector) as HTMLElement | null;
        if (control?.parentNode) controlOrigins.set(control, { parent: control.parentNode, nextSibling: control.nextSibling });
      });
      const syncResponsiveControls = () => {
        const compact = responsiveControlMedia.matches;
        for (const [control, origin] of controlOrigins) {
          const moveToMore = compact || control.matches('[data-study-control="polls"]');
          if (moveToMore) {
            if (control.parentNode !== moreMenu) moreMenu.append(control);
          } else if (control.parentNode !== origin.parent) {
            const anchor = origin.nextSibling?.parentNode === origin.parent ? origin.nextSibling : null;
            origin.parent.insertBefore(control, anchor);
          }
        }
      };
      syncResponsiveControls();
      responsiveControlMedia.addEventListener("change", syncResponsiveControls);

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
        responsiveControlMedia.removeEventListener("change", syncResponsiveControls);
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
      // Full-screen mode is handled by ClerkME's own button so it can also
      // expose an explicit exit action and preserve the room controls.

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
          const safe = /RealtimeKit UI module|meeting interface|meeting control.*register|RealtimeKit Core asset/i.test(message)
            ? "The meeting controls are taking longer to load. Check your connection and reconnect to the room."
            : (message + (code ? " (code " + code + ")" : ""))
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
          if (joinSession.role === "host") void ensureAutomaticStudyRoomRecording();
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
          if (joinSession.role === "host") void ensureAutomaticStudyRoomRecording();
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
      try { fullscreenCleanup?.(); } catch {}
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

  const leaveRoom = useCallback(async () => {
    const activeMeeting = meetingInstanceRef.current;
    meetingInstanceRef.current = null;
    meetingElementRef.current = null;
    try { await activeMeeting?.leave?.(); } catch {}
    setCohostPanelOpen(false);
    setCohostMembers([]);
    setCohostNotice("");
    setJoinSession(null);
    setMeetingMinimized(false);
    setActiveRoomId("");
    void loadRooms();
  }, [loadRooms]);

  useEffect(() => {
    if (!joinSession || !activeRoomId) return;
    const currentState = window.history.state && typeof window.history.state === "object" ? window.history.state : {};
    window.history.pushState({ ...currentState, clerkmeStudyRoomId: activeRoomId }, "", window.location.href);
    roomNavigationRef.current = true;
    const onPopState = () => {
      if (window.history.state?.clerkmeStudyRoomId === activeRoomId) return;
      roomNavigationRef.current = false;
      void leaveRoom();
    };
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("popstate", onPopState);
      if (roomNavigationRef.current && window.history.state?.clerkmeStudyRoomId === activeRoomId) {
        const nextState = { ...(window.history.state || {}) };
        delete nextState.clerkmeStudyRoomId;
        window.history.replaceState(nextState, "", window.location.href);
      }
      roomNavigationRef.current = false;
    };
  }, [joinSession, activeRoomId, leaveRoom]);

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
  const selectedPastRoom = past.find(room => room.id === selectedPastRoomId) || past[0] || null;

  const openNativeStudyRoomTool = (tool: "chat" | "people" | "polls") => {
    const selector = tool === "chat"
      ? '[data-study-control="chat"] rtk-chat-toggle'
      : tool === "people"
        ? '[data-study-control="people"] rtk-participants-toggle'
        : '[data-study-control="polls"] rtk-polls-toggle';
    meetingMountRef.current?.querySelector<HTMLElement>(selector)?.click();
    setMobileCollaborationOpen(false);
  };

  const liveCount = rooms.filter(room => room.status === "live").length;
  const upcomingCount = rooms.filter(room => room.status === "scheduled" || room.status === "live").length;
  const hasRoomFilters = Boolean(searchTerm) || roomStatusFilter !== "all";

  return (
    <section className={"study-rooms-workspace" + (!isActive ? (meetingMinimized ? " is-detached" : " is-inactive") : "")}>
      {joinSession ? (
        <div className={"study-rooms-live-shell" + (meetingMinimized ? " is-minimized" : "") + (studyRoomControlsHidden ? " controls-hidden" : "")}>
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

          <div className="study-rooms-meeting-frame" ref={meetingFrameRef}>
            <GreenRoomLobby
              mode="study-room"
              preJoin={meetingConnectionState !== "joined"}
              title={joinSession.title}
              subtitle="Check your camera and microphone before joining your classmates."
              roleLabel={joinSession.role === "host" ? "Joining as Host" : "Joining as Participant"}
              status={meetingLoading ? "Preparing your devices…" : meetingConnectionState === "setup" ? "Ready to join" : "Connecting securely"}
            >
              <StageCanvas ref={meetingMountRef} className="study-rooms-meeting-mount" label="Study Room video stage" mode="study-room"/>
            </GreenRoomLobby>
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
              {roomRecording.status === "recording" && <MeetingStatusPill tone="live" pulse>Recording • Auto-saving</MeetingStatusPill>}
              {roomRecording.status === "paused" && <MeetingStatusPill tone="warning">Recording paused</MeetingStatusPill>}
              {(roomRecording.status === "uploading" || roomRecording.status === "sharing") && <MeetingStatusPill tone="info" pulse>{roomRecording.status === "uploading" ? "Saving recording parts…" : "Preparing access…"}</MeetingStatusPill>}
              {(meetingConnectionState === "disconnected" || meetingConnectionState === "error") && <MeetingStatusPill tone="warning" pulse>Reconnecting… Your saved segments are safe in the cloud</MeetingStatusPill>}
               {roomRecording.segments.some(segment => ["uploading", "retry"].includes(segment.status)) && <span className="study-rooms-recording-pending" role="status">Saving {roomRecording.segments.filter(segment => ["uploading", "retry"].includes(segment.status)).length} part(s)…</span>}
               {roomRecording.segments.some(segment => segment.status === "ready") && <span className="study-rooms-recording-pending" role="status">{roomRecording.segments.filter(segment => segment.status === "ready").length} part(s) safely saved</span>}
               {roomRecording.status === "ready" && !roomRecording.watchUrl && roomRecording.segments.length === 0 && <span className="study-rooms-recording-pending" role="status">Recording saved · access pending</span>}
              {roomRecording.status === "error" && joinSession.role === "host" && <span className="study-rooms-recording-pending" role="status">Recording needs attention</span>}
              <span className="study-rooms-dock-safety">Use fictional cases only — never share identifiable patient information.</span>
            </div>
            {joinSession.role === "host" && <details className="study-rooms-host-drive-panel" aria-label="Host recording storage">
              <summary className="study-rooms-host-drive-summary">
                <span>Google Drive</span>
                <strong>{driveLoading ? "Checking…" : driveConnected ? "Connected" : "Not connected · connect once"}</strong>
                <span className="study-rooms-host-drive-chevron" aria-hidden="true">⌄</span>
              </summary>
              <div className="study-rooms-host-drive-copy">
                <span>HOST RECORDING STORAGE</span>
                <strong>{driveLoading ? "Checking Google Drive…" : driveConnected ? "Host Google Drive connected" : "Connect the host's Google Drive"}</strong>
                <small>{driveConnected ? "Connected as " + (driveEmail || "your Google account") + ". ClerkMe copies every completed segment to this Drive automatically without asking you to sign in again." : "Connect once to keep permanent copies of completed recording parts in your Drive. ClerkMe's private storage does not depend on the host's phone connection."}</small>
                {roomRecording.hostDriveError && <small className="study-rooms-host-drive-error">{roomRecording.hostDriveError}</small>}
              </div>
              <div className="study-rooms-host-drive-actions">
                <span className={"study-rooms-host-drive-status" + (roomRecording.hostDriveSaved ? " is-saved" : "")}>{roomRecording.hostDriveSaved ? "Permanent copy saved" : ["queued", "processing", "retry"].includes(roomRecording.hostDriveStatus) ? "Copy " + roomRecording.hostDriveStatus : "Temporary ClerkMe copy"}</span>
                <button type="button" className="study-rooms-dock-button" onClick={() => void connectHostGoogleDrive()} disabled={driveLoading}>{driveLoading ? "Checking…" : driveConnected ? "Verify Drive" : "Connect Drive"}</button>
                {roomRecording.segments.some(segment => segment.status === "ready") && !roomRecording.hostDriveSaved && !["queued", "processing", "retry"].includes(roomRecording.hostDriveStatus) && <button type="button" className="study-rooms-dock-button" onClick={() => void saveRoomRecordingToDrive(activeRoomId)} disabled={driveCopyBusyId === activeRoomId}>{driveCopyBusyId === activeRoomId ? "Queueing…" : "Save all parts now"}</button>}
                {roomRecording.hostDriveSaved && roomRecording.hostDriveUrl && <a className="study-rooms-dock-button" href={roomRecording.hostDriveUrl} target="_blank" rel="noreferrer">Open host Drive copy</a>}
              </div>
            </details>}
            <FloatingControlDock className="study-rooms-bottom-dock-actions" label="Study Room controls" compact>
              <MeetingDataSaverToggle enabled={dataSaverEnabled} onChange={updateStudyRoomDataSaver}/>
              {joinSession.role === "host" && <>
                <button type="button" className={"study-rooms-dock-button study-rooms-record-button" + (roomRecording.status === "recording" ? " is-recording" : "")} onClick={() => void setStudyRoomRecording(roomRecording.status === "recording" || roomRecording.status === "paused" ? "stop" : "start")} disabled={recordingBusy || (roomRecording.status !== "recording" && roomRecording.status !== "paused" && roomRecording.status !== "ready" && roomRecording.status !== "error" && ["uploading", "sharing"].includes(roomRecording.status)) || meetingConnectionState !== "joined"}>{recordingBusy ? "Updating…" : roomRecording.status === "recording" || roomRecording.status === "paused" ? "■ Stop recording" : roomRecording.status === "uploading" || roomRecording.status === "sharing" ? "Saving recording…" : roomRecording.status === "ready" ? "↻ Record again" : "● Start recording"}</button>
                <button type="button" className="study-rooms-dock-button is-danger" onClick={() => void endCurrentRoom()}>End for everyone</button>
              </>}
              {(roomRecording.watchUrl || roomRecording.segments.some(segment => segment.status === "ready" && segment.watchUrl)) && <>
                <button type="button" className="study-rooms-dock-button study-rooms-watch-button" onClick={() => openRecordingPlayback({ title: joinSession.title, segments: roomRecording.segments.filter(segment => segment.status === "ready" && segment.watchUrl).map(segment => ({ url: segment.watchUrl, downloadUrl: segment.downloadUrl, label: "Part " + segment.segmentNumber })).length ? roomRecording.segments.filter(segment => segment.status === "ready" && segment.watchUrl).map(segment => ({ url: segment.watchUrl, downloadUrl: segment.downloadUrl, label: "Part " + segment.segmentNumber })) : [{ url: roomRecording.watchUrl, downloadUrl: roomRecording.downloadUrl, label: "Recording" }] })}>▶ Watch {roomRecording.segments.filter(segment => segment.status === "ready").length > 1 ? "saved parts" : "in ClerkMe"}</button>
                {roomRecording.downloadUrl && <a className="study-rooms-dock-button" href={roomRecording.downloadUrl}>↓ Download</a>}
                {joinSession.role !== "host" && (roomRecording.driveCopyStatus === "completed" && roomRecording.driveCopyUrl
                  ? <a className="study-rooms-dock-button" href={roomRecording.driveCopyUrl} target="_blank" rel="noreferrer">Open my Drive copy</a>
                  : <button type="button" className="study-rooms-dock-button" onClick={() => void saveRoomRecordingToDrive(activeRoomId)} disabled={driveCopyBusyId === activeRoomId || ["queued", "processing", "retry"].includes(roomRecording.driveCopyStatus)}>{driveCopyBusyId === activeRoomId || ["queued", "processing", "retry"].includes(roomRecording.driveCopyStatus) ? "Preparing Drive copy…" : "Save personal copy"}</button>)}
                {roomRecording.expiresAt && !roomRecording.hostDriveSaved && <span className="study-rooms-dock-safety">Temporary copy expires {new Date(roomRecording.expiresAt * 1000).toLocaleString("en-GB")}</span>}
              </>}
            </FloatingControlDock>
          </footer>
          <MobileBottomSheet
            open={mobileCollaborationOpen}
            onClose={() => setMobileCollaborationOpen(false)}
            title="Collaboration"
            eyebrow="LIVE STUDY ROOM"
            initialSnap="peek"
          >
            <div className="study-rooms-mobile-collaboration">
              <p>Open the live RealtimeKit panel for the tools below. Your room connection stays active while you switch tools.</p>
              <button type="button" onClick={() => openNativeStudyRoomTool("chat")}><span aria-hidden="true">▤</span><strong>Chat</strong><small>Open live room messages</small></button>
              <button type="button" onClick={() => openNativeStudyRoomTool("people")}><span aria-hidden="true">♙</span><strong>People</strong><small>View attendees and participants</small></button>
              <button type="button" onClick={() => openNativeStudyRoomTool("polls")}><span aria-hidden="true">▥</span><strong>Polls</strong><small>Open room polls</small></button>
              <section className="study-rooms-shared-notes" aria-label="Shared session notes">
                <header><strong>Shared session notes</strong><span>{sharedNotesStatus}</span></header>
                <textarea
                  rows={6}
                  maxLength={12000}
                  value={sharedRoomNotes}
                  onChange={event => {
                    sharedNotesDirtyRef.current = true;
                    setSharedRoomNotes(event.target.value);
                    setSharedNotesStatus("Draft not shared yet.");
                  }}
                  placeholder="Capture key points, decisions, tasks and links for everyone in this study session…"
                  aria-label="Shared notes for this study session"
                  disabled={meetingConnectionState !== "joined"}
                />
                <button type="button" className="study-rooms-shared-notes-save" onClick={() => void saveSharedRoomNotes()} disabled={meetingConnectionState !== "joined" || !sharedNotesStoreRef.current || sharedNotesSaving || !sharedNotesDirtyRef.current}>
                  {sharedNotesSaving ? "Sharing…" : "Share notes with everyone"}
                </button>
                <small>Room-shared via RealtimeKit. Keep patient-identifiable information out of notes.</small>
              </section>
              <MeetingDataSaverToggle enabled={dataSaverEnabled} onChange={updateStudyRoomDataSaver} />
              <p className="study-rooms-mobile-collaboration-note">Keyboard shortcuts: M microphone · V camera · H raise hand · C chat · hold Space to talk while muted.</p>
            </div>
          </MobileBottomSheet>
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
                <a href="#study-rooms-history" className="study-rooms-quiet-link">Room history <span>↓</span></a>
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

          {past.length > 0 && <section className="study-rooms-list-section study-rooms-past-section" id="study-rooms-history" aria-labelledby="study-rooms-history-title">
            <div className="study-rooms-section-heading study-rooms-history-heading">
              <div><span className="study-rooms-eyebrow">ROOM HISTORY</span><h2 id="study-rooms-history-title">Past rooms</h2><p>Choose a room to view its recording here.</p></div>
              <label className="study-rooms-history-picker">
                <span>Select a past room</span>
                <select value={selectedPastRoom?.id || ""} onChange={event => setSelectedPastRoomId(event.target.value)} aria-label="Select a past study room">
                  {past.map(room => <option key={room.id} value={room.id}>{room.title} · {dateLabel(room.starts_at, room.timezone)}</option>)}
                </select>
              </label>
            </div>
            {selectedPastRoom && <article className="study-rooms-history-detail">
              <div className="study-rooms-history-meta">
                <div><span className={"study-rooms-status status-" + selectedPastRoom.status}>{roomStatus(selectedPastRoom)}</span><strong>{selectedPastRoom.title}</strong><small>{dateLabel(selectedPastRoom.ends_at, selectedPastRoom.timezone)} · Host: {selectedPastRoom.host_name}</small></div>
                {selectedPastRoom.recording_url && <span className="study-rooms-history-ready">Recording available</span>}
              </div>
              <div className="study-rooms-history-player">
                {selectedPastRoom.recording_url
                  ? selectedPastRoom.recording_segments?.length
                    ? <button type="button" className="study-rooms-history-action" onClick={() => openRecordingPlayback({
                      title: selectedPastRoom.title,
                      segments: selectedPastRoom.recording_segments!.map(segment => ({
                        url: segment.watchUrl || selectedPastRoom.recording_url || "",
                        downloadUrl: segment.downloadUrl || "",
                        label: "Part " + segment.segmentNumber
                      }))
                    })}>▶ Watch full recording · {selectedPastRoom.recording_segments.length} parts</button>
                    : <video controls playsInline preload="metadata" src={selectedPastRoom.recording_url}>Your browser does not support in-app video playback.</video>
                  : <div className="study-rooms-history-no-video"><span aria-hidden="true">▣</span><strong>No recording for this room</strong><small>This meeting ended without a recording being saved.</small></div>}
              </div>
              {selectedPastRoom.recording_url && <div className="study-rooms-history-actions">
                 {selectedPastRoom.recording_segments?.length
                   ? selectedPastRoom.recording_segments.map(segment => <a className="study-rooms-history-action" key={segment.recordingId} href={segment.downloadUrl}>↓ Download part {segment.segmentNumber}</a>)
                   : <a className="study-rooms-history-action" href={selectedPastRoom.recording_url + "?download=1"}>↓ Download video</a>}
                {selectedPastRoom.recording_drive_copy_status === "completed" && selectedPastRoom.recording_drive_copy_url
                  ? <a className="study-rooms-history-action" href={selectedPastRoom.recording_drive_copy_url} target="_blank" rel="noreferrer">Open my Drive copy</a>
                  : <button type="button" className="study-rooms-history-action" onClick={() => void saveRoomRecordingToDrive(selectedPastRoom.id)} disabled={driveCopyBusyId === selectedPastRoom.id || ["queued", "processing", "retry"].includes(selectedPastRoom.recording_drive_copy_status || "")}>{driveCopyBusyId === selectedPastRoom.id || ["queued", "processing", "retry"].includes(selectedPastRoom.recording_drive_copy_status || "") ? "Saving copy…" : "Save a Drive copy"}</button>}
                {selectedPastRoom.recording_expires_at && <small className="study-rooms-recording-expires">Temporary ClerkMe copy available until {new Date(selectedPastRoom.recording_expires_at * 1000).toLocaleString("en-GB")}</small>}
              </div>}
            </article>}
          </section>}

                  <p className="study-rooms-footnote">ClerkME Study Rooms are for education and collaboration. Do not upload, discuss or record real patient-identifiable information.</p>
        </>
      )}


      {recordingPlayback && <div className="study-rooms-playback-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) closeRecordingPlayback(); }}>
        <section className="study-rooms-playback-modal" role="dialog" aria-modal="true" aria-label={"Recording: " + recordingPlayback.title}>
          <header><div><span>CLERKME RECORDING</span><strong>{recordingPlayback.title}</strong></div><button type="button" className="study-rooms-playback-back" onClick={() => closeRecordingPlayback()} aria-label="Back to the live study room">← Back to room</button></header>
          <video key={recordingPlayback.segments[recordingPlayback.index]?.url || "recording-part"} controls playsInline preload="metadata" src={recordingPlayback.segments[recordingPlayback.index]?.url || ""} onEnded={() => setRecordingPlayback(current => current && current.index < current.segments.length - 1 ? { ...current, index: current.index + 1 } : current)}>Your browser does not support in-app video playback.</video>
          <footer><span>Part {recordingPlayback.index + 1} of {recordingPlayback.segments.length} · plays in order</span><a href={recordingPlayback.segments[recordingPlayback.index]?.downloadUrl || "#"}>Download this part</a></footer>
        </section>
      </div>}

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
