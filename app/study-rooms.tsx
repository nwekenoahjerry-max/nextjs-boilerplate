"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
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

type StudyRoomPoll = {
  id: string;
  question: string;
  options: Array<{ text: string; count: number }>;
  anonymous?: boolean;
  hideVotes?: boolean;
  voted?: string[];
};

type RealtimeKitMeeting = {
  leave?: () => Promise<unknown> | unknown;
  self?: {
    id?: string;
    userId?: string;
    enableScreenShare?: () => Promise<unknown>;
  };
  polls?: {
    items?: StudyRoomPoll[];
    create?: (question: string, options: string[], anonymous: boolean, hideVotes?: boolean) => Promise<unknown>;
    vote?: (pollId: string, optionIndex: number) => Promise<unknown>;
    on?: (event: "pollsUpdate", handler: (payload: { polls: StudyRoomPoll[]; newPoll: boolean }) => void) => void;
    off?: (event: "pollsUpdate", handler: (payload: { polls: StudyRoomPoll[]; newPoll: boolean }) => void) => void;
  };
};
type RealtimeKitSDK = {
  init: (options: { authToken: string }) => Promise<RealtimeKitMeeting>;
};
type RealtimeKitAddonInstaller = {
  install: (meeting: RealtimeKitMeeting, role: "host" | "cohost" | "participant") => Promise<unknown>;
};

declare global {
  interface Window {
    RealtimeKitClient?: RealtimeKitSDK;
    ClerkMeRealtimeKitAddons?: RealtimeKitAddonInstaller;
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

function loadUiModule(url: string, timeoutMs = 16_000): Promise<void> {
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
  if (customElements.get("rtk-meeting")) return;
  const sources = [
    "https://cdn.jsdelivr.net/npm/@cloudflare/realtimekit-ui@" + REALTIMEKIT_WEB_VERSION + "/loader/index.es2017.js",
    "https://unpkg.com/@cloudflare/realtimekit-ui@" + REALTIMEKIT_WEB_VERSION + "/loader/index.es2017.js"
  ];
  let lastError: unknown;
  for (const source of sources) {
    try {
      await loadUiModule(source);
      await withTimeout(
        customElements.whenDefined("rtk-meeting"),
        10_000,
        "RealtimeKit meeting components did not register."
      );
      if (customElements.get("rtk-meeting")) return;
    } catch (error) {
      lastError = error;
      document.getElementById("clerkme-realtimekit-ui-module-v" + REALTIMEKIT_WEB_VERSION)?.remove();
    }
  }
  throw lastError instanceof Error ? lastError : new Error("RealtimeKit meeting controls are temporarily unavailable.");
}

function loadRealtimeKit(): Promise<RealtimeKitSDK> {
  if (typeof window === "undefined") return Promise.reject(new Error("Meetings are only available in a browser."));
  if (window.RealtimeKitClient?.init && customElements.get("rtk-meeting")) {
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

let realtimeKitAddonPromise: Promise<RealtimeKitAddonInstaller> | null = null;

function loadRealtimeKitAddons(): Promise<RealtimeKitAddonInstaller> {
  if (typeof window === "undefined") return Promise.reject(new Error("Meeting add-ons are only available in a browser."));
  if (window.ClerkMeRealtimeKitAddons?.install) return Promise.resolve(window.ClerkMeRealtimeKitAddons);
  if (realtimeKitAddonPromise) return realtimeKitAddonPromise;

  realtimeKitAddonPromise = new Promise<RealtimeKitAddonInstaller>((resolve, reject) => {
    const id = "clerkme-realtimekit-ui-addons-v0.2.0";
    let script = document.getElementById(id) as HTMLScriptElement | null;
    const wasCreated = !script;
    if (!script) {
      script = document.createElement("script");
      script.id = id;
      script.type = "module";
      script.textContent = [
        'import { registerAddons } from "https://esm.sh/@cloudflare/realtimekit-ui@2.1.0?target=es2022";',
        'import HandRaise from "https://esm.sh/@cloudflare/realtimekit-ui-addons@0.2.0/hand-raise?target=es2022";',
        'import ReactionsManagerAddon from "https://esm.sh/@cloudflare/realtimekit-ui-addons@0.2.0/reactions-manager?target=es2022";',
        'import CameraHostControl from "https://esm.sh/@cloudflare/realtimekit-ui-addons@0.2.0/camera-host-control?target=es2022";',
        'import MicHostControl from "https://esm.sh/@cloudflare/realtimekit-ui-addons@0.2.0/mic-host-control?target=es2022";',
        'import ChatHostControl from "https://esm.sh/@cloudflare/realtimekit-ui-addons@0.2.0/chat-host-control?target=es2022";',
        'window.ClerkMeRealtimeKitAddons = { install: async (meeting, role) => {',
        '  const host = role !== "participant";',
        '  const addons = [];',
        '  addons.push(await HandRaise.init({ meeting, canRaiseHand: true, canManageRaisedHand: host }));',
        '  addons.push(await ReactionsManagerAddon.init({ meeting, canSendReactions: true, reactions: [',
        '    { emoji: "👍", label: "Like" }, { emoji: "👏", label: "Applause" },',
        '    { emoji: "❤️", label: "Heart" }, { emoji: "😂", label: "Laugh" },',
        '    { emoji: "🔥", label: "Excellent" }, { emoji: "💡", label: "Insight" },',
        '    { emoji: "🎉", label: "Celebrate" }',
        '  ] }));',
        '  if (host) {',
        '    const options = { meeting, hostPresets: ["group_call_host", "group_call_cohost"], targetPresets: ["group_call_participant"], addActionInParticipantMenu: true };',
        '    addons.push(await CameraHostControl.init(options));',
        '    addons.push(await MicHostControl.init(options));',
        '    addons.push(await ChatHostControl.init(options));',
        '  }',
        '  return registerAddons(addons, meeting);',
        '} };'
      ].join("\n");
    }
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      script?.removeEventListener("load", onLoad);
      script?.removeEventListener("error", onError);
      if (error) reject(error);
      else if (window.ClerkMeRealtimeKitAddons?.install) resolve(window.ClerkMeRealtimeKitAddons);
      else reject(new Error("RealtimeKit add-ons loaded without registering their installer."));
    };
    const onLoad = () => finish();
    const onError = () => finish(new Error("RealtimeKit add-ons could not be downloaded."));
    const timeout = window.setTimeout(() => finish(new Error("RealtimeKit add-ons took too long to load.")), 12_000);
    script?.addEventListener("load", onLoad, { once: true });
    script?.addEventListener("error", onError, { once: true });
    if (wasCreated && script) document.head.appendChild(script);
    if (window.ClerkMeRealtimeKitAddons?.install) finish();
  }).catch(error => {
    realtimeKitAddonPromise = null;
    throw error;
  });

  return realtimeKitAddonPromise;
}

export default function StudyRooms({ userName }: { userName: string }) {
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
  const [activeRoomId, setActiveRoomId] = useState("");
  const [joinSession, setJoinSession] = useState<JoinSession | null>(null);
  const [roomSearch, setRoomSearch] = useState("");
  const [roomStatusFilter, setRoomStatusFilter] = useState<"all" | "live" | "scheduled">("all");
  const [clockNow, setClockNow] = useState(() => Math.floor(Date.now() / 1000));
  const [meetingLoading, setMeetingLoading] = useState(false);
  const [meetingRetry, setMeetingRetry] = useState(0);
  const [isMeetingFullscreen, setIsMeetingFullscreen] = useState(false);
  const [meetingStage, setMeetingStage] = useState("");
  const [meetingError, setMeetingError] = useState("");
  const [meetingEnhancementNotice, setMeetingEnhancementNotice] = useState("");
  const [screenShareBusy, setScreenShareBusy] = useState(false);
  const [pollPanelOpen, setPollPanelOpen] = useState(false);
  const [pollDialogOpen, setPollDialogOpen] = useState(false);
  const [polls, setPolls] = useState<StudyRoomPoll[]>([]);
  const [pollQuestion, setPollQuestion] = useState("");
  const [pollOptionOne, setPollOptionOne] = useState("");
  const [pollOptionTwo, setPollOptionTwo] = useState("");
  const [pollOptionThree, setPollOptionThree] = useState("");
  const [pollOptionFour, setPollOptionFour] = useState("");
  const [creatingPoll, setCreatingPoll] = useState(false);
  const [votingPollId, setVotingPollId] = useState("");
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
  const meetingShellRef = useRef<HTMLDivElement>(null);
  const meetingMountRef = useRef<HTMLDivElement>(null);
  const inviteInputRef = useRef<HTMLInputElement>(null);
  const meetingInstanceRef = useRef<RealtimeKitMeeting | null>(null);
  const meetingElementRef = useRef<HTMLElement | null>(null);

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

  useEffect(() => {
    const interval = window.setInterval(() => setClockNow(Math.floor(Date.now() / 1000)), 30_000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    const syncFullscreen = () => setIsMeetingFullscreen(document.fullscreenElement === meetingShellRef.current);
    document.addEventListener("fullscreenchange", syncFullscreen);
    return () => document.removeEventListener("fullscreenchange", syncFullscreen);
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
    let meeting: RealtimeKitMeeting | null = null;
    let element: HTMLElement | null = null;
    let pollsUpdateHandler: ((payload: { polls: StudyRoomPoll[]; newPoll: boolean }) => void) | null = null;

    const initialise = async () => {
      setMeetingLoading(true);
      setMeetingError("");
      setMeetingStage("Connecting to your classroom…");
      try {
        const sdk = await loadRealtimeKit();
        if (cancelled) return;
        setMeetingStage("Authenticating your meeting access…");
        const initPromise = sdk.init({ authToken: joinSession.authToken });
        try {
          meeting = await withTimeout(
            initPromise,
            20_000,
            "RealtimeKit did not finish connecting within 20 seconds. Check your network and retry."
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
        element = document.createElement("rtk-meeting");
        element.setAttribute("show-setup-screen", "true");
        element.setAttribute("mode", "fill");
        meetingMountRef.current?.replaceChildren(element);
        (element as HTMLElement & { meeting?: RealtimeKitMeeting; config?: unknown }).meeting = meeting;
        meetingInstanceRef.current = meeting;
        meetingElementRef.current = element;
        const syncPolls = () => { const items = meeting?.polls?.items; setPolls(Array.isArray(items) ? [...items] : []); };
        syncPolls();
        pollsUpdateHandler = payload => {
          if (Array.isArray(payload?.polls)) setPolls([...payload.polls]);
          else syncPolls();
        };
        meeting.polls?.on?.("pollsUpdate", pollsUpdateHandler);
        void loadRealtimeKitAddons().then(async installer => {
          const config = await installer.install(meeting as RealtimeKitMeeting, joinSession.role);
          if (cancelled || !element) return;
          (element as HTMLElement & { config?: unknown }).config = config;
          setMeetingEnhancementNotice("");
        }).catch(() => {
          if (!cancelled) setMeetingEnhancementNotice("The core meeting is available, but the optional hand-raise, reactions and host-control extras did not load. Standard camera, microphone, screen sharing, chat and polls remain in the meeting controls.");
        });
      } catch (err) {
        const detail = err instanceof Error ? err.message : "Unknown meeting initialisation error.";
        console.error("[ClerkME Study Rooms] Meeting initialisation failed.", detail);
        const deviceIssue = /NotAllowedError|NotFoundError|NotReadableError|Permission|camera|microphone|getUserMedia|device/i.test(detail);
        setMeetingError(deviceIssue
          ? "Your classroom could not access a camera or microphone. Check this site's device permissions in Chrome, then reconnect."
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
      try { if (pollsUpdateHandler) meeting?.polls?.off?.("pollsUpdate", pollsUpdateHandler); } catch {}
      try { void meeting?.leave?.(); } catch {}
      if (meetingInstanceRef.current === meeting) meetingInstanceRef.current = null;
      if (meetingElementRef.current === element) meetingElementRef.current = null;
      if (element?.parentElement) element.parentElement.removeChild(element);
    };
  }, [joinSession, meetingRetry]);

  const toggleMeetingFullscreen = async () => {
    const shell = meetingShellRef.current;
    if (!shell) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (shell.requestFullscreen) {
        await shell.requestFullscreen();
      }
    } catch {
      setMeetingEnhancementNotice("Your browser kept the room in its expanded view. You can use your browser's full-screen shortcut for an immersive display.");
    }
  };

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

  const copyInvite = async (room: Room) => {
    setInviteRoomId(room.id);
    setError("");
    setNotice("");
    try {
      const response = await fetchWithTimeout("/api/study-rooms/" + encodeURIComponent(room.id) + "/invite", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: "{}"
      }, 12_000);
      const data = await response.json().catch(() => ({}));
      if (!response.ok || typeof data.inviteUrl !== "string") throw new Error(data.error || "The invitation link could not be created.");
      setInviteLink(data.inviteUrl);
      setInviteRoomTitle(room.title);
      setInviteCopied(false);
      setInviteCopyFallback(false);
      setInviteDialogOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The invitation link could not be created.");
    } finally {
      setInviteRoomId("");
    }
  };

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
    setPolls([]);
    setPollPanelOpen(false);
    setPollDialogOpen(false);
    setCohostPanelOpen(false);
    setCohostMembers([]);
    setCohostNotice("");
    setMeetingEnhancementNotice("");
    setJoinSession(null);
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
      }
      await leaveRoom();
    } catch (err) {
      setMeetingError(err instanceof Error ? err.message : "The meeting could not be ended.");
    }
  };

  const shareSlides = async () => {
    const meeting = meetingInstanceRef.current;
    if (!meeting?.self?.enableScreenShare) {
      setMeetingError("Screen sharing is not available in this browser session. Use the Share screen control inside the meeting toolbar.");
      return;
    }
    setScreenShareBusy(true);
    setMeetingError("");
    try {
      await meeting.self.enableScreenShare();
    } catch (err) {
      setMeetingError(err instanceof Error ? err.message : "ClerkME could not start screen sharing. Check your browser permissions and retry.");
    } finally {
      setScreenShareBusy(false);
    }
  };

  const createQuickPoll = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const meeting = meetingInstanceRef.current;
    const question = pollQuestion.trim().slice(0, 180);
    const options = [pollOptionOne, pollOptionTwo, pollOptionThree, pollOptionFour]
      .map(option => option.trim().slice(0, 100)).filter(Boolean);
    if (!meeting?.polls?.create) {
      setMeetingError("Quick polls are not available from this meeting session. Open the Polls tab in the RealtimeKit meeting controls.");
      return;
    }
    if (question.length < 5 || options.length < 2 || new Set(options.map(option => option.toLocaleLowerCase())).size !== options.length) {
      setMeetingError("Enter a clear question and at least two different answer options.");
      return;
    }
    setCreatingPoll(true);
    setMeetingError("");
    try {
      await meeting.polls.create(question, options, true, false);
      setPolls(Array.isArray(meeting.polls.items) ? [...meeting.polls.items] : []);
      setPollQuestion("");
      setPollOptionOne("");
      setPollOptionTwo("");
      setPollOptionThree("");
      setPollOptionFour("");
      setPollDialogOpen(false);
      setPollPanelOpen(true);
    } catch (err) {
      setMeetingError(err instanceof Error ? err.message : "The poll could not be published. Use the built-in Polls tab to retry.");
    } finally {
      setCreatingPoll(false);
    }
  };

  const voteInPoll = async (pollId: string, optionIndex: number) => {
    const meeting = meetingInstanceRef.current;
    if (!meeting?.polls?.vote || !pollId || votingPollId) return;
    setVotingPollId(pollId);
    setMeetingError("");
    try {
      await meeting.polls.vote(pollId, optionIndex);
      setPolls(Array.isArray(meeting.polls.items) ? [...meeting.polls.items] : []);
    } catch (err) {
      setMeetingError(err instanceof Error ? err.message : "Your vote could not be submitted. Retry in the meeting Polls tab.");
    } finally {
      setVotingPollId("");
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
  const hasRoomFilters = Boolean(searchTerm) || roomStatusFilter !== "all";

  return (
    <section className="study-rooms-workspace">
      {joinSession ? (
        <div className="study-rooms-live-shell" ref={meetingShellRef}>
          <header className="study-rooms-live-topbar">
            <div>
              <span className="study-rooms-eyebrow">CLERKME VIRTUAL CLASSROOM</span>
              <h1>{joinSession.title}</h1>
              <p>{joinSession.role === "host" ? "You are the room host." : joinSession.role === "cohost" ? "You are a co-host and can help manage the session." : "You have joined this study room."} Keep patient-identifying information out of shared discussions.</p>
            </div>
            <div className="study-rooms-live-actions">
              {joinSession.role === "host" && activeRoomId && rooms.find(room => room.id === activeRoomId) && <button type="button" className="study-rooms-secondary study-rooms-live-invite" onClick={() => { const room = rooms.find(item => item.id === activeRoomId); if (room) void copyInvite(room); }}>＋ Invite classmates</button>}
              {joinSession.role === "host" && <button type="button" className="study-rooms-secondary" onClick={() => void toggleCohostPanel()} aria-expanded={cohostPanelOpen}>♙ Co-hosts</button>}
              <button type="button" className="study-rooms-secondary study-rooms-share-button" onClick={() => void shareSlides()} disabled={screenShareBusy}>{screenShareBusy ? "Opening share…" : "▤ Share slides"}</button>
              <button type="button" className="study-rooms-secondary" onClick={() => setPollPanelOpen(value => !value)} aria-expanded={pollPanelOpen}>◎ Polls{polls.length ? " (" + polls.length + ")" : ""}</button>
              <span className="study-rooms-live-secure"><span/> Private study room</span>
              {joinSession.role === "host" && <button type="button" className="study-rooms-end-button" onClick={() => void endCurrentRoom()}>End for everyone</button>}
              <button type="button" className="study-rooms-secondary" onClick={() => void leaveRoom()}>Leave meeting</button>
              <button type="button" className="study-rooms-secondary study-rooms-fullscreen-button" onClick={() => void toggleMeetingFullscreen()} aria-label={isMeetingFullscreen ? "Exit full screen" : "Enter full screen"}>{isMeetingFullscreen ? "↙ Exit full screen" : "⛶ Full screen"}</button>
            </div>
          </header>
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
          {meetingEnhancementNotice && <div className="study-rooms-enhancement-note" role="status">{meetingEnhancementNotice}</div>}
          {pollPanelOpen && <section className="study-rooms-poll-panel" aria-label="Classroom polls">
            <div className="study-rooms-poll-panel-heading">
              <div><span className="study-rooms-eyebrow">INTERACTIVE LEARNING</span><h2>Classroom polls</h2><p>Run a quick clinical MCQ or check understanding during the session.</p></div>
              <button type="button" className="study-rooms-primary" onClick={() => setPollDialogOpen(true)}>＋ Create poll</button>
            </div>
            {polls.length ? <div className="study-rooms-poll-list">
              {polls.map(poll => {
                const participantId = meetingInstanceRef.current?.self?.userId;
                const hasVoted = Boolean(participantId && poll.voted?.includes(participantId));
                const totalVotes = poll.options.reduce((total, option) => total + Number(option.count || 0), 0);
                return <article className="study-rooms-poll-card" key={poll.id}>
                  <h3>{poll.question}</h3>
                  <div className="study-rooms-poll-options">{poll.options.map((option, index) => <button type="button" key={poll.id + "-" + index} disabled={hasVoted || votingPollId === poll.id} onClick={() => void voteInPoll(poll.id, index)}><span>{option.text}</span><strong>{option.count} vote{option.count === 1 ? "" : "s"}</strong></button>)}</div>
                  <small>{hasVoted ? "Your response has been recorded" : "Select an answer to vote"} · {totalVotes} total votes</small>
                </article>;
              })}
            </div> : <div className="study-rooms-poll-empty"><strong>No classroom polls yet</strong><span>Create a question and let participants vote live.</span></div>}
          </section>}
          <div className="study-rooms-meeting-frame">
            <div ref={meetingMountRef} className="study-rooms-meeting-mount"/>
            {meetingLoading && <div className="study-rooms-meeting-loading-overlay" role="status"><span className="study-rooms-spinner"/><strong>{meetingStage || "Preparing your classroom…"}</strong><span>Connecting your meeting controls and media.</span></div>}
            {meetingError && <div className="study-rooms-meeting-status" role="alert">
              <div className="study-rooms-meeting-status-card">
                <span className="study-rooms-meeting-status-icon">↻</span>
                <strong>Let's get you into the room</strong>
                <p>{meetingError}</p>
                <div>
                  <button type="button" className="study-rooms-primary" onClick={() => { setMeetingError(""); setMeetingLoading(true); setMeetingRetry(value => value + 1); }}>Reconnect</button>
                  <button type="button" className="study-rooms-secondary" onClick={() => void leaveRoom()}>Leave room</button>
                </div>
              </div>
            </div>}
          </div>
          <p className="study-rooms-privacy-note">Only share learning materials and fictional cases. Do not share identifiable patient information. Recording should only be started with participants' knowledge and consent.</p>
        </div>
      ) : (
        <>
          <section className="study-rooms-hero">
            <div className="study-rooms-hero-copy">
              <span className="study-rooms-eyebrow">LEARN TOGETHER · TEACH TOGETHER</span>
              <h1>Study Rooms</h1>
              <p>Welcome, {userName.split(/\s+/)[0] || "student"}. Meet classmates, lead revision sessions, present lectures and work through clinical topics together — all inside ClerkME.</p>
              <div className="study-rooms-hero-actions">
                <button type="button" className="study-rooms-primary" onClick={() => setCreateOpen(true)}>＋ Create a room</button>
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

          <section className="study-rooms-feature-grid" aria-label="Study room features">
            <article><span className="study-rooms-feature-icon">▣</span><strong>Video & audio</strong><p>Camera, microphone, speaker and device controls.</p></article>
            <article><span className="study-rooms-feature-icon">▤</span><strong>Present together</strong><p>Share your screen, slides, lecture notes and resources.</p></article>
            <article><span className="study-rooms-feature-icon">☷</span><strong>Collaborate</strong><p>In-call chat, participant list, polls and room controls.</p></article>
            <article><span className="study-rooms-feature-icon">◷</span><strong>Structured sessions</strong><p>Schedule meetings, invite classmates and keep a room history.</p></article>
          </section>

          <section className="study-rooms-list-section" id="study-rooms-list">
            <div className="study-rooms-section-heading">
              <div><span className="study-rooms-eyebrow">YOUR COLLABORATION SPACE</span><h2>My study rooms</h2><p>Rooms you host or have been invited to join.</p></div>
              <div className="study-rooms-heading-actions">
                <button type="button" className="study-rooms-secondary" onClick={() => void checkConnection()} disabled={checkingConnection}>
                  {checkingConnection ? "Checking connection…" : "Test connection"}
                </button>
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
              {past.slice(0, 8).map(room => <article key={room.id}><span className={"study-rooms-status status-" + room.status}>{roomStatus(room)}</span><strong>{room.title}</strong><small>{dateLabel(room.starts_at, room.timezone)}</small></article>)}
            </div>
          </section>}

          <p className="study-rooms-footnote">ClerkME Study Rooms are for education and collaboration. Do not upload, discuss or record real patient-identifiable information.</p>
        </>
      )}


      {pollDialogOpen && <div className="study-rooms-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !creatingPoll) setPollDialogOpen(false); }}>
        <form className="study-rooms-create-modal study-rooms-poll-modal" onSubmit={createQuickPoll}>
          <div className="study-rooms-modal-heading"><div><span className="study-rooms-eyebrow">LIVE CLASSROOM ACTIVITY</span><h2>Create a quick poll</h2><p>Ask a clinical question or check what the group understands.</p></div><button type="button" onClick={() => setPollDialogOpen(false)} aria-label="Close poll" disabled={creatingPoll}>×</button></div>
          <label>Question<input required minLength={5} maxLength={180} value={pollQuestion} onChange={event => setPollQuestion(event.target.value)} placeholder="e.g. What is the most likely diagnosis?"/></label>
          <div className="study-rooms-poll-form-options">
            <label>Option 1<input required maxLength={100} value={pollOptionOne} onChange={event => setPollOptionOne(event.target.value)} placeholder="First answer"/></label>
            <label>Option 2<input required maxLength={100} value={pollOptionTwo} onChange={event => setPollOptionTwo(event.target.value)} placeholder="Second answer"/></label>
            <label>Option 3 <span>Optional</span><input maxLength={100} value={pollOptionThree} onChange={event => setPollOptionThree(event.target.value)} placeholder="Third answer"/></label>
            <label>Option 4 <span>Optional</span><input maxLength={100} value={pollOptionFour} onChange={event => setPollOptionFour(event.target.value)} placeholder="Fourth answer"/></label>
          </div>
          <p className="study-rooms-poll-privacy">Votes are anonymous to other students. Live totals are visible in the classroom poll panel.</p>
          <div className="study-rooms-modal-actions"><button type="button" className="study-rooms-secondary" onClick={() => setPollDialogOpen(false)} disabled={creatingPoll}>Cancel</button><button type="submit" className="study-rooms-primary" disabled={creatingPoll}>{creatingPoll ? "Publishing…" : "Publish poll"}</button></div>
        </form>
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
