"use client";

import { Component, type ErrorInfo, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import dynamic from "next/dynamic";
import { clinicalUnits } from "../lib/learning-content";
import type { QuestionBankItem } from "../lib/question-bank";
import { STUDY_FILE_ACCEPT, STUDY_FILE_TYPES } from "../lib/file-text-constants";
// Keep the initial dashboard lean, then warm workspace chunks in the background.
// Once the dashboard is ready, common workspaces are already in the browser cache
// before a student selects them, so section changes feel immediate.
const loadClinicalGuides = () => import("./clinical-guides");
const loadClinicalPharmacy = () => import("./clinical-pharmacy");
const loadMaterialsPanel = () => import("./materials-panel");
const loadVideoLibraryPanel = () => import("./video-library-panel");
const loadFocusMusicPlayer = () => import("./focus-music-player");
const loadAdaptiveFlightGame = () => import("./adaptive-flight-game");
const loadLearningQuestionBank = () => import("./learning-question-bank");
const loadFlashcardsPanel = () => import("./flashcards");
const loadClinicalSimulation = () => import("./clinical-simulation");
const loadAskClerkMePanel = () => import("./ask-clerkme");
const loadStudyRooms = () => import("./study-rooms");
const loadLectureHall = () => import("./lecture-hall");
const loadMessagingHub = () => import("./messaging-hub");
// Keep the fallback quiet and still; the workspace chunks are warmed together
// after authentication so normal navigation does not show a rolling loader.
const deferredPanel = () => <div className="cmh-panel-loading" role="status" aria-live="polite"><span>Opening workspace…</span></div>;
const ClinicalGuides = dynamic(loadClinicalGuides, { ssr: false, loading: deferredPanel });
const ClinicalPharmacy = dynamic(loadClinicalPharmacy, { ssr: false, loading: deferredPanel });
const MaterialsPanel = dynamic(loadMaterialsPanel, { ssr: false, loading: deferredPanel });
const VideoLibraryPanel = dynamic(loadVideoLibraryPanel, { ssr: false, loading: deferredPanel });
const FocusMusicPlayer = dynamic(loadFocusMusicPlayer, { ssr: false, loading: deferredPanel });
const AdaptiveFlightGame = dynamic(loadAdaptiveFlightGame, { ssr: false, loading: deferredPanel });
const LearningQuestionBank = dynamic(loadLearningQuestionBank, { ssr: false, loading: deferredPanel });
const FlashcardsPanel = dynamic(loadFlashcardsPanel, { ssr: false, loading: deferredPanel });
const ClinicalSimulation = dynamic(loadClinicalSimulation, { ssr: false, loading: deferredPanel });
const AskClerkMePanel = dynamic(loadAskClerkMePanel, { ssr: false, loading: deferredPanel });
const StudyRoomsWorkspace = dynamic(loadStudyRooms, { ssr: false, loading: deferredPanel });
const LectureHallWorkspace = dynamic(loadLectureHall, { ssr: false, loading: deferredPanel });
import NotificationCenter from "../components/notification-center";

import "./messaging-hub.css";
import "./direct-messages.css";
import WhatsAppSupportLink from "../components/whatsapp-support-link";
import ReminderSettings from "../components/reminder-settings";
import { useAppearance } from "../components/theme-provider";
import ClerkMeBrand from "../components/clerkme-brand";
import type { UnitClerkingFramework } from "../lib/unit-clerking";
import "./home-quick-actions.css";
import "./workspace-navigation.css";


const ClerkMeMessagingHub = dynamic(loadMessagingHub, {
  ssr: false,
  loading: () => (
    <section className="cmh-entry-state cmh-entry-loading" role="status" aria-live="polite">
      <div>
        <span className="cmh-eyebrow">CLERKME CONNECT</span>
        <h1>Opening your messages</h1>
        <p>Preparing your chats and student connections…</p>
      </div>
    </section>
  ),
});

const navItems = [
  ["Home", "overview", "home"],
  ["New clerking", "clerking", "file-plus"],
  ["My patients", "patients", "users"],
  ["Clinical guides", "guides", "book-check"],
  ["Clinical simulation", "simulation", "stethoscope"],
  ["Clinical Pharmacy", "clinical-pharmacy", "pill"],
  ["Study", "study", "book-open"],
  ["My materials", "materials", "folder-open"],
  ["Flashcards", "flashcards", "layers"],
  ["Video library", "videos", "play-square"],
  ["OSCE & Viva", "osce", "clipboard-list"],
  ["Question bank", "qbank", "list-checks"],
  ["Flight Academy", "game", "plane"],
  ["Study Rooms", "rooms", "video"],
  ["Lecture Hall", "lecture-hall", "presentation"],
  ["Messages", "messages", "messages-square"],
  ["Account", "you", "user-round"],
];

const workspaceIconShapes: Record<string, ReactNode> = {
  home: <><path d="m3 10 9-7 9 7"/><path d="M5 9.5V21h14V9.5"/><path d="M9 21v-7h6v7"/></>,
  "file-plus": <><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M13 2v7h7"/><path d="M12 12v6"/><path d="M9 15h6"/></>,
  users: <><path d="M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2"/><circle cx="9.5" cy="7" r="4"/><path d="M20 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></>,
  "book-check": <><path d="M12 7v14"/><path d="M3 18V5a2 2 0 0 1 2-2h4a3 3 0 0 1 3 3 3 3 0 0 1 3-3h4a2 2 0 0 1 2 2v13"/><path d="M3 18h6a3 3 0 0 1 3 3"/><path d="M21 18h-6a3 3 0 0 0-3 3"/><path d="m15 10 1.5 1.5L19 9"/></>,
  stethoscope: <><path d="M6 3v5a5 5 0 0 0 10 0V3"/><path d="M4 3h4M14 3h4"/><path d="M11 13v2a5 5 0 0 0 10 0v-1"/><circle cx="20" cy="12" r="2"/><path d="M11 18v2a3 3 0 0 0 6 0v-1"/></>,
  pill: <><path d="m4.9 19.1-.1-.1a5.7 5.7 0 0 1 0-8l6.2-6.2a5.7 5.7 0 0 1 8.1 8.1l-6.2 6.2a5.7 5.7 0 0 1-8 0Z"/><path d="m8.3 8.3 7.4 7.4"/></>,
  "book-open": <><path d="M12 7v14"/><path d="M3 18V5a2 2 0 0 1 2-2h4a3 3 0 0 1 3 3 3 3 0 0 1 3-3h4a2 2 0 0 1 2 2v13"/><path d="M3 18h6a3 3 0 0 1 3 3"/><path d="M21 18h-6a3 3 0 0 0-3 3"/></>,
  "folder-open": <><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v1"/><path d="M3 17V7"/><path d="M2 17l2-6a2 2 0 0 1 2-1h15a1 1 0 0 1 1 1l-2 7a2 2 0 0 1-2 1H4a2 2 0 0 1-2-2Z"/></>,
  layers: <><path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5"/><path d="m3 16 9 5 9-5"/></>,
  "play-square": <><rect x="3" y="3" width="18" height="18" rx="3"/><path d="m10 8 6 4-6 4z"/></>,
  "clipboard-list": <><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4.5V3h6v1.5"/><path d="M8 10h8M8 14h8M8 18h5"/></>,
  "list-checks": <><path d="m3 6 2 2 3-3"/><path d="M11 6h10"/><path d="m3 12 2 2 3-3"/><path d="M11 12h10"/><path d="m3 18 2 2 3-3"/><path d="M11 18h10"/></>,
  plane: <><path d="m12 2 4 8 6 3v2l-7-1-2 8h-2l-2-8-7 1v-2l6-3z"/></>,
  video: <><rect x="3" y="5" width="13" height="14" rx="2"/><path d="m16 10 5-3v10l-5-3z"/></>,
  presentation: <><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M12 16v5M8 21h8M7 8l3 3 3-2 4 3"/></>,
  "user-round": <><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></>,
  "messages-square": <><path d="M20.5 11a7.5 7.5 0 0 1-7.5 7.5 7.4 7.4 0 0 1-3.7-.95L4 19l1.4-4A7.4 7.4 0 0 1 4 11a7.5 7.5 0 0 1 7.5-7.5h1.5A7.5 7.5 0 0 1 20.5 11Z"/><path d="M8 10h8M8 13.5h5"/><path d="M7 18.2 5.5 21l3.3-1.1"/></>,
  flame: <><path d="M12 22c4.1 0 7-2.8 7-6.7 0-3.1-1.7-5.3-4.7-8.3-.2 2.1-1.2 3.5-2.5 4.3C11.7 7.2 9.7 4.4 7 2c.3 4.2-3 6.8-3 11.7C4 18.4 7.2 22 12 22Z"/><path d="M12 22c-1.8-1.1-2.8-2.7-2.8-4.4 0-1.4.7-2.5 2-3.7.2 1.5 1 2.3 1.8 2.9.6.5 1 1.2 1 2 0 1.3-.7 2.4-2 3.2Z"/></>,
  clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/></>,
  award: <><circle cx="12" cy="8" r="5"/><path d="m8.5 12-1 9 4.5-2.5 4.5 2.5-1-9"/></>,
  sparkles: <><path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z"/><path d="m19 16 .9 2.1L22 19l-2.1.9L19 22l-.9-2.1L16 19l2.1-.9L19 16Z"/><path d="m5 2 .7 1.6L7.5 4.5l-1.8.7L5 7l-.7-1.8-1.8-.7 1.8-.9L5 2Z"/></>,
  bot: <><rect x="4" y="7" width="16" height="13" rx="4"/><path d="M12 3v4M9 3h6M8.5 13h.01M15.5 13h.01M9 16h6"/><path d="M4 12H2M22 12h-2"/></>,
  download: <><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M4 20h16"/></>,
  capsule: <><path d="m4.9 19.1-.1-.1a5.7 5.7 0 0 1 0-8l6.2-6.2a5.7 5.7 0 0 1 8.1 8.1l-6.2 6.2a5.7 5.7 0 0 1-8 0Z"/><path d="m8.3 8.3 7.4 7.4"/></>,
  scan: <><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><path d="M7 9h10M7 12h10M7 15h10"/></>,
  interactions: <><path d="M8 7h8M8 17h8"/><circle cx="6" cy="7" r="3"/><circle cx="18" cy="17" r="3"/><path d="m16 7 2-2 2 2M8 17l-2 2-2-2"/></>,
  book: <><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 0 4 22z"/><path d="M4 5.5v14A2.5 2.5 0 0 1 6.5 17H20M8 7h8M8 11h7"/></>,
  shield: <><path d="M12 3 20 6v5c0 5-3.4 8.5-8 10-4.6-1.5-8-5-8-10V6z"/><path d="m8.5 12 2.2 2.2 4.8-5"/></>,
  lightbulb: <><path d="M9 18h6M10 22h4M8.5 14.5A6.5 6.5 0 1 1 15.5 14.5c-.9.7-1.5 1.7-1.5 2.5h-4c0-.8-.6-1.8-1.5-2.5Z"/></>,
};

function WorkspaceIcon({ name, className }: { name: string; className?: string }) {
  return <svg className={className} viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    {workspaceIconShapes[name] || workspaceIconShapes.home}
  </svg>;
}

const templates = [
  { id: "general-medicine", title: "General medical clerking", detail: "Presenting complaint, HPC, PMH, drug and social history", tag: "MEDICINE", icon: "✚" },
  { id: "paediatrics", title: "Paediatric clerking", detail: "Birth history, development, immunisation and nutrition", tag: "PAEDIATRICS", icon: "♧" },
  { id: "obstetrics-gynaecology", title: "Obstetric and gynaecological history", detail: "Antenatal, intrapartum, gynaecological and obstetric history", tag: "OBSTETRICS & GYNAECOLOGY", icon: "♡" },
  { id: "surgery", title: "Surgical clerking", detail: "Surgical history, examination and peri-operative review", tag: "SURGERY", icon: "⌁" },
];


const publicStudyFeatures = [
  {number:"01",title:"Original source material",description:"Keep your uploaded lecture beside the study guide. Open the source file in its own viewer and return to the material you are revising.",detail:"Your lecture stays part of the workflow"},
  {number:"02",title:"Ask your material",description:"Ask questions about a selected upload. ClerkME prioritises source-supported explanations and distinguishes additional context from what your document says.",detail:"A tutor grounded in your material"},
  {number:"03",title:"SBA generation and question bank",description:"Generate distinct single-best-answer questions from your lecture, then practise them alongside the unit's ClerkME core questions with explanations and feedback.",detail:"Lecture-based and core questions"},
  {number:"04",title:"Visual and memory tools",description:"Strengthen recall with comparison tables, flowcharts, mnemonics, memory hooks, illustrated concepts, exam-focus notes and active-recall prompts.",detail:"Understand it, then remember it"},
];

const publicClinicalFeatures = [
  {number:"01",title:"Structured clinical clerking",description:"Work through patient history, examination, assessment, differential diagnoses and management using specialty-aware templates and a rough-note organiser.",detail:"A clearer route from history to presentation"},
  {number:"02",title:"Presenting-complaint guides",description:"Search clinical presentations and work through focused questions, symptom analysis, red flags, examination priorities, differentials and investigations.",detail:"Guided clinical reasoning across 8 units"},
  {number:"03",title:"Interactive clinical simulation",description:"Interview fictional patients by text or voice, then review your score, strengths, corrections, missed red flags, clinical reasoning and next steps.",detail:"Practise the conversation, not just the facts"},
  {number:"04",title:"OSCE and Viva practice",description:"Use unit-based oral and practical examination prompts, formulate your response, then reveal examiner-style teaching points and explanations.",detail:"Focused practice for clinical examinations"},
  {number:"05",title:"Flight Academy",description:"Turn unit and uploaded-material questions into a question-led flight game. Correct answers build speed, while missions progress automatically.",detail:"Revision with momentum"},
  {number:"06",title:"Private cases and learning activity",description:"Keep your learning cases in your account and follow your current streak, personal best, active days and weekly study check-ins.",detail:"Your work and progress in one workspace"},
];

const AUTH_SESSION_SEEN_KEY = "clerkme:session-seen:v1";
const EXPLICIT_SIGN_OUT_KEY = "clerkme:explicit-sign-out:v1";
const AUTH_USER_CACHE_KEY = "clerkme:verified-user:v1";

type CachedAuthUser = {
  id: string;
  name: string;
  email: string;
  profileComplete: number;
};

function hasReturningSessionHint() {
  try {
    if (window.localStorage.getItem(EXPLICIT_SIGN_OUT_KEY) === "1") return false;
    if (window.localStorage.getItem(AUTH_SESSION_SEEN_KEY) === "1") return true;
    return Object.keys(window.localStorage).some(key =>
      key.startsWith("clerkme:last-study:") || key.startsWith("clerkme:ask-threads:v1:")
    );
  } catch {
    return false;
  }
}

function readCachedVerifiedUser(): CachedAuthUser | null {
  try {
    if (window.localStorage.getItem(EXPLICIT_SIGN_OUT_KEY) === "1") return null;
    const raw = window.localStorage.getItem(AUTH_USER_CACHE_KEY);
    if (!raw) return null;
    const cached = JSON.parse(raw) as Partial<CachedAuthUser>;
    if (typeof cached.id !== "string" || !cached.id.trim()) return null;
    if (typeof cached.name !== "string") return null;
    return {
      id: cached.id,
      name: cached.name || "Medical student",
      email: "",
      profileComplete: cached.profileComplete === 1 ? 1 : 0
    };
  } catch {
    return null;
  }
}

function clearCachedVerifiedUser() {
  try { window.localStorage.removeItem(AUTH_USER_CACHE_KEY); } catch {}
}

function rememberVerifiedSession(user: { id: string; name?: string; profileComplete?: number }) {
  try {
    window.localStorage.setItem(AUTH_SESSION_SEEN_KEY, "1");
    window.localStorage.removeItem(EXPLICIT_SIGN_OUT_KEY);
    // Cache only the minimum display identity, never a session token or patient data.
    window.localStorage.setItem(AUTH_USER_CACHE_KEY, JSON.stringify({
      id: user.id,
      name: typeof user.name === "string" ? user.name : "Medical student",
      profileComplete: user.profileComplete === 1 ? 1 : 0
    }));
  } catch {
    // The HttpOnly server cookie remains the source of truth if storage is unavailable.
  }
}

function rememberExplicitSignOut() {
  try {
    window.localStorage.removeItem(AUTH_SESSION_SEEN_KEY);
    window.localStorage.removeItem(AUTH_USER_CACHE_KEY);
    window.localStorage.setItem(EXPLICIT_SIGN_OUT_KEY, "1");
  } catch {
    // Sign-out still completes on the server if storage is unavailable.
  }
}

function SessionCheckOverlay({ error, onRetry, signInRequired = false }: { error: string; onRetry: () => void; signInRequired?: boolean }) {
  return (
    <div className="session-check-overlay" aria-live="polite">
      <div className="session-check-card">
        <ClerkMeBrand caption="AI CLINICAL LEARNING & EXAM PREP" className="session-check-brand"/>
        <span className="session-check-error-icon" aria-hidden="true">!</span>
        <h1>{signInRequired ? "Restore your workspace" : "We couldn't verify your session."}</h1>
        <p>{error}</p>
        {signInRequired && <a className="session-check-signin" href="/login">Sign in again <span>→</span></a>}
        <button type="button" className={signInRequired ? "session-check-retry session-check-retry-secondary" : "session-check-retry"} onClick={onRetry}>{signInRequired ? "Check again" : "Try again"} <span>→</span></button>
      </div>
    </div>
  );
}

type ClerkMeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

function InstallAppAction({ promptEvent, onPromptConsumed }: { promptEvent: ClerkMeInstallPromptEvent | null; onPromptConsumed: () => void }) {
  const [installed, setInstalled] = useState(false);
  const [showInstructions, setShowInstructions] = useState(false);
  const [platform, setPlatform] = useState<"ios" | "android" | "desktop">("desktop");

  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)");
    const checkInstalled = () => setInstalled(
      standalone.matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
    );
    const onInstalled = () => {
      setInstalled(true);
      setShowInstructions(false);
    };
    checkInstalled();
    standalone.addEventListener("change", checkInstalled);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      standalone.removeEventListener("change", checkInstalled);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const showManualInstructions = () => {
    const userAgent = navigator.userAgent;
    const isAppleMobile = /iphone|ipad|ipod/i.test(userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (isAppleMobile) setPlatform("ios");
    else if (/android/i.test(userAgent)) setPlatform("android");
    else setPlatform("desktop");
    setShowInstructions(true);
  };

  const install = async () => {
    if (!promptEvent) {
      showManualInstructions();
      return;
    }
    onPromptConsumed();
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice.outcome === "accepted") setInstalled(true);
      else showManualInstructions();
    } catch {
      showManualInstructions();
    }
  };

  if (installed) return null;

  return (
    <section className="account-install-action" aria-label="Install ClerkMe web app">
      <span className="account-install-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 16V3M7 8l5-5 5 5" />
          <path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
        </svg>
      </span>
      <span className="account-install-copy">
        <strong>Install ClerkMe web app</strong>
        <small>Add the browser version to your device home screen for quick access.</small>
      </span>
      <button
        type="button"
        className="account-install-button"
        onClick={() => showInstructions ? setShowInstructions(false) : promptEvent ? void install() : showManualInstructions()}
      >
        {showInstructions ? "Close guide" : promptEvent ? "Install" : "How to install"}
      </button>
      {showInstructions && (
        <div className="account-install-guide" role="status">
          <strong>Install from your browser</strong>
          {platform === "ios" && <p>Open ClerkMe in Safari, tap the Share icon, then choose <b>Add to Home Screen</b>.</p>}
          {platform === "android" && <p>Open your browser menu <b>⋮</b>, then choose <b>Install app</b> or <b>Add to Home screen</b>.</p>}
          {platform === "desktop" && <p>In Chrome or Edge, select the install icon in the address bar, or open the browser menu and choose <b>Install ClerkMe</b>.</p>}
        </div>
      )}
    </section>
  );
}

function PublicLanding() {
  const [sampleAnswer, setSampleAnswer] = useState<number | null>(null);
  const sampleOptions = [
    "Ruptured ectopic pregnancy",
    "Threatened miscarriage",
    "Pelvic inflammatory disease",
    "Ovarian torsion",
  ];

  const studyCards = [
    {
      number: "01",
      icon: "folder-open",
      title: "Your lecture materials",
      description: "Upload PDF, PowerPoint, Word, text or CSV resources. Keep your source material organised by clinical unit and return to it as you revise.",
      detail: "PDF · PPTX · DOCX · TXT · MD · CSV",
      tag: "START WITH YOUR SOURCE",
    },
    {
      number: "02",
      icon: "book-open",
      title: "Detailed study guides",
      description: "Turn a lecture into a structured guide with explanations, learning objectives, clinical tables, red flags, mnemonics and exam-focused summaries.",
      detail: "Understand the topic, not just the notes",
      tag: "LEARN",
    },
    {
      number: "03",
      icon: "bot",
      title: "Ask ClerkMe",
      description: "Ask questions about a selected study resource. ClerkMe separates what your source supports from additional explanation, so you can see where an answer comes from.",
      detail: "A tutor that can work with your material",
      tag: "ASK & UNDERSTAND",
    },
    {
      number: "04",
      icon: "list-checks",
      title: "Question bank & SBA practice",
      description: "Practise core questions and generate fresh single-best-answer questions from your own lecture materials, with answer explanations and feedback.",
      detail: "Test recall and clinical reasoning",
      tag: "PRACTISE",
    },
    {
      number: "05",
      icon: "layers",
      title: "Flashcards & active recall",
      description: "Build a repeatable revision habit with flashcard review, key facts and memory prompts designed to help you retrieve what you have learned.",
      detail: "Return to important concepts",
      tag: "REMEMBER",
    },
    {
      number: "06",
      icon: "play-square",
      title: "YouTube video library",
      description: "Discover topic-related medical lectures, search by subject and clinical unit, watch supported videos inside ClerkMe and save useful resources to collections.",
      detail: "Discover · Watch · Save",
      tag: "WATCH",
    },
    {
      number: "07",
      icon: "plane",
      title: "Flight Academy",
      description: "Turn questions from your units and uploaded materials into a game-based revision session. Correct answers move you through the flight missions.",
      detail: "Make question practice more engaging",
      tag: "PLAY & REVISE",
    },
  ];

  const clinicalCards = [
    {
      number: "01",
      icon: "file-plus",
      title: "Structured clinical clerking",
      description: "Work through history, examination, summary, differential diagnoses, investigations and management with specialty-aware clerking templates.",
      detail: "A more organised route from history to presentation",
    },
    {
      number: "02",
      icon: "book-check",
      title: "Clinical guides",
      description: "Explore presentation-based guides across eight clinical units, with focused questions, red flags, examination priorities, differentials and investigations.",
      detail: "Medicine · Surgery · Paediatrics · O&G and more",
    },
    {
      number: "03",
      icon: "stethoscope",
      title: "Clinical simulation",
      description: "Practise with fictional patients through interactive text or voice scenarios. Review your performance, missed clues, corrections and clinical reasoning.",
      detail: "Practise the consultation, then review your approach",
    },
    {
      number: "04",
      icon: "clipboard-list",
      title: "OSCE & Viva practice",
      description: "Prepare for clinical examinations with practical and oral prompts, examiner-style teaching points and structured feedback for revision.",
      detail: "History · Examination · Communication · Viva",
    },
    {
      number: "05",
      icon: "pill",
      title: "Clinical Pharmacy",
      description: "Explore disease-to-treatment references, medicine monographs, adverse effects, dosage considerations, interaction reviews and medicine-pack verification routes.",
      detail: "Drug reference · Interactions · Authenticity · Learning",
    },
    {
      number: "06",
      icon: "users",
      title: "Your case workspace",
      description: "Keep learning cases and clerking work organised in your account. Use non-identifying information for educational practice and revision.",
      detail: "Keep your learning work together",
    },
  ];

  const collaborationCards = [
    {
      icon: "video",
      title: "Study Room",
      description: "Meet classmates in a shared online study space. Use camera and microphone tools, screen sharing, whiteboard collaboration and in-call communication to work through difficult topics together.",
      features: ["Peer study sessions", "Shared whiteboard", "Screen sharing & in-call chat"],
      tag: "LEARN TOGETHER",
    },
    {
      icon: "presentation",
      title: "Virtual Lecture Hall",
      description: "A teaching space where lecturers can host a live class, present material, use the smartboard, run quizzes and polls, review attendance and make recorded sessions available for later learning.",
      features: ["Lecturer and student controls", "Live quizzes & attendance", "Host-controlled recording"],
      tag: "TEACH & REVISIT",
    },
  ];

  const pharmacyTools = [
    { icon: "capsule", title: "Drug & disease reference", text: "Explore treatment options, reference doses, precautions and adverse effects." },
    { icon: "scan", title: "Medicine authenticity", text: "Read pack QR/barcodes and follow manufacturer or official verification routes." },
    { icon: "interactions", title: "Drug interaction review", text: "Review potential interactions, mechanisms, precautions and monitoring." },
    { icon: "book", title: "Clinical Pharmacy learning", text: "Study drug classes, prescription principles and practical pharmacology." },
  ];

  return (
    <main className="public-landing clerkme-public-home cm2-landing">
      <header className="cm2-header">
        <ClerkMeBrand caption="MEDICAL STUDY & CLINICAL PRACTICE" className="public-brand"/>
        <nav className="cm2-desktop-nav" aria-label="Main navigation">
          <a href="#study-tools">Study</a>
          <a href="#clinical-skills">Clinical skills</a>
          <a href="#live-learning">Live learning</a>
          <a href="#clinical-pharmacy">Clinical Pharmacy</a>
        </nav>
        <div className="cm2-header-actions">
          <a className="cm2-signin" href="/login/?mode=signin&v=email-auth-2">Sign in</a>
          <a className="cm2-get-started" href="/login/?mode=signup&v=email-auth-2">Get started <span>↗</span></a>
        </div>
        <details className="cm2-mobile-menu">
          <summary aria-label="Open navigation menu"><span/><span/><span/></summary>
          <nav aria-label="Mobile navigation">
            <a href="#study-tools">Study & revise</a>
            <a href="#clinical-skills">Clinical skills</a>
            <a href="#live-learning">Study Room & Lecture Hall</a>
            <a href="#clinical-pharmacy">Clinical Pharmacy</a>
            <a href="#how-it-works">How ClerkMe works</a>
            <a href="/login/?mode=signin&v=email-auth-2">Sign in</a>
            <a href="/login/?mode=signup&v=email-auth-2">Create an account</a>
          </nav>
        </details>
      </header>

      <section className="cm2-hero">
        <div className="cm2-hero-copy">
          <span className="cm2-eyebrow"><i/> BUILT FOR MEDICAL STUDENTS & CLINICAL TRAINEES</span>
          <h1>Your lectures.<br/><em>Your clinical skills.</em><br/>One connected workspace.</h1>
          <p>
            ClerkMe brings your study materials, AI-supported revision, question practice, clinical clerking,
            OSCE and Viva preparation, patient simulation and live teaching tools into one place.
            Learn the science, practise the skills and keep moving forward.
          </p>
          <div className="cm2-hero-actions">
            <a className="cm2-primary-cta" href="/login/?mode=signup&v=email-auth-2">Start learning with ClerkMe <span>↗</span></a>
            <a className="cm2-secondary-cta" href="#platform-overview">Explore the platform <span>↓</span></a>
          </div>
          <div className="cm2-hero-assurance">
            <span><i/> Free student access</span>
            <span><i/> Designed for phone & laptop</span>
            <span><i/> Study and clinical practice</span>
          </div>
          <div className="cm2-hero-stats">
            <div><strong>08</strong><span>clinical learning units</span></div>
            <div><strong>01</strong><span>connected workspace</span></div>
            <div><strong>24/7</strong><span>learn at your pace</span></div>
          </div>
        </div>

        <div className="cm2-hero-visual">
          <div className="cm2-visual-orbit cm2-orbit-one"/>
          <div className="cm2-visual-orbit cm2-orbit-two"/>
          <div className="cm2-workspace-preview">
            <div className="cm2-preview-topbar">
              <span className="cm2-window-controls"><i/><i/><i/></span>
              <span>CLERKME WORKSPACE</span>
              <b><i/> READY TO LEARN</b>
            </div>
            <div className="cm2-preview-welcome">
              <div><span>YOUR LEARNING DASHBOARD</span><strong>Make every study session count.</strong></div>
              <span className="cm2-preview-avatar">C</span>
            </div>
            <div className="cm2-preview-progress">
              <div className="cm2-preview-progress-head"><span>THIS WEEK</span><b>Keep building your streak</b></div>
              <div className="cm2-preview-progress-track"><i/></div>
              <div className="cm2-preview-progress-meta"><span>Study time</span><strong>Learn · Practise · Review</strong></div>
            </div>
            <div className="cm2-preview-grid">
              <div className="cm2-preview-tile cm2-tile-study"><span><WorkspaceIcon name="book-open"/></span><div><b>Study materials</b><small>Guides & source-based learning</small></div><i>↗</i></div>
              <div className="cm2-preview-tile cm2-tile-clinical"><span><WorkspaceIcon name="stethoscope"/></span><div><b>Clinical practice</b><small>Clerking, OSCE & simulation</small></div><i>↗</i></div>
              <div className="cm2-preview-tile cm2-tile-live"><span><WorkspaceIcon name="presentation"/></span><div><b>Live learning</b><small>Study Room & Lecture Hall</small></div><i>↗</i></div>
              <div className="cm2-preview-tile cm2-tile-pharmacy"><span><WorkspaceIcon name="pill"/></span><div><b>Clinical Pharmacy</b><small>Medicines & safety learning</small></div><i>↗</i></div>
            </div>
            <div className="cm2-preview-bottom"><span><i/> YOUR LEARNING, IN ONE PLACE</span><b>CLERKME</b></div>
          </div>
          <div className="cm2-floating-card">
            <span className="cm2-floating-icon"><WorkspaceIcon name="sparkles"/></span>
            <div><b>From lecture to practice</b><small>Learn it. Test it. Apply it.</small></div>
          </div>
        </div>
      </section>

      <section className="cm2-proof-strip" aria-label="ClerkMe platform highlights">
        <span>ONE WORKSPACE FOR</span>
        <b>STUDY & REVISION</b><i/>
        <b>CLINICAL PRACTICE</b><i/>
        <b>LIVE TEACHING</b><i/>
        <b>MEDICINE LEARNING</b>
      </section>

      <section className="cm2-intro-section" id="platform-overview">
        <div className="cm2-section-heading">
          <span className="cm2-eyebrow">MORE THAN A QUESTION BANK</span>
          <h2>Medical school asks you to do more than memorise.</h2>
          <p>You need to understand your lectures, retain important knowledge, approach clinical problems, communicate clearly and practise under exam conditions. ClerkMe connects those parts of your training.</p>
        </div>
        <div className="cm2-journey-grid">
          <article className="cm2-journey-card">
            <span className="cm2-journey-icon"><WorkspaceIcon name="book-open" size={27}/></span>
            <span className="cm2-journey-label">01 · BUILD KNOWLEDGE</span>
            <h3>Study with your own materials.</h3>
            <p>Start with your lecture notes and build detailed guides, questions, flashcards and topic-linked video learning around them.</p>
            <a href="#study-tools">Explore study tools <b>↗</b></a>
          </article>
          <article className="cm2-journey-card">
            <span className="cm2-journey-icon"><WorkspaceIcon name="stethoscope" size={27}/></span>
            <span className="cm2-journey-label">02 · DEVELOP CLINICAL SKILLS</span>
            <h3>Practise how you will work.</h3>
            <p>Move from symptoms and history-taking to examination, clinical reasoning, patient communication, OSCE and Viva practice.</p>
            <a href="#clinical-skills">Explore clinical practice <b>↗</b></a>
          </article>
          <article className="cm2-journey-card">
            <span className="cm2-journey-icon"><WorkspaceIcon name="users" size={27}/></span>
            <span className="cm2-journey-label">03 · LEARN TOGETHER</span>
            <h3>Connect with your learning community.</h3>
            <p>Study with classmates or join a lecturer-led virtual class with tools for teaching, interaction and later revision.</p>
            <a href="#live-learning">Explore live learning <b>↗</b></a>
          </article>
        </div>
      </section>

      <section className="cm2-section cm2-study-section" id="study-tools">
        <div className="cm2-section-heading cm2-heading-split">
          <div><span className="cm2-eyebrow">01 · STUDY, REVISE & REMEMBER</span><h2>Turn your lecture material into an active study system.</h2></div>
          <p>Keep your source material close while you build understanding, test recall and choose what to review next.</p>
        </div>
        <div className="cm2-feature-grid cm2-study-grid">
          {studyCards.map(item => (
            <a className="cm2-feature-card" href="/login" key={item.number}>
              <div className="cm2-feature-card-top"><span className="cm2-feature-icon"><WorkspaceIcon name={item.icon} size={22}/></span><span className="cm2-feature-number">{item.number}</span></div>
              <span className="cm2-feature-tag">{item.tag}</span>
              <h3>{item.title}</h3>
              <p>{item.description}</p>
              <span className="cm2-feature-detail">{item.detail}</span>
              <b>Explore in ClerkMe <i>↗</i></b>
            </a>
          ))}
        </div>
        <div className="cm2-study-callout">
          <div><span className="cm2-eyebrow">YOUR SOURCE STAYS AT THE CENTRE</span><h3>Learn from your lecture, then use what you have learned.</h3><p>Ask about a selected document, read the original source, generate practice questions and save revision resources in one connected flow.</p></div>
          <a href="/login/?mode=signup&v=email-auth-2">Open your study workspace <span>↗</span></a>
        </div>
      </section>

      <section className="cm2-sba-section">
        <div className="cm2-sba-copy">
          <span className="cm2-eyebrow">TRY A SAMPLE QUESTION</span>
          <h2>Check your understanding before you move on.</h2>
          <p>Use active recall to test what you know. ClerkMe supports single-best-answer practice with explanations to help you learn from every option.</p>
          <div className="cm2-sba-note"><WorkspaceIcon name="lightbulb" size={19}/><span>Try the question. Choose an answer to reveal the teaching point.</span></div>
        </div>
        <article className="cm2-sba-card" aria-label="Interactive sample single-best-answer question">
          <div className="cm2-sba-card-head"><span><i/> CLINICAL REVISION</span><b>OBSTETRICS & GYNAECOLOGY</b></div>
          <div className="cm2-sba-meta">SINGLE BEST ANSWER <span>·</span> SAMPLE QUESTION</div>
          <h3>A 26-year-old woman presents with 7 weeks of amenorrhoea, lower abdominal pain and vaginal bleeding. She is dizzy and hypotensive. What is the most likely diagnosis?</h3>
          <div className="cm2-sba-options">
            {sampleOptions.map((option, index) => (
              <button
                type="button"
                key={option}
                className={[
                  "cm2-sba-option",
                  sampleAnswer === index ? "is-selected" : "",
                  sampleAnswer !== null && index === 0 ? "is-correct" : "",
                  sampleAnswer !== null && sampleAnswer === index && index !== 0 ? "is-incorrect" : "",
                ].filter(Boolean).join(" ")}
                aria-pressed={sampleAnswer === index}
                disabled={sampleAnswer !== null}
                onClick={() => setSampleAnswer(index)}
              >
                <span>{String.fromCharCode(65 + index)}</span><strong>{option}</strong>
                <b>{sampleAnswer !== null && index === 0 ? "✓" : sampleAnswer === index && index !== 0 ? "×" : ""}</b>
              </button>
            ))}
          </div>
          {sampleAnswer !== null && (
            <div className={sampleAnswer === 0 ? "cm2-sba-feedback is-correct" : "cm2-sba-feedback is-review"} role="status">
              <strong>{sampleAnswer === 0 ? "Correct — well done." : "Review the key clinical clues."}</strong>
              <p>Amenorrhoea, abdominal pain, vaginal bleeding and haemodynamic instability raise concern for a ruptured ectopic pregnancy. This is a time-critical emergency requiring immediate resuscitation and urgent senior obstetric assessment.</p>
              <button type="button" onClick={() => setSampleAnswer(null)}>Try again <span>↻</span></button>
            </div>
          )}
          <div className="cm2-sba-foot"><span>ACTIVE RECALL</span><span>LEARN · TEST · IMPROVE</span></div>
        </article>
      </section>

      <section className="cm2-section cm2-clinical-section" id="clinical-skills">
        <div className="cm2-section-heading cm2-heading-split">
          <div><span className="cm2-eyebrow">02 · CLINICAL SKILLS & EXAM PREPARATION</span><h2>Build confidence for the ward, the OSCE station and the Viva.</h2></div>
          <p>Practise the structure of a clinical encounter and strengthen your reasoning with dedicated tools for different stages of training.</p>
        </div>
        <div className="cm2-feature-grid cm2-clinical-grid">
          {clinicalCards.map(item => (
            <a className="cm2-feature-card cm2-clinical-feature-card" href="/login" key={item.number}>
              <div className="cm2-feature-card-top"><span className="cm2-feature-icon"><WorkspaceIcon name={item.icon} size={22}/></span><span className="cm2-feature-number">{item.number}</span></div>
              <h3>{item.title}</h3>
              <p>{item.description}</p>
              <span className="cm2-feature-detail">{item.detail}</span>
              <b>Explore in ClerkMe <i>↗</i></b>
            </a>
          ))}
        </div>
        <div className="cm2-clinical-banner">
          <div><span className="cm2-eyebrow">FROM FIRST QUESTION TO CLINICAL PRESENTATION</span><h3>Make your clinical approach more structured.</h3><p>Move from presenting complaint and focused history to examination, differentials, investigations and a clear management discussion — then practise explaining your reasoning.</p></div>
          <a href="/login">Practise clinical skills <span>↗</span></a>
        </div>
      </section>

      <section className="cm2-live-section" id="live-learning">
        <div className="cm2-live-heading">
          <div><span className="cm2-eyebrow">03 · COLLABORATIVE & LIVE LEARNING</span><h2>Bring the classroom into your learning workspace.</h2></div>
          <p>ClerkMe supports both peer-to-peer study and lecturer-led sessions, with teaching tools that keep the learning experience interactive.</p>
        </div>
        <div className="cm2-live-grid">
          {collaborationCards.map((item, index) => (
            <article className={"cm2-live-card " + (index === 1 ? "cm2-live-card-featured" : "")} key={item.title}>
              <div className="cm2-live-card-head"><span className="cm2-live-icon"><WorkspaceIcon name={item.icon} size={26}/></span><span>{item.tag}</span></div>
              <h3>{item.title}</h3>
              <p>{item.description}</p>
              <div className="cm2-live-feature-list">
                {item.features.map(feature => <span key={feature}><i>✓</i>{feature}</span>)}
              </div>
              <a href="/login">Open {item.title} <b>↗</b></a>
              <div className="cm2-live-decoration" aria-hidden="true"><span/><span/><span/><i/></div>
            </article>
          ))}
        </div>
        <div className="cm2-live-bottom">
          <span><WorkspaceIcon name="messages-square" size={20}/></span>
          <div><strong>Stay connected between sessions.</strong><p>Use ClerkMe Messages to keep up with student conversations and learning connections in your workspace.</p></div>
          <a href="/login">Explore Messages <b>↗</b></a>
        </div>
      </section>

      <section className="cm2-pharmacy-section" id="clinical-pharmacy">
        <div className="cm2-pharmacy-copy">
          <span className="cm2-eyebrow">04 · A DEDICATED MEDICINE-SAFETY WORKSPACE</span>
          <h2>Clinical Pharmacy. Understand the medicine behind the treatment.</h2>
          <p>Explore an illness or a medicine, review important pharmacology and examine potential medicine interactions. The authenticity checker helps you read pack codes and follow the appropriate manufacturer or NAFDAC verification route.</p>
          <div className="cm2-pharmacy-points">
            <span><i>✓</i> Generic medicines and therapeutic options</span>
            <span><i>✓</i> Reference dosage, precautions and adverse effects</span>
            <span><i>✓</i> Interaction review and medicine-safety learning</span>
            <span><i>✓</i> QR, barcode and GS1 pack-code interpretation</span>
          </div>
          <a href="/login/?mode=signup&v=email-auth-2" className="cm2-pharmacy-cta">Explore Clinical Pharmacy <span>↗</span></a>
          <small>Medicine references are educational. QR and barcode data alone cannot prove that an individual pack is genuine. Follow the official verification service and pack instructions.</small>
        </div>
        <div className="cm2-pharmacy-panel">
          <div className="cm2-pharmacy-panel-top"><span>CLERKME · CLINICAL PHARMACY</span><b><i/> FOUR TOOLS</b></div>
          {pharmacyTools.map((item, index) => (
            <div className="cm2-pharmacy-tool" key={item.title}>
              <span className="cm2-pharmacy-tool-icon"><WorkspaceIcon name={item.icon} size={21}/></span>
              <div><strong>{item.title}</strong><p>{item.text}</p></div>
              <b>{String(index + 1).padStart(2, "0")}</b>
            </div>
          ))}
          <div className="cm2-pharmacy-panel-foot"><WorkspaceIcon name="shield" size={17}/><span>Evidence-aware learning · Responsible medicine checks</span></div>
        </div>
      </section>

      <section className="cm2-progress-section">
        <div className="cm2-progress-visual">
          <div className="cm2-progress-visual-top"><span>YOUR CLERKME PROGRESS</span><b>PERSONAL DASHBOARD</b></div>
          <div className="cm2-progress-cards">
            <div><span><WorkspaceIcon name="flame" size={17}/></span><small>STUDY STREAK</small><strong>Build a habit</strong><em>Show up consistently</em></div>
            <div><span><WorkspaceIcon name="clock" size={17}/></span><small>STUDY TIME</small><strong>See your effort</strong><em>Track focused sessions</em></div>
            <div><span><WorkspaceIcon name="award" size={17}/></span><small>PERSONAL BEST</small><strong>Notice progress</strong><em>Keep improving</em></div>
          </div>
          <div className="cm2-progress-visual-foot"><span>SMALL SESSIONS ADD UP</span><b>LEARNING THAT BUILDS</b></div>
        </div>
        <div className="cm2-progress-copy">
          <span className="cm2-eyebrow">A BETTER WAY TO STAY CONSISTENT</span>
          <h2>Make progress visible, one study session at a time.</h2>
          <p>Keep track of study time, streaks, active days and personal bests in your ClerkMe workspace. Use your activity to decide what to revisit and build a steadier study rhythm through the semester.</p>
          <a href="/login">See your learning dashboard <span>↗</span></a>
        </div>
      </section>

      <section className="cm2-how-section" id="how-it-works">
        <div className="cm2-section-heading">
          <span className="cm2-eyebrow">HOW CLERKME FITS INTO YOUR DAY</span>
          <h2>One clear route from learning to application.</h2>
          <p>Start with the task in front of you. ClerkMe gives you connected tools to move from study material to revision, then from clinical knowledge to practice.</p>
        </div>
        <div className="cm2-how-steps">
          <article><span>01</span><div><b>Bring your material</b><p>Upload a lecture or open a clinical topic you need to understand.</p></div></article>
          <article><span>02</span><div><b>Learn it properly</b><p>Read a detailed guide, ask about your source and build your revision resources.</p></div></article>
          <article><span>03</span><div><b>Test your understanding</b><p>Use SBA questions, flashcards, OSCE, Viva and simulation to practise retrieval and reasoning.</p></div></article>
          <article><span>04</span><div><b>Learn with others</b><p>Join a Study Room or attend a Virtual Lecture Hall to discuss and revisit important topics.</p></div></article>
        </div>
      </section>

      <section className="cm2-faq-section">
        <div><span className="cm2-eyebrow">A FEW THINGS TO KNOW</span><h2>Questions about ClerkMe?</h2><p>Here are a few practical details before you start.</p></div>
        <div className="cm2-faq-list">
          <details><summary>Who is ClerkMe designed for?</summary><p>ClerkMe is built for medical students and clinical trainees who want to organise study resources, practise clinical skills and learn with classmates or lecturers.</p></details>
          <details><summary>Can I use my own lecture notes?</summary><p>Yes. You can upload supported study resources and use them to create structured learning guides and practice questions. The source material remains central to the study workflow.</p></details>
          <details><summary>Can I use ClerkMe on my phone and laptop?</summary><p>Yes. ClerkMe is designed to work across phone, tablet and desktop screens. Live teaching tools may have browser-specific requirements, so supported controls are presented in the workspace.</p></details>
          <details><summary>Does ClerkMe replace a doctor, pharmacist or clinical supervisor?</summary><p>No. ClerkMe is an educational platform. AI-generated clinical and medicine content can be incomplete or inaccurate. It must be checked against current authoritative references, local guidance and appropriate supervision. Do not use the learning case workspace for identifiable patient information.</p></details>
          <details><summary>How do I get started?</summary><p>Create an account or sign in, complete your student profile and open the study or clinical workspace that matches what you want to do.</p></details>
        </div>
      </section>

      <section className="cm2-final-cta">
        <div><span className="cm2-eyebrow">YOUR NEXT STUDY SESSION STARTS HERE</span><h2>Study with structure. Practise with purpose.</h2><p>Bring your learning together with ClerkMe.</p></div>
        <a href="/login/?mode=signup&v=email-auth-2">Get started with ClerkMe <span>↗</span></a>
      </section>

      <footer className="cm2-footer">
        <div className="cm2-footer-top">
          <div className="cm2-footer-brand"><ClerkMeBrand caption="MEDICAL STUDY & CLINICAL PRACTICE" className="public-brand"/><p>A connected learning workspace for lectures, revision, clinical skills and collaborative teaching.</p></div>
          <div className="cm2-footer-links"><strong>Explore</strong><a href="#study-tools">Study & revision</a><a href="#clinical-skills">Clinical skills</a><a href="#live-learning">Live learning</a><a href="#clinical-pharmacy">Clinical Pharmacy</a></div>
          <div className="cm2-footer-links"><strong>Your account</strong><a href="/login/?mode=signin&v=email-auth-2">Sign in</a><a href="/login/?mode=signup&v=email-auth-2">Get started</a><a href="mailto:nwekenoahjerry@gmail.com">Contact ClerkMe</a></div>
          <div className="cm2-footer-links"><strong>Legal</strong><a href="/privacy-policy.html">Privacy Policy</a><a href="/terms-of-service.html">Terms of Service</a></div>
        </div>
        <div className="cm2-footer-bottom">
          <span>© {new Date().getFullYear()} ClerkMe. All rights reserved.</span>
          <p>Educational use only. AI-generated material may contain errors and should be checked against the original learning resource, current local guidance and clinical supervision. Do not upload identifiable patient information.</p>
          <span>Designed by Noah Chidindu Nweke</span>
        </div>
      </footer>
    </main>
  );
}

function formatStudyTime(seconds: number) {
  const safeSeconds = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(safeSeconds / 60);
  if (minutes === 0) return safeSeconds > 0 ? "<1m" : "0m";
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  if (hours === 0) return `${minutes}m`;
  return remainingMinutes ? `${hours}h ${remainingMinutes}m` : `${hours}h`;
}

class MessagingEntryErrorBoundary extends Component<{children: ReactNode}, {failed: boolean}> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("ClerkMe messages could not be loaded", error, info.componentStack);
  }

  render() {
    if (this.state.failed) {
      return (
        <section className="cmh-entry-state cmh-entry-error" role="alert">
          <span className="cmh-entry-error-mark" aria-hidden="true">!</span>
          <div>
            <span className="cmh-eyebrow">CLERKME CONNECT</span>
            <h1>Messages could not be opened</h1>
            <p>Your conversations and student connections are still safe. Reload this section to try again.</p>
            <button type="button" onClick={() => window.location.reload()}>Reload messaging</button>
          </div>
        </section>
      );
    }
    return this.props.children;
  }
}

export default function Home() {
  const { theme, setTheme } = useAppearance();
  const [active, setActive] = useState("overview");
  const [visitedSections, setVisitedSections] = useState<Set<string>>(() => new Set(["overview"]));
  const [messagingInitialSection, setMessagingInitialSection] = useState<"chats"|"connections">("chats");
  const [unreadMessageCount, setUnreadMessageCount] = useState(0);
  const [moreOpen, setMoreOpen] = useState(false);
  const [workspaceDrawerOpen, setWorkspaceDrawerOpen] = useState(false);
  const [workspaceDrawerPortalReady, setWorkspaceDrawerPortalReady] = useState(false);
  useEffect(() => { setWorkspaceDrawerPortalReady(true); }, []);
  const workspaceDrawerTriggerRef = useRef<HTMLButtonElement>(null);
  const workspaceDrawerCloseRef = useRef<HTMLButtonElement>(null);
  // The Ask launcher is deliberately fixed in its reserved lower-corner space.
  // Clear positions saved by the earlier draggable experiment so it cannot
  // cover the Home logo or another dashboard control.
  useEffect(() => {
    try { window.localStorage.removeItem("clerkme:ask-fab-position:v1"); } catch {}
  }, []);

  const mobileAccountCloseRef = useRef<HTMLButtonElement>(null);
  const selectSection = (id: string, messagingSection?: "chats"|"connections") => {
    // Preserve the user's scroll position when switching workspace sections.
    // A forced scrollTo(0) here caused an abrupt vertical jump on touch screens.
    setActive(id);
    setVisitedSections(current => current.has(id) ? current : new Set(current).add(id));
    if (id === "messages") setMessagingInitialSection(messagingSection || "chats");
    setShowNew(id === "clerking");
    setMoreOpen(false);
    setWorkspaceDrawerOpen(false);
  };
  useEffect(() => {
    if (!moreOpen) return;
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMoreOpen(false);
    };
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", closeOnEscape);
    mobileAccountCloseRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [moreOpen]);

  const meetingWorkspaceActive = active === "rooms" || active === "lecture-hall";
  const openWorkspaceNavigation = useCallback(() => {
    setMoreOpen(false);
    if (typeof document !== "undefined" && document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {
        // The drawer remains available from the persistent ClerkMe header.
      }).finally(() => setWorkspaceDrawerOpen(true));
      return;
    }
    setWorkspaceDrawerOpen(true);
  }, []);
  useEffect(() => {
    if (!workspaceDrawerOpen) return;
    const previousOverflow = document.body.style.overflow;
    const previousOverscroll = document.body.style.overscrollBehavior;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setWorkspaceDrawerOpen(false);
      if (event.key === "Tab") {
        const drawer = document.getElementById("clerkme-workspace-drawer");
        const controls = drawer ? Array.from(drawer.querySelectorAll<HTMLElement>('a[href],button:not([disabled])')).filter(item => item.getClientRects().length > 0) : [];
        if (!controls.length) { event.preventDefault(); return; }
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (event.shiftKey && (document.activeElement === first || !drawer?.contains(document.activeElement))) {
          event.preventDefault(); last.focus();
        } else if (!event.shiftKey && (document.activeElement === last || !drawer?.contains(document.activeElement))) {
          event.preventDefault(); first.focus();
        }
      }
    };
    document.body.style.overflow = "hidden";
    document.body.style.overscrollBehavior = "contain";
    window.addEventListener("keydown", closeOnEscape);
    workspaceDrawerCloseRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      document.body.style.overscrollBehavior = previousOverscroll;
      window.removeEventListener("keydown", closeOnEscape);
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [workspaceDrawerOpen]);


  const [osceUnit, setOsceUnit] = useState("general-medicine");
  const [osceIndex, setOsceIndex] = useState(0);
  const [osceReveal, setOsceReveal] = useState(false);
  const [osceQuestions, setOsceQuestions] = useState<QuestionBankItem[]>([]);
  const [osceQuestionsLoading, setOsceQuestionsLoading] = useState(false);
  const [osceQuestionsError, setOsceQuestionsError] = useState("");
  const [osceQuestionsRetry, setOsceQuestionsRetry] = useState(0);
  useEffect(() => {
    if (active !== "osce" || osceQuestions.length > 0) return;
    let cancelled = false;
    setOsceQuestionsLoading(true);
    setOsceQuestionsError("");
    void import("../lib/question-bank")
      .then(({ questionBank }) => {
        if (!cancelled) setOsceQuestions(questionBank);
      })
      .catch(() => {
        if (!cancelled) setOsceQuestionsError("Viva questions could not be loaded. Check your connection and try again.");
      })
      .finally(() => {
        if (!cancelled) setOsceQuestionsLoading(false);
      });
    return () => { cancelled = true; };
  }, [active, osceQuestions.length, osceQuestionsRetry]);

  const [showNew, setShowNew] = useState(false);
  const [rawClerkingNotes,setRawClerkingNotes]=useState("");
  const [organisedClerkingProse,setOrganisedClerkingProse]=useState("");
  const [organiseLoading,setOrganiseLoading]=useState(false);
  const [organiseError,setOrganiseError]=useState("");
  const [copyNotice,setCopyNotice]=useState("");
  const [organiseMissing,setOrganiseMissing]=useState<string[]>([]);
  const [organiseUnclear,setOrganiseUnclear]=useState<string[]>([]);
  const [streakData,setStreakData]=useState<{today:string;streak:number;bestStreak:number;activeDays:number;todayActive:boolean;recentDates:string[]}>({today:"",streak:0,bestStreak:0,activeDays:0,todayActive:false,recentDates:[]});
  const [timeSpentTodaySeconds,setTimeSpentTodaySeconds]=useState(0);
  const [patientName, setPatientName] = useState("");
  const [complaint, setComplaint] = useState("");
  const [saved, setSaved] = useState(false);
  const [authUser, setAuthUser] = useState<{id:string;name:string;email:string;profileComplete:number;role?:string}|null>(null);
  // Keep the student's reminder schedule aligned with the device's IANA timezone.
  // The server only writes when the timezone actually changes.
  useEffect(() => {
    if (!authUser?.id) return;
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "Africa/Lagos";
    void fetch("/api/reminders/preferences", {
      method: "PATCH",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({ timeZone })
    }).catch(() => {});
  }, [authUser?.id]);

  // Also preserve visited study/reference panels. Their data stays in memory
  // when students switch away and return, avoiding repeated API fetches.
  useEffect(() => {
    setVisitedSections(current => current.has(active) ? current : new Set(current).add(active));
  }, [active]);

  const refreshUnreadMessages = useCallback(async () => {
    try {
      const response = await fetch("/api/messages", { credentials: "same-origin", cache: "no-store", headers: { "Accept": "application/json" } });
      if (!response.ok) return;
      const data = await response.json() as { totalUnreadCount?: number };
      const count = Number(data.totalUnreadCount);
      if (Number.isFinite(count)) setUnreadMessageCount(Math.max(0, count));
    } catch {
      // Keep the last known unread count while temporarily offline.
    }
  }, []);
  useEffect(() => {
    if (!authUser?.id) { setUnreadMessageCount(0); return; }
    let stopped = false;
    let inFlight = false;
    const refresh = () => {
      if (stopped || inFlight || document.visibilityState !== "visible") return;
      inFlight = true;
      void refreshUnreadMessages().finally(() => { inFlight = false; });
    };
    refresh();
    const interval = window.setInterval(refresh, 8000);
    window.addEventListener("focus", refresh);
    window.addEventListener("clerkme:messages-unread-refresh", refresh);
    const onVisibility = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stopped = true;
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("clerkme:messages-unread-refresh", refresh);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [authUser?.id, refreshUnreadMessages]);
  useEffect(() => {
    if (active === "messages") void refreshUnreadMessages();
  }, [active, refreshUnreadMessages]);
  useEffect(() => {
    if (!authUser) return;
    const url = new URL(window.location.href);
    const openTarget = url.searchParams.get("open");
    if (openTarget === "flashcards") {
      setActive("flashcards");
      setVisitedSections(current => current.has("flashcards") ? current : new Set(current).add("flashcards"));
    } else if (openTarget === "messages" || openTarget === "connections") {
      setActive("messages");
      setMessagingInitialSection(openTarget === "connections" ? "connections" : "chats");
    } else if (openTarget === "rooms") {
      setActive("rooms");
      setVisitedSections(current => current.has("rooms") ? current : new Set(current).add("rooms"));
    } else if (openTarget === "lecture-hall") {
      setActive("lecture-hall");
      setVisitedSections(current => current.has("lecture-hall") ? current : new Set(current).add("lecture-hall"));
    } else return;
    url.searchParams.delete("open");
    window.history.replaceState({}, "", url.pathname + url.search + url.hash);
  }, [authUser?.id]);
  const [resumeStudy, setResumeStudy] = useState<{materialId:string;title:string;unit:string;tab:string;lastOpenedAt:number}|null>(null);
  const [timeGreeting, setTimeGreeting] = useState("Hello");
  useEffect(() => {
    const updateGreeting = () => {
      // Use the visitor's device timezone, not the server's timezone.
      const hour = new Date().getHours();
      setTimeGreeting(hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening");
    };
    updateGreeting();
    const interval = window.setInterval(updateGreeting, 60 * 1000);
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") updateGreeting();
    };
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, []);
  useEffect(() => {
    if (!authUser?.id) { setResumeStudy(null); return; }
    const storageKey = "clerkme:last-study:" + authUser.id;
    const readSavedStudy = () => {
      try {
        const raw = window.localStorage.getItem(storageKey);
        if (!raw) { setResumeStudy(null); return; }
        const saved = JSON.parse(raw) as Record<string, unknown>;
        if (
          typeof saved.materialId === "string" && saved.materialId.length > 0 &&
          typeof saved.title === "string" && saved.title.length > 0 &&
          typeof saved.unit === "string" && saved.unit.length > 0 &&
          ["summary","source","questions","ask"].includes(String(saved.tab)) &&
          Number.isFinite(Number(saved.lastOpenedAt))
        ) {
          setResumeStudy({
            materialId: saved.materialId,
            title: saved.title,
            unit: saved.unit,
            tab: String(saved.tab),
            lastOpenedAt: Number(saved.lastOpenedAt)
          });
        } else {
          setResumeStudy(null);
        }
      } catch { setResumeStudy(null); }
    };
    const onStudyProgress = (event: Event) => {
      const detail = (event as CustomEvent<{materialId?:string;title?:string;unit?:string;tab?:string;lastOpenedAt?:number;cleared?:boolean}>).detail;
      if (detail?.cleared) { setResumeStudy(null); return; }
      if (!detail || typeof detail.materialId !== "string" || typeof detail.title !== "string" ||
          typeof detail.unit !== "string" || typeof detail.lastOpenedAt !== "number" ||
          !["summary","source","questions","ask"].includes(String(detail.tab))) return;
      setResumeStudy(detail as {materialId:string;title:string;unit:string;tab:string;lastOpenedAt:number});
    };
    readSavedStudy();
    window.addEventListener("storage", readSavedStudy);
    window.addEventListener("clerkme:study-progress", onStudyProgress);
    return () => {
      window.removeEventListener("storage", readSavedStudy);
      window.removeEventListener("clerkme:study-progress", onStudyProgress);
    };
  }, [authUser?.id]);

  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<ClerkMeInstallPromptEvent | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const cachedAuthSessionRef = useRef(false);
  const [authError, setAuthError] = useState("");
  const [authSessionExpired, setAuthSessionExpired] = useState(false);
  const [apiError, setApiError] = useState("");
  const [showSignOutConfirm, setShowSignOutConfirm] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");
  const signOutTriggerRef = useRef<HTMLButtonElement>(null);
  const confirmSignOutButtonRef = useRef<HTMLButtonElement>(null);
  const [caseList, setCaseList] = useState<Array<{id:string;title:string;case_reference:string;specialty:string;presenting_complaint:string;status:string;updated_at:string}>>([]);
  const [saving, setSaving] = useState(false);
  const [selectedSpecialty, setSelectedSpecialty] = useState("general-medicine");
  const [clerkingFrameworks, setClerkingFrameworks] = useState<Record<string, UnitClerkingFramework> | null>(null);
  const [clerkingFrameworksLoading, setClerkingFrameworksLoading] = useState(false);
  const [clerkingFrameworksError, setClerkingFrameworksError] = useState("");
  const [clerkingFrameworksRetry, setClerkingFrameworksRetry] = useState(0);
  useEffect(() => {
    if (active !== "clerking" || !showNew || clerkingFrameworks) return;
    let cancelled = false;
    setClerkingFrameworksLoading(true);
    setClerkingFrameworksError("");
    void import("../lib/unit-clerking")
      .then(({ unitClerkingFrameworks }) => {
        if (!cancelled) setClerkingFrameworks(unitClerkingFrameworks);
      })
      .catch(() => {
        if (!cancelled) setClerkingFrameworksError("Specialty guidance could not be loaded. Check your connection and try again.");
      })
      .finally(() => {
        if (!cancelled) setClerkingFrameworksLoading(false);
      });
    return () => { cancelled = true; };
  }, [active, showNew, clerkingFrameworks, clerkingFrameworksRetry]);
  const clerkingFormRef = useRef<HTMLDivElement>(null);
  const selectedTemplate = templates.find(template => template.id === selectedSpecialty) || templates[0];
  const selectedTemplateFramework = clerkingFrameworks?.[selectedSpecialty];
  const firstName = authUser?.name?.trim().split(/\s+/)[0] || "there";
  const learningWeek = useMemo(() => {
    if (!streakData.today) return [];
    const today = new Date(streakData.today + "T00:00:00Z");
    const monday = new Date(today);
    monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
    const activeDates = new Set(streakData.recentDates || []);
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date(monday);
      date.setUTCDate(monday.getUTCDate() + index);
      const key = date.toISOString().slice(0, 10);
      return {
        key,
        label: new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" }).format(date),
        active: activeDates.has(key),
        today: key === streakData.today
      };
    });
  }, [streakData.today, streakData.recentDates]);
  const [hpc, setHpc] = useState("");
  const [pastHistory, setPastHistory] = useState("");
  const [medications, setMedications] = useState("");
  const [allergies, setAllergies] = useState("");
  const [familyHistory, setFamilyHistory] = useState("");
  const [socialHistory, setSocialHistory] = useState("");
  const [systemsReview, setSystemsReview] = useState("");
  const [vitals, setVitals] = useState("");
  const [examination, setExamination] = useState("");
  const [assessment, setAssessment] = useState("");
  const [differentials, setDifferentials] = useState("");
  const [plan, setPlan] = useState("");
  useEffect(() => {
    // Keep the browser-native web-app installation prompt available to Account settings.
    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setDeferredInstallPrompt(event as ClerkMeInstallPromptEvent);
    };
    const onInstalled = () => setDeferredInstallPrompt(null);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).then(registration => {
        void registration.update().catch(() => {});
      }).catch(() => {
        // ClerkMe remains usable if service-worker updates are unavailable.
      });
    }
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const checkAuthSession = useCallback(async (background = false) => {
    const returning = hasReturningSessionHint();
    if (!background) setAuthLoading(true);
    setAuthError("");
    setAuthSessionExpired(false);
    try {
      const response = await fetch("/api/auth/me", {
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Accept": "application/json" }
      });
      if (response.status === 401) {
        setAuthUser(null);
        clearCachedVerifiedUser();
        cachedAuthSessionRef.current = false;
        if (returning) {
          setAuthSessionExpired(true);
          setAuthError("ClerkME recognises this as a returning workspace, but its secure sign-in could not be restored. Sign in again to reopen your account. Your saved learning materials and progress remain attached to your account.");
        }
        return;
      }
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data?.error || "ClerkME could not verify your sign-in. Please try again.");
      }
      if (!data?.user || typeof data.user.id !== "string") {
        throw new Error("ClerkME received an incomplete session response. Please try again.");
      }
      rememberVerifiedSession(data.user);
      cachedAuthSessionRef.current = true;
      setAuthSessionExpired(false);
      setAuthUser(data.user);
    } catch (error) {
      // A cached identity keeps the interface steady during a temporary network
      // failure. Every private API still validates the HttpOnly cookie itself.
      if (!background || !cachedAuthSessionRef.current) {
        setAuthError(error instanceof Error
          ? error.message
          : "We could not verify your sign-in. Check your connection and try again.");
      }
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useLayoutEffect(() => {
    const cachedUser = readCachedVerifiedUser();
    if (cachedUser) {
      cachedAuthSessionRef.current = true;
      setAuthUser(cachedUser);
      setAuthLoading(false);
      void checkAuthSession(true);
      return;
    }
    cachedAuthSessionRef.current = false;
    void checkAuthSession();
  }, [checkAuthSession]);

  // A full-page login redirect can inherit the login form's scroll offset on
  // mobile browsers. Reset only when returning from a successful sign-in,
  // before the first workspace paint; never fight the user's later scrolling.
  useLayoutEffect(() => {
    try {
      if (window.sessionStorage.getItem("clerkme:reset-scroll-after-login") !== "1") return;
      window.sessionStorage.removeItem("clerkme:reset-scroll-after-login");
      const previousRestoration = window.history.scrollRestoration;
      window.history.scrollRestoration = "manual";
      window.scrollTo(0, 0);
      requestAnimationFrame(() => {
        window.history.scrollRestoration = previousRestoration;
      });
    } catch {
      window.scrollTo(0, 0);
    }
  }, []);

  // Warm the two meeting workspaces during idle time after sign-in. This
  // downloads their lazy UI chunks and opens CDN connections before a student
  // taps Study Rooms or Lecture Hall, without mounting either workspace or
  // starting its network polling in the background.
  useEffect(() => {
    if (!authUser?.id) return;
    let cancelled = false;
    let idleHandle: number | undefined;
    let timerHandle: number | undefined;
    const warmMeetingWorkspaces = () => {
      if (cancelled) return;
      const origins = [
        "https://cdn.jsdelivr.net",
        "https://unpkg.com",
        "https://api.realtime.cloudflare.com",
        "https://rtk-assets.realtime.cloudflare.com"
      ];
      for (const origin of origins) {
        if (document.querySelector('link[rel="preconnect"][href="' + origin + '"]')) continue;
        const link = document.createElement("link");
        link.rel = "preconnect";
        link.href = origin;
        link.crossOrigin = "anonymous";
        document.head.appendChild(link);
      }
      void Promise.allSettled([loadStudyRooms(), loadLectureHall()]);
    };
    const idleWindow = window as Window & {
      requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    };
    if (idleWindow.requestIdleCallback) {
      idleHandle = idleWindow.requestIdleCallback(warmMeetingWorkspaces, { timeout: 4500 });
    } else {
      timerHandle = window.setTimeout(warmMeetingWorkspaces, 1800);
    }
    return () => {
      cancelled = true;
      if (idleHandle !== undefined) idleWindow.cancelIdleCallback?.(idleHandle);
      if (timerHandle !== undefined) window.clearTimeout(timerHandle);
    };
  }, [authUser?.id]);

  // Do not force a scroll reset when authentication completes.
  // The session gate is not a scroll container, so Home should mount at the
  // browser's natural top position without a second scroll/viewport correction.
  // Repeated scrollTo calls here caused a visible down-then-up movement on
  // mobile browsers while the address bar and visual viewport were settling.

  // Online status is a short-lived heartbeat, not a permanent profile flag.
  // Hidden tabs stop pinging so peers naturally see the student as offline.
  useEffect(() => {
    if (!authUser) return;
    let stopped = false;
    let inFlight = false;
    const heartbeat = () => {
      if (stopped || inFlight || document.visibilityState !== "visible") return;
      inFlight = true;
      fetch("/api/messages/presence", {
        method: "POST", credentials: "same-origin",
        headers: { "Accept": "application/json" },
        keepalive: true
      }).catch(() => {}).finally(() => { inFlight = false; });
    };
    heartbeat();
    const interval = window.setInterval(heartbeat, 30000);
    const onVisibilityChange = () => { if (document.visibilityState === "visible") heartbeat(); };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      stopped = true;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [authUser?.id]);

  useEffect(() => {
    if (!authUser) return;
    fetch("/api/activity", { method: "POST", credentials: "same-origin" })
      .then(response => response.ok ? response.json() : null)
      .then(data => {
        if (!data) return;
        setStreakData(data);
        setTimeSpentTodaySeconds(current => Math.max(current, Number(data.timeSpentTodaySeconds) || 0));
      })
      .catch(() => {});
  }, [authUser]);

  // Measure foreground, recently-active workspace time across every section.
  // Only whole active seconds are sent to D1; idle/background time is excluded.
  useEffect(() => {
    if (!authUser) return;
    let pendingSeconds = 0;
    let lastInteractionAt = Date.now();
    let lastTickAt = Date.now();
    let flushing = false;
    let disposed = false;
    const idleThresholdMs = 120_000;

    const markActive = () => { lastInteractionAt = Date.now(); };
    const flushPending = (keepalive = false) => {
      if (flushing || pendingSeconds < 1) return;
      const seconds = Math.min(pendingSeconds, 120);
      pendingSeconds -= seconds;
      flushing = true;
      fetch("/api/activity", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seconds }),
        keepalive,
      })
        .then(response => {
          if (!response.ok) throw new Error("Activity time could not be saved.");
          return response.json();
        })
        .then(data => {
          if (!disposed && Number.isFinite(Number(data?.timeSpentTodaySeconds))) {
            setTimeSpentTodaySeconds(current => Math.max(current, Number(data.timeSpentTodaySeconds)));
          }
        })
        .catch(() => { pendingSeconds += seconds; })
        .finally(() => {
          flushing = false;
          if (pendingSeconds >= 60) flushPending();
        });
    };

    const tick = () => {
      const now = Date.now();
      const elapsedSeconds = Math.round((now - lastTickAt) / 1000);
      lastTickAt = now;
      if (
        document.visibilityState === "visible" &&
        now - lastInteractionAt <= idleThresholdMs &&
        elapsedSeconds >= 1 &&
        elapsedSeconds <= 30
      ) {
        pendingSeconds += elapsedSeconds;
        setTimeSpentTodaySeconds(current => current + elapsedSeconds);
        if (pendingSeconds >= 60) flushPending();
      }
    };

    const onVisibilityChange = () => {
      lastTickAt = Date.now();
      if (document.visibilityState === "hidden") {
        flushPending(true);
      } else {
        markActive();
      }
    };
    const onPageHide = () => flushPending(true);
    const interval = window.setInterval(tick, 15_000);
    document.addEventListener("pointerdown", markActive, { passive: true });
    document.addEventListener("pointermove", markActive, { passive: true });
    document.addEventListener("keydown", markActive);
    document.addEventListener("touchstart", markActive, { passive: true });
    document.addEventListener("scroll", markActive, { passive: true, capture: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);

    return () => {
      clearInterval(interval);
      document.removeEventListener("pointerdown", markActive);
      document.removeEventListener("pointermove", markActive);
      document.removeEventListener("keydown", markActive);
      document.removeEventListener("touchstart", markActive);
      document.removeEventListener("scroll", markActive, true);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
      flushPending(true);
      disposed = true;
    };
  }, [authUser]);
  useEffect(() => {
    if (!showSignOutConfirm) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setShowSignOutConfirm(false);
        setSignOutError("");
      }
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleEscape);
    confirmSignOutButtonRef.current?.focus();
    return () => {
      window.removeEventListener("keydown", handleEscape);
      document.body.style.overflow = previousOverflow;
      signOutTriggerRef.current?.focus();
    };
  }, [showSignOutConfirm]);

  const confirmSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setSignOutError("");
    try {
      const response = await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
      });
      if (!response.ok) throw new Error("Sign out could not be completed. Please try again.");
      rememberExplicitSignOut();
      window.location.assign("/login");
    } catch (error) {
      setSignOutError(error instanceof Error ? error.message : "Sign out could not be completed. Please try again.");
      setSigningOut(false);
    }
  };

  useEffect(() => {
    const navigate = (event: Event) => {
      const section = (event as CustomEvent<{section?: string}>).detail?.section;
      if (section && navItems.some(([, id]) => id === section)) {
        setActive(section);
        setShowNew(section === "clerking");
        setMoreOpen(false);
      }
    };
    window.addEventListener("clerkme:navigate", navigate);
    return () => window.removeEventListener("clerkme:navigate", navigate);
  }, []);
  const loadCases = async () => { const r = await fetch("/api/cases"); if (r.status === 401) { window.location.href = "/login"; return; } const d = await r.json(); if (r.ok) setCaseList(d.cases || []); else setApiError(d.error || "Could not load cases."); };
  useEffect(() => { if (active === "patients" && authUser) loadCases(); }, [active, authUser]);
  const saveCase = async () => { if (!authUser) { window.location.href = "/login"; return; } setSaving(true); setApiError(""); try { const r = await fetch("/api/cases", { method:"POST", headers:{"Content-Type":"application/json"}, credentials:"same-origin", body:JSON.stringify({caseReference:patientName,title:"Clinical case " + patientName,presentingComplaint:complaint,specialty:selectedSpecialty,history:{historyOfPresentingComplaint:hpc,pastMedicalAndSurgicalHistory:pastHistory,medicationHistory:medications,allergies,familyHistory,socialHistory,reviewOfSystems:systemsReview,rawClerkingNotes,formattedProse:organisedClerkingProse},examination:{vitalSigns:vitals,findings:examination},assessment:{clinicalSummary:assessment,differentialDiagnoses:differentials},plan:{managementPlan:plan}}) }); const d=await r.json(); if (!r.ok) throw new Error(d.error || "Could not save case."); setSaved(true); setActive("patients"); await loadCases(); } catch(e) { setApiError(e instanceof Error ? e.message : "Could not save case."); } finally { setSaving(false); } };

  const resetClerkingDraft = () => {
    setPatientName("");
    setComplaint("");
    setRawClerkingNotes("");
    setOrganisedClerkingProse("");
    setOrganiseError("");
    setOrganiseMissing([]);
    setOrganiseUnclear([]);
    setHpc("");
    setPastHistory("");
    setMedications("");
    setAllergies("");
    setFamilyHistory("");
    setSocialHistory("");
    setSystemsReview("");
    setVitals("");
    setExamination("");
    setAssessment("");
    setDifferentials("");
    setPlan("");
    setApiError("");
    setCopyNotice("");
    setSaved(false);
  };

  const startClerking = (specialty = "general-medicine") => {
    resetClerkingDraft();
    setSelectedSpecialty(specialty);
    setActive("clerking");
    setShowNew(true);
    setMoreOpen(false);
  };

  useEffect(() => {
    if (active !== "clerking" || !showNew) return;
    const frame = window.requestAnimationFrame(() => {
      clerkingFormRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [active, showNew, selectedSpecialty]);
  const organiseClerking = async () => {
    setOrganiseLoading(true); setOrganiseError(""); setOrganisedClerkingProse(""); setOrganiseMissing([]); setOrganiseUnclear([]);
    try {
      const r = await fetch("/api/learning/organise", { method:"POST", headers:{"Content-Type":"application/json"}, credentials:"same-origin", body:JSON.stringify({unit:selectedSpecialty,complaint,notes:rawClerkingNotes}) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Could not organise the notes.");
      fetch("/api/activity",{method:"POST",credentials:"same-origin"}).catch(()=>{});
      setOrganisedClerkingProse(d.prose || "");
      setOrganiseMissing(Array.isArray(d.missingInformation) ? d.missingInformation : []);
      setOrganiseUnclear(Array.isArray(d.unclearOrContradictory) ? d.unclearOrContradictory : []);
    } catch(e) { setOrganiseError(e instanceof Error ? e.message : "Could not organise the notes."); }
    finally { setOrganiseLoading(false); }
  };

  const copyOrganisedProse = async () => {
    if (!organisedClerkingProse) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard access is unavailable.");
      await navigator.clipboard.writeText(organisedClerkingProse);
      setCopyNotice("Organised history copied to your clipboard.");
    } catch {
      window.prompt("Copy the organised clinical history below:", organisedClerkingProse);
      setCopyNotice("Use the copy prompt to copy your organised history.");
    }
  };

  // Do not flash the public landing over an authenticated session. While the
  // first session check is pending, keep the page visually still; returning
  // users with a verified display cache see Home immediately while the
  // HttpOnly cookie is revalidated in the background.
  const mobileDock = (
    <nav className="mobile-dock" aria-label="Main navigation">
      <button type="button" className={active==="overview"?"mobile-dock-item active":"mobile-dock-item"} onClick={()=>selectSection("overview")} aria-current={active==="overview"?"page":undefined}>
        <span><WorkspaceIcon name="home"/></span><small>Home</small>
      </button>
      <button type="button" className={active==="clerking"?"mobile-dock-item active":"mobile-dock-item"} onClick={()=>selectSection("clerking")} aria-current={active==="clerking"?"page":undefined}>
        <span><WorkspaceIcon name="file-plus"/></span><small>Clerk</small>
      </button>
      <button type="button" className={["study","materials","flashcards","videos","osce","qbank","game","rooms","lecture-hall"].includes(active)?"mobile-dock-item active":"mobile-dock-item"} onClick={()=>selectSection("study")} aria-current={["study","materials","flashcards","videos","osce","qbank","game","rooms","lecture-hall"].includes(active)?"page":undefined}>
        <span><WorkspaceIcon name="book-open"/></span><small>Study</small>
      </button>
      <button type="button" className={active==="messages"?"mobile-dock-item active":"mobile-dock-item"} onClick={()=>selectSection("messages")} aria-current={active==="messages"?"page":undefined} aria-label={unreadMessageCount > 0 ? "Messages, " + unreadMessageCount + " unread" : "Messages"}>
        <span className="message-dock-icon-wrap"><WorkspaceIcon name="messages-square"/>{unreadMessageCount > 0 && <span className="unread-message-badge" aria-hidden="true">{unreadMessageCount > 9 ? "9+" : unreadMessageCount}</span>}</span><small>Messages</small>
      </button>
      <button type="button" className={moreOpen||active==="you"?"mobile-dock-item active":"mobile-dock-item"} onClick={()=>setMoreOpen(true)} aria-expanded={moreOpen} aria-controls="mobile-account-sheet">
        <span className="mobile-dock-avatar">{authUser?.name?.[0] || "C"}</span><small>You</small>
      </button>
    </nav>
  );

  if (authLoading) return null;
  if (authError) return <SessionCheckOverlay error={authError} onRetry={checkAuthSession} signInRequired={authSessionExpired}/>;
  if (!authUser) return <PublicLanding/>;
  if(authUser.profileComplete !== 1) return <main className="profile-required-screen"><ClerkMeBrand caption="CLINICAL LEARNING WORKSPACE" className="public-brand"/><section><span className="eyebrow">ONE QUICK SETUP</span><h1>Complete your student profile</h1><p>Add your university, level and location to unlock your private learning workspace.</p><a className="primary-button" href="/profile?setup=1">Complete my profile <span>→</span></a></section></main>;

  return (
    <main className={"app-shell" + (active === "ask" ? " ask-workspace-shell" : active === "overview" ? " home-overview-shell" : "") + (meetingWorkspaceActive ? " meeting-workspace-shell" : "")}>
      {meetingWorkspaceActive && workspaceDrawerPortalReady && typeof document !== "undefined" ? createPortal(<>
        {workspaceDrawerOpen && <button type="button" className="workspace-drawer-scrim" onClick={() => setWorkspaceDrawerOpen(false)} aria-label="Close workspace navigation"/>}
        <aside id="clerkme-workspace-drawer" className={"sidebar" + (meetingWorkspaceActive ? " workspace-navigation-drawer" + (workspaceDrawerOpen ? " is-open" : "") : "")} aria-label="ClerkMe workspace navigation" aria-hidden={meetingWorkspaceActive && !workspaceDrawerOpen ? true : undefined} role={meetingWorkspaceActive ? "dialog" : undefined} aria-modal={meetingWorkspaceActive && workspaceDrawerOpen ? true : undefined}>
        <ClerkMeBrand caption="CLINICAL COMPANION" href="#overview" className="workspace-brand" onClick={() => selectSection("overview")}/>
        <nav className="nav-list" aria-label="Workspace navigation">
          <div className="nav-section-label">CLINICAL WORK</div>
          {navItems.slice(0,6).map(([label, id, icon]) => (
            <button type="button" key={id} className={active === id ? "nav-item active" : "nav-item"} onClick={() => selectSection(id)} aria-label={id === "messages" && unreadMessageCount > 0 ? "Messages, " + unreadMessageCount + " unread" : label} title={id === "messages" && unreadMessageCount > 0 ? "Messages · " + unreadMessageCount + " unread" : label} aria-current={active === id ? "page" : undefined}>
              <span className="nav-icon"><WorkspaceIcon name={icon}/></span><span className="nav-label">{label}</span>
              {id === "clerking" && <span className="nav-plus">+</span>}
            </button>
          ))}
          <div className="nav-section-label nav-section-spaced">STUDY & PRACTISE</div>
          {navItems.slice(6, 15).map(([label, id, icon]) => (
            <button type="button" key={id} className={active === id ? "nav-item active" : "nav-item"} onClick={() => selectSection(id)} aria-label={label} title={label} aria-current={active === id ? "page" : undefined}>
              <span className="nav-icon"><WorkspaceIcon name={icon}/></span><span className="nav-label">{label}</span>
            </button>
          ))}
          <button type="button" className="nav-item ask-nav-item" onClick={() => selectSection("ask")} aria-label="Ask ClerkME" title="Ask ClerkME" aria-current={undefined}>
            <span className="nav-icon"><img className="ask-nav-brand-icon" src="/clerkme-mark-navy.svg" alt="" width={21} height={21} decoding="async"/></span><span className="nav-label">Ask ClerkME</span>
          </button>
          <div className="nav-section-label nav-section-spaced">MESSAGES</div>
          {navItems.slice(15, 16).map(([label, id, icon]) => (
            <button type="button" key={id} className={active === id ? "nav-item active" : "nav-item"} onClick={() => selectSection(id)} aria-label={label} title={label} aria-current={active === id ? "page" : undefined}>
              <span className="nav-icon"><WorkspaceIcon name={icon}/>{id === "messages" && unreadMessageCount > 0 && <span className="unread-message-badge" aria-hidden="true">{unreadMessageCount > 9 ? "9+" : unreadMessageCount}</span>}</span><span className="nav-label">{label}</span>
            </button>
          ))}
          <div className="nav-section-label nav-section-spaced">ACCOUNT</div>
          {navItems.slice(16).map(([label, id, icon]) => (
            <button type="button" key={id} className={active === id ? "nav-item active" : "nav-item"} onClick={() => selectSection(id)} aria-label={label} title={label} aria-current={active === id ? "page" : undefined}>
              <span className="nav-icon"><WorkspaceIcon name={icon}/></span><span className="nav-label">{label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="upgrade-card"><div className="upgrade-icon">◉</div><strong>Learn with confidence</strong><p>Build your clinical skills, one patient at a time.</p><button onClick={() => selectSection("guides")}>Explore guides <span>↗</span></button></div>
        </div>
        {meetingWorkspaceActive && <button ref={workspaceDrawerCloseRef} type="button" className="workspace-drawer-close" onClick={() => setWorkspaceDrawerOpen(false)} aria-label="Close workspace navigation"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button>}
      </aside>
      </>, document.body) : <aside id="clerkme-workspace-drawer" className={"sidebar" + (meetingWorkspaceActive ? " workspace-navigation-drawer" + (workspaceDrawerOpen ? " is-open" : "") : "")} aria-label="ClerkMe workspace navigation" aria-hidden={meetingWorkspaceActive && !workspaceDrawerOpen ? true : undefined} role={meetingWorkspaceActive ? "dialog" : undefined} aria-modal={meetingWorkspaceActive && workspaceDrawerOpen ? true : undefined}>
        <ClerkMeBrand caption="CLINICAL COMPANION" href="#overview" className="workspace-brand" onClick={() => selectSection("overview")}/>
        <nav className="nav-list" aria-label="Workspace navigation">
          <div className="nav-section-label">CLINICAL WORK</div>
          {navItems.slice(0,6).map(([label, id, icon]) => (
            <button type="button" key={id} className={active === id ? "nav-item active" : "nav-item"} onClick={() => selectSection(id)} aria-label={id === "messages" && unreadMessageCount > 0 ? "Messages, " + unreadMessageCount + " unread" : label} title={id === "messages" && unreadMessageCount > 0 ? "Messages · " + unreadMessageCount + " unread" : label} aria-current={active === id ? "page" : undefined}>
              <span className="nav-icon"><WorkspaceIcon name={icon}/></span><span className="nav-label">{label}</span>
              {id === "clerking" && <span className="nav-plus">+</span>}
            </button>
          ))}
          <div className="nav-section-label nav-section-spaced">STUDY & PRACTISE</div>
          {navItems.slice(6, 15).map(([label, id, icon]) => (
            <button type="button" key={id} className={active === id ? "nav-item active" : "nav-item"} onClick={() => selectSection(id)} aria-label={label} title={label} aria-current={active === id ? "page" : undefined}>
              <span className="nav-icon"><WorkspaceIcon name={icon}/></span><span className="nav-label">{label}</span>
            </button>
          ))}
          <button type="button" className={active === "ask" ? "nav-item active ask-nav-item" : "nav-item ask-nav-item"} onClick={() => selectSection("ask")} aria-label="Ask ClerkME" title="Ask ClerkME" aria-current={active === "ask" ? "page" : undefined}>
            <span className="nav-icon"><img className="ask-nav-brand-icon" src="/clerkme-mark-navy.svg" alt="" width={21} height={21} decoding="async"/></span><span className="nav-label">Ask ClerkME</span>
          </button>
          <div className="nav-section-label nav-section-spaced">MESSAGES</div>
          {navItems.slice(15, 16).map(([label, id, icon]) => (
            <button type="button" key={id} className={active === id ? "nav-item active" : "nav-item"} onClick={() => selectSection(id)} aria-label={label} title={label} aria-current={active === id ? "page" : undefined}>
              <span className="nav-icon"><WorkspaceIcon name={icon}/>{id === "messages" && unreadMessageCount > 0 && <span className="unread-message-badge" aria-hidden="true">{unreadMessageCount > 9 ? "9+" : unreadMessageCount}</span>}</span><span className="nav-label">{label}</span>
            </button>
          ))}
          <div className="nav-section-label nav-section-spaced">ACCOUNT</div>
          {navItems.slice(16).map(([label, id, icon]) => (
            <button type="button" key={id} className={active === id ? "nav-item active" : "nav-item"} onClick={() => selectSection(id)} aria-label={label} title={label} aria-current={active === id ? "page" : undefined}>
              <span className="nav-icon"><WorkspaceIcon name={icon}/></span><span className="nav-label">{label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="upgrade-card"><div className="upgrade-icon">◉</div><strong>Learn with confidence</strong><p>Build your clinical skills, one patient at a time.</p><button onClick={() => selectSection("guides")}>Explore guides <span>↗</span></button></div>
        </div>
        {meetingWorkspaceActive && <button ref={workspaceDrawerCloseRef} type="button" className="workspace-drawer-close" onClick={() => setWorkspaceDrawerOpen(false)} aria-label="Close workspace navigation"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button>}
      </aside>}

      {meetingWorkspaceActive && workspaceDrawerPortalReady && typeof document !== "undefined"
        ? createPortal(mobileDock, document.body)
        : mobileDock}
      {moreOpen && <div className="mobile-more-scrim" onClick={()=>setMoreOpen(false)}>
        <section id="mobile-account-sheet" className="mobile-more-panel mobile-account-sheet" role="dialog" aria-modal="true" aria-label="Your ClerkME account and tools" onClick={event=>event.stopPropagation()}>
          <div className="mobile-account-sheet-topline"><span>YOUR CLERKME</span><button ref={mobileAccountCloseRef} type="button" onClick={()=>setMoreOpen(false)} aria-label="Close account menu">×</button></div>
          <button type="button" className="mobile-account-profile" onClick={()=>selectSection("you")}>
            <span className="mobile-account-avatar">{authUser?.name?.[0] || "C"}</span>
            <span className="mobile-account-profile-copy"><strong>{authUser?.name || "Medical student"}</strong><small>{authUser?.email || "Your student account"}</small><em>Profile & settings <b>→</b></em></span>
            <span className="mobile-account-profile-arrow">›</span>
          </button>
          <div className="mobile-account-section-heading"><strong>Clinical workspace</strong><span>Patient care and clinical skills</span></div>
          <div className="mobile-account-tool-grid">
            <button type="button" className="mobile-account-tool" onClick={()=>selectSection("guides")}><span className="mobile-account-tool-icon clinical"><WorkspaceIcon name="book-check"/></span><strong>Clinical guides</strong></button>
            <button type="button" className="mobile-account-tool" onClick={()=>selectSection("patients")}><span className="mobile-account-tool-icon cases"><WorkspaceIcon name="users"/></span><strong>My cases</strong></button>
            <button type="button" className="mobile-account-tool" onClick={()=>selectSection("simulation")}><span className="mobile-account-tool-icon clinical"><WorkspaceIcon name="stethoscope"/></span><strong>Clinical simulation</strong></button>
            <button type="button" className="mobile-account-tool" onClick={()=>selectSection("clinical-pharmacy")}><span className="mobile-account-tool-icon clinical"><WorkspaceIcon name="pill"/></span><strong>Clinical Pharmacy</strong></button>
          </div>
          <div className="mobile-account-section-heading"><strong>Study & practise</strong><span>Resources built for your learning</span></div>
          <div className="mobile-account-tool-grid">
            <button type="button" className="mobile-account-tool" onClick={()=>selectSection("rooms")}><span className="mobile-account-tool-icon video"><WorkspaceIcon name="video"/></span><strong>Study Rooms</strong></button>
            <button type="button" className="mobile-account-tool" onClick={()=>selectSection("lecture-hall")}><span className="mobile-account-tool-icon video"><WorkspaceIcon name="presentation"/></span><strong>Lecture Hall</strong></button>
            <button type="button" className="mobile-account-tool" onClick={()=>selectSection("study")}><span className="mobile-account-tool-icon questions"><WorkspaceIcon name="book-open"/></span><strong>Study home</strong></button>
            <button type="button" className="mobile-account-tool" onClick={()=>selectSection("materials")}><span className="mobile-account-tool-icon clinical"><WorkspaceIcon name="folder-open"/></span><strong>My materials</strong></button>
            <button type="button" className="mobile-account-tool" onClick={()=>selectSection("flashcards")}><span className="mobile-account-tool-icon questions"><WorkspaceIcon name="layers"/></span><strong>Flashcards</strong></button>
            <button type="button" className="mobile-account-tool" onClick={()=>selectSection("videos")}><span className="mobile-account-tool-icon video"><WorkspaceIcon name="play-square"/></span><strong>YouTube library</strong></button>
            <button type="button" className="mobile-account-tool" onClick={()=>selectSection("osce")}><span className="mobile-account-tool-icon osce"><WorkspaceIcon name="clipboard-list"/></span><strong>OSCE & Viva</strong></button>
            <button type="button" className="mobile-account-tool" onClick={()=>selectSection("qbank")}><span className="mobile-account-tool-icon questions"><WorkspaceIcon name="list-checks"/></span><strong>Question bank</strong></button>
            <button type="button" className="mobile-account-tool" onClick={()=>selectSection("game")}><span className="mobile-account-tool-icon flight"><WorkspaceIcon name="plane"/></span><strong>Flight Academy</strong></button>
          </div>
        </section>
      </div>}

      <section className={active === "overview" ? "main-area home-dashboard-active" : "main-area"}>
        <header className="topbar">
          {meetingWorkspaceActive && <button ref={workspaceDrawerTriggerRef} type="button" className="workspace-drawer-trigger" onClick={openWorkspaceNavigation} aria-label="Open ClerkMe main navigation" aria-expanded={workspaceDrawerOpen} aria-controls="clerkme-workspace-drawer" title="Open ClerkMe Home and tools"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg><span>ClerkMe menu</span></button>}
          {active === "ask" ? (
            <button
              type="button"
              className="brand clerkme-brand mobile-brand ask-home-brand"
              onClick={() => selectSection("overview")}
              aria-label="Go to ClerkMe Home"
              title="Go to Home"
            >
              <img className="clerkme-brand-icon" src="/clerkme-mark-navy.svg" alt="" aria-hidden="true" width={44} height={44} decoding="async"/>
              <span className="clerkme-brand-copy"><strong>ClerkMe</strong></span>
            </button>
          ) : <ClerkMeBrand href="#overview" className="mobile-brand" onClick={() => selectSection("overview")}/>} 
          <div className="breadcrumb">Workspace <span>/</span> <strong>{navItems.find(x => x[1] === active)?.[0] || (active === "ask" ? "Ask ClerkME" : active === "study" ? "Study tools" : "Home")}</strong></div>
          <div className="top-actions">
            {authUser && <NotificationCenter onNavigate={selectSection}/>}
            <button type="button" className="avatar small-avatar account-avatar-button" onClick={() => { if (window.matchMedia("(max-width:760px)").matches) setMoreOpen(true); else selectSection("you"); }} aria-label="Open account settings">{authUser?.name?.[0] || "C"}</button>
          </div>
        </header>
        {active !== "ask" && active !== "messages" && active !== "rooms" && active !== "lecture-hall" && (
          <button
            type="button"
            className="ask-clerkme-fab"
            onClick={() => selectSection("ask")}
            aria-label="Open Ask ClerkME"
            title="Open Ask ClerkME"
          >
            <span className="ask-clerkme-fab-icon"><img src="/clerkme-mark-navy.svg" alt="" width={36} height={36} decoding="async"/></span>
            <span className="ask-clerkme-fab-label">Ask ClerkME</span>
          </button>
        )}
        <div className={(active === "rooms" || active === "lecture-hall") ? "content study-rooms-workspace-content-hidden" : active === "ask" ? "content ask-clerkme-content" : "content"}>
          {active !== "ask" && active !== "messages" && active !== "rooms" && active !== "lecture-hall" && <FocusMusicPlayer inVideoLibrary={active === "videos"}/>}
{active === "ask" && <AskClerkMePanel userKey={authUser.id} userName={authUser.name?.trim().split(/\s+/)[0] || ""} onBack={() => selectSection("overview")}/>} 
{active === "overview" && <>
<div className="home-dashboard-card home-dashboard-refresh">
<section className="home-compact-header" aria-label="Welcome to your ClerkME workspace">
  <div className="home-welcome-copy">
    <span className="home-hero-kicker">YOUR CLINICAL WORKSPACE</span>
    <h1>{timeGreeting}, {firstName}.</h1>
    <p className="home-hero-subtitle">{resumeStudy ? "Lovely to have you back. Your last study session is ready." : "Your clinical learning space is ready. Choose a topic and make today’s progress count."}</p>
    
  </div>
  <div className="home-welcome-mascot" aria-hidden="true">
    <span className="home-welcome-bubble">Hi, {firstName}!</span>
    <svg viewBox="0 0 180 170" role="presentation" focusable="false">
      <defs>
        <linearGradient id="mascot-aura" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#EEF5FC"/>
          <stop offset="1" stopColor="#C9DDF1"/>
        </linearGradient>
        <linearGradient id="mascot-coat" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FFFFFF"/>
          <stop offset="1" stopColor="#E7EFF8"/>
        </linearGradient>
        <linearGradient id="mascot-skin" x1="0" y1="0" x2="0.8" y2="1">
          <stop offset="0" stopColor="#F4CBAA"/>
          <stop offset="1" stopColor="#DFA982"/>
        </linearGradient>
        <filter id="mascot-shadow" x="-30%" y="-30%" width="160%" height="170%">
          <feDropShadow dx="0" dy="5" stdDeviation="4" floodColor="#173A63" floodOpacity=".16"/>
        </filter>
      </defs>
      <circle cx="91" cy="89" r="72" fill="url(#mascot-aura)"/>
      <circle cx="91" cy="89" r="62" fill="none" stroke="#FFFFFF" strokeOpacity=".7" strokeWidth="1.5" strokeDasharray="3 6"/>
      <path d="M25 48l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill="#D8A642"/>
      <path d="M151 79l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="#88A9CD"/>
      <circle cx="143" cy="37" r="4" fill="#D8A642"/>
      <circle cx="35" cy="113" r="3" fill="#8EB1D5"/>
      <ellipse cx="91" cy="158" rx="48" ry="6" fill="#173A63" opacity=".12"/>
      <g filter="url(#mascot-shadow)">
        
        <path d="M43 166c2-30 16-47 48-47s46 17 48 47z" fill="#244A78"/>
        <path d="M57 117c7-7 20-11 34-11s27 4 34 11l12 49H45z" fill="url(#mascot-coat)" stroke="#91A9C4" strokeWidth="1.7"/>
        <path d="M77 108l14 17 14-17 8 58H69z" fill="#315D8A"/>
        <path d="M77 109l14 16-11 13-13-24zM105 109l-14 16 11 13 13-24z" fill="#FFFFFF" stroke="#9CB3CC" strokeWidth="1.4"/>
        <path d="M91 126v34" stroke="#A7BACF" strokeWidth="1.5"/>
        <circle cx="91" cy="145" r="2.1" fill="#D8A642"/>
        
        <path d="M54 124c-9 8-13 19-13 31" fill="none" stroke="#E5B18E" strokeWidth="12" strokeLinecap="round"/>
        <path d="M39 151l-1 8" stroke="#E5B18E" strokeWidth="8" strokeLinecap="round"/>
        <rect x="16" y="119" width="34" height="40" rx="6" fill="#FFFFFF" stroke="#8FA9C5" strokeWidth="1.8"/>
        <rect x="23" y="125" width="20" height="4" rx="2" fill="#DCE8F5"/>
        <path d="M25 138h15M25 144h11" stroke="#8BA4C0" strokeWidth="2" strokeLinecap="round"/>
        <path d="M30 151l3 3 6-7" fill="none" stroke="#2D8D83" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/>
        
        <path d="M128 125c12-8 16-18 14-30" fill="none" stroke="#E5B18E" strokeWidth="12" strokeLinecap="round"/>
        <g className="home-mascot-wave">
          <path d="M141 99c-1-8 1-15 3-20" fill="none" stroke="#E5B18E" strokeWidth="11" strokeLinecap="round"/>
          <path d="M140 82l-2-10M144 80l1-12M148 81l5-9" fill="none" stroke="#E5B18E" strokeWidth="5" strokeLinecap="round"/>
        </g>
        
        <path d="M72 119v12c0 11 8 18 19 18s19-7 19-18v-12" fill="none" stroke="#2D8D83" strokeWidth="3.2" strokeLinecap="round"/>
        <path d="M91 149v5" stroke="#2D8D83" strokeWidth="3" strokeLinecap="round"/>
        <circle cx="91" cy="157" r="5.4" fill="#E4B45C" stroke="#A77C32" strokeWidth="1.3"/>
        <rect x="111" y="126" width="13" height="17" rx="2.5" fill="#EAF2FA" stroke="#91A9C4" strokeWidth="1"/>
        <path d="M117.5 130v9M113 134.5h9" stroke="#D8A642" strokeWidth="2" strokeLinecap="round"/>
        
        <path d="M82 98h18v18c0 6-18 6-18 0z" fill="url(#mascot-skin)"/>
        <ellipse cx="91" cy="67" rx="29" ry="34" fill="url(#mascot-skin)" stroke="#C58E70" strokeWidth="1"/>
        <path d="M62 66c-3-24 10-43 30-43 21 0 33 16 29 41-4-4-8-10-10-18-11 8-25 12-44 10z" fill="#173A63"/>
        <path d="M64 48c8-15 19-22 33-21 10 1 18 6 23 16-15-4-28-3-39 4-7 4-12 7-18 8z" fill="#244A78"/>
        <path d="M65 58c-4 2-5 8-3 13 2 5 6 7 9 6" fill="#E7B38F"/>
        <path d="M117 58c4 2 5 8 3 13-2 5-6 7-9 6" fill="#E7B38F"/>
        <path d="M77 65q5-4 10 0M96 65q5-4 10 0" fill="none" stroke="#65483C" strokeWidth="2" strokeLinecap="round"/>
        <ellipse cx="82" cy="72" rx="2.4" ry="3" fill="#173A63"/>
        <ellipse cx="101" cy="72" rx="2.4" ry="3" fill="#173A63"/>
        <circle cx="72" cy="82" r="4" fill="#D98E7F" opacity=".25"/>
        <circle cx="110" cy="82" r="4" fill="#D98E7F" opacity=".25"/>
        <path d="M85 88q6 6 13 0" fill="none" stroke="#A85F50" strokeWidth="2.6" strokeLinecap="round"/>
        <path d="M87 93q4 2 8 0" fill="none" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round"/>
      </g>
      <path d="M65 113l-9 7 8 9M117 113l9 7-8 9" fill="none" stroke="#A8BED6" strokeWidth="1.5" strokeLinecap="round"/>
    </svg>
  </div>
</section>

<div className="home-progress-cards" role="group" aria-label="Your learning progress">
  <article className="home-progress-card home-progress-streak">
    <span className="home-progress-icon"><WorkspaceIcon name="flame"/></span>
    <div className="home-progress-copy"><strong>{streakData.streak}</strong><span>Current streak</span></div>
  </article>
  <article className="home-progress-card home-progress-time">
    <span className="home-progress-icon"><WorkspaceIcon name="clock"/></span>
    <div className="home-progress-copy"><strong>{formatStudyTime(timeSpentTodaySeconds)}</strong><span>Study time today</span></div>
  </article>
  <article className="home-progress-card home-progress-best">
    <span className="home-progress-icon"><WorkspaceIcon name="award"/></span>
    <div className="home-progress-copy"><strong>{streakData.bestStreak}</strong><span>Best streak</span></div>
  </article>
</div>

<section className={"home-resume-card" + (resumeStudy ? "" : " is-empty")} aria-label="Continue learning">
  <span className="home-resume-icon" aria-hidden="true"><WorkspaceIcon name={resumeStudy ? (resumeStudy.tab === "questions" ? "list-checks" : "book-open") : "folder-open"}/></span>
  <div className="home-resume-copy">
    <span className="home-resume-kicker">{resumeStudy ? "PICK UP WHERE YOU LEFT OFF" : "YOUR NEXT STUDY SESSION"}</span>
    <h2>{resumeStudy ? resumeStudy.title : "Ready for your next topic?"}</h2>
    <p>{resumeStudy
      ? (resumeStudy.unit.startsWith("custom:") ? resumeStudy.unit.slice(7) : clinicalUnits.find(item => item.id === resumeStudy.unit)?.name || resumeStudy.unit)
        + " · " + (resumeStudy.tab === "questions" ? "Practice questions" : resumeStudy.tab === "source" ? "Original file" : resumeStudy.tab === "ask" ? "Ask ClerkME" : "Study guide")
        + " · Last opened " + (Date.now() - resumeStudy.lastOpenedAt < 60_000 ? "just now" : Date.now() - resumeStudy.lastOpenedAt < 3_600_000 ? Math.floor((Date.now() - resumeStudy.lastOpenedAt) / 60_000) + " min ago" : Date.now() - resumeStudy.lastOpenedAt < 86_400_000 ? Math.floor((Date.now() - resumeStudy.lastOpenedAt) / 3_600_000) + " hr ago" : new Intl.DateTimeFormat("en-GB", { day:"numeric", month:"short" }).format(new Date(resumeStudy.lastOpenedAt)))
      : "Open a saved lecture, build a detailed study guide or practise exam-style questions."}</p>
  </div>
  <button type="button" className="home-resume-button" onClick={() => selectSection("materials")}>{resumeStudy ? "Continue" : "Materials"} <span aria-hidden="true">→</span></button>
</section>

<section className="home-quick-start" aria-label="Quick study actions">
  <div className="home-section-heading">
    <div><span className="eyebrow">YOUR WORKSPACE</span><h2>Quick actions</h2></div>
  </div>
  <div className="home-action-grid">
    <button type="button" className="home-action-card home-action-materials" onClick={()=>selectSection("materials")}><span className="home-action-icon"><WorkspaceIcon name="folder-open"/></span><span className="home-action-card-copy"><strong>My materials</strong></span><span className="home-action-arrow" aria-hidden="true">→</span></button>
    <button type="button" className="home-action-card home-action-qbank" onClick={()=>selectSection("qbank")}><span className="home-action-icon"><WorkspaceIcon name="list-checks"/></span><span className="home-action-card-copy"><strong>Question bank</strong></span><span className="home-action-arrow" aria-hidden="true">→</span></button>
    <button type="button" className="home-action-card home-action-videos" onClick={()=>selectSection("videos")}><span className="home-action-icon"><WorkspaceIcon name="play-square"/></span><span className="home-action-card-copy"><strong>Video library</strong></span><span className="home-action-arrow" aria-hidden="true">→</span></button>
    <button type="button" className="home-action-card home-action-clinical" onClick={()=>startClerking()}><span className="home-action-icon"><WorkspaceIcon name="stethoscope"/></span><span className="home-action-card-copy"><strong>Clinical practice</strong></span><span className="home-action-arrow" aria-hidden="true">→</span></button>
  </div>
</section>

</div>
</>}{active === "study" && <>
            <div className="page-intro study-hub-intro">
              <div className="eyebrow">YOUR STUDY WORKSPACE</div>
              <h1>Study</h1>
              <p>Your lectures, flashcards, questions and exam practice — together in one place.</p>
            </div>

            {resumeStudy && <section className="study-hub-resume" aria-label="Continue studying">
              <span className="study-hub-resume-icon" aria-hidden="true"><WorkspaceIcon name={resumeStudy.tab === "questions" ? "list-checks" : "book-open"}/></span>
              <div className="study-hub-resume-copy">
                <span>CONTINUE STUDYING</span>
                <strong>{resumeStudy.title}</strong>
                <small>{resumeStudy.unit.startsWith("custom:") ? resumeStudy.unit.slice(7) : clinicalUnits.find(item => item.id === resumeStudy.unit)?.name || resumeStudy.unit} · {resumeStudy.tab === "questions" ? "Practice questions" : resumeStudy.tab === "source" ? "Original lecture file" : resumeStudy.tab === "ask" ? "Ask ClerkME" : "Study guide"}</small>
              </div>
              <button type="button" className="study-hub-resume-button" onClick={()=>selectSection("materials")}>Resume <span aria-hidden="true">→</span></button>
            </section>}

            <div className="study-hub-section-heading">
              <div><h2>Core study tools</h2><p>Start with the resources and revision methods you use most.</p></div>
            </div>
            <div className="study-hub-primary-grid">
              <button type="button" className="study-hub-card" onClick={()=>selectSection("materials")}>
                <span className="study-hub-card-icon high-yield"><WorkspaceIcon name="folder-open"/></span>
                <span className="study-hub-card-copy"><strong>My Materials</strong><small>Open your uploaded lectures, detailed study guides, original files, lecture questions and source-based Ask ClerkME.</small></span>
                <span className="study-hub-card-link">Open my library <b aria-hidden="true">→</b></span>
              </button>
              <button type="button" className="study-hub-card" onClick={()=>selectSection("flashcards")}>
                <span className="study-hub-card-icon quiz"><WorkspaceIcon name="layers"/></span>
                <span className="study-hub-card-copy"><strong>Flashcards</strong><small>Build active recall and strengthen memory for key facts, clinical features, differentials, investigations and management.</small></span>
                <span className="study-hub-card-link">Review flashcards <b aria-hidden="true">→</b></span>
              </button>
              <button type="button" className="study-hub-card" onClick={()=>selectSection("qbank")}>
                <span className="study-hub-card-icon videos"><WorkspaceIcon name="list-checks"/></span>
                <span className="study-hub-card-copy"><strong>Question Bank</strong><small>Practise single-best-answer questions from your uploaded lectures and the clinical question bank, with explanations.</small></span>
                <span className="study-hub-card-link">Practise questions <b aria-hidden="true">→</b></span>
              </button>
            </div>

            <div className="study-hub-section-heading study-hub-more-heading">
              <div><h2>More ways to learn & practise</h2><p>Use video teaching and practical exam formats to apply what you know.</p></div>
            </div>
            <div className="study-hub-secondary-grid">
              <button type="button" className="study-hub-format-card" onClick={()=>selectSection("videos")}>
                <span className="study-hub-format-icon"><WorkspaceIcon name="play-square"/></span>
                <span><strong>Video library</strong><small>Discover relevant lectures and watch supported videos inside ClerkME.</small></span><b aria-hidden="true">→</b>
              </button>
              <button type="button" className="study-hub-format-card" onClick={()=>selectSection("osce")}>
                <span className="study-hub-format-icon"><WorkspaceIcon name="clipboard-list"/></span>
                <span><strong>OSCE & Viva</strong><small>Work through clinical prompts and reveal examiner-style teaching points.</small></span><b aria-hidden="true">→</b>
              </button>
              <button type="button" className="study-hub-format-card" onClick={()=>selectSection("game")}>
                <span className="study-hub-format-icon flight"><WorkspaceIcon name="plane"/></span>
                <span><strong>Flight Academy</strong><small>Test your recall through adaptive, unit- and lecture-based questions.</small></span><b aria-hidden="true">→</b>
              </button>
            </div>

            <div className="study-hub-section-heading study-hub-more-heading">
              <div><h2>Study together</h2><p>Meet classmates and learn collaboratively in a shared space.</p></div>
            </div>
            <div className="study-hub-secondary-grid study-hub-collaboration-grid">
              <button type="button" className="study-hub-format-card" onClick={()=>selectSection("rooms")}>
                <span className="study-hub-format-icon"><WorkspaceIcon name="video"/></span>
                <span><strong>Study Rooms</strong><small>Create or join a focused live study room with classmates.</small></span>
                <b aria-hidden="true">→</b>
              </button>
              <button type="button" className="study-hub-format-card" onClick={()=>selectSection("lecture-hall")}>
                <span className="study-hub-format-icon"><WorkspaceIcon name="presentation"/></span>
                <span><strong>Lecture Hall</strong><small>Host or join a live lecture and present learning materials.</small></span>
                <b aria-hidden="true">→</b>
              </button>
            </div>
          </>}
          
          {active === "you" && <>
            <div className="page-intro">
              <div className="eyebrow">ACCOUNT & PREFERENCES</div>
              <h1>Account & settings</h1>
              <p>Manage your academic profile and personalise your ClerkME workspace.</p>
            </div>

            <section className="panel you-account-panel" aria-label="Account overview">
              <div className="you-account-avatar">{authUser?.name?.trim()?.[0]?.toUpperCase() || "C"}</div>
              <div className="you-account-details">
                <span className="eyebrow">ACCOUNT OVERVIEW</span>
                <strong>{authUser?.name || "Medical student"}</strong>
                <small>{authUser?.email || "Your ClerkME account"}</small>
                <span className={authUser?.profileComplete === 1 ? "you-account-status is-complete" : "you-account-status is-incomplete"}>{authUser?.profileComplete === 1 ? "✓ Academic profile complete" : "Finish your academic profile"}</span>
              </div>
              <div className="you-account-actions">
                <a className="you-profile-link" href="/profile">{authUser?.profileComplete === 1 ? "Manage profile" : "Complete profile"} <span aria-hidden="true">→</span></a>
                {authUser?.role === "admin" && <a className="you-profile-link admin-account-link" href="/admin/">Open admin dashboard <span aria-hidden="true">→</span></a>}
              </div>
            </section>
            <div className="account-settings-section-heading"><div><span className="eyebrow">PREFERENCES & ACCESS</span><h2>Manage your settings</h2></div><p>Make your learning space feel right for you.</p></div>

            <section className="account-settings-grid" aria-label="Account settings">
              <article className="panel account-settings-group">
                <div className="account-settings-group-heading"><span className="account-settings-icon">◎</span><div><h3>Personal & academic profile</h3><p>Keep your student information accurate and up to date.</p></div></div>
                <a className="you-setting-action" href="/profile">
                  <span className="account-settings-row-icon" aria-hidden="true">✎</span>
                  <span><strong>Student profile</strong><small>Name, university, level, location and career interests.</small></span>
                  <span className="you-action-label">Edit profile <b aria-hidden="true">→</b></span>
                </a>
                {authUser?.role === "admin" && <a className="you-setting-action" href="/admin/">
                  <span className="account-settings-row-icon" aria-hidden="true">▦</span>
                  <span><strong>Administration</strong><small>Manage the ClerkMe platform.</small></span>
                  <span className="you-action-label">Open dashboard <b aria-hidden="true">→</b></span>
                </a>}
              </article>
              <article className="panel account-settings-group">
                <div className="account-settings-group-heading"><span className="account-settings-icon">◐</span><div><h3>Appearance</h3><p>Choose the display that feels most comfortable for study.</p></div></div>
                <div className="appearance-options" role="group" aria-label="Choose ClerkMe appearance">
                  <button type="button" className="appearance-option" aria-pressed={theme === "light"} onClick={() => setTheme("light")}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42M17.65 17.65l1.42 1.42M2 12h2M20 12h2M4.93 19.07l1.42-1.42M17.65 6.35l1.42-1.42"/></svg>
                    <span>Light</span>
                  </button>
                  <button type="button" className="appearance-option" aria-pressed={theme === "dark"} onClick={() => setTheme("dark")}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M20.5 14.1A8.5 8.5 0 0 1 9.9 3.5 8.6 8.6 0 1 0 20.5 14.1Z"/></svg>
                    <span>Dark</span>
                  </button>
                  <button type="button" className="appearance-option" aria-pressed={theme === "system"} onClick={() => setTheme("system")}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></svg>
                    <span>System</span>
                  </button>
                </div>
                <p className="appearance-help">Your choice is saved to your account and follows you across devices. System uses your device setting.</p>
              </article>
              <InstallAppAction promptEvent={deferredInstallPrompt} onPromptConsumed={() => setDeferredInstallPrompt(null)}/>
              <ReminderSettings/>
              <article className="panel account-settings-group account-support-group">
                <div className="account-settings-group-heading"><span className="account-settings-icon" aria-hidden="true">?</span><div><h3>Help & support</h3><p>Need a hand? Contact the ClerkMe support team directly.</p></div></div>
                <WhatsAppSupportLink />
              </article>
            </section>
            <div className="account-session-footer">
              <span className="account-session-copy"><strong>Signed in securely</strong><small>Sign out when you are using a shared or public device.</small></span>
              <button ref={signOutTriggerRef} type="button" className="account-signout-button" disabled={signingOut} onClick={() => { setSignOutError(""); setShowSignOutConfirm(true); }}>Sign out</button>
            </div>
          </>}
          
{active === "clerking" && <><div className="page-intro"><div className="eyebrow">PATIENT ASSESSMENT</div><h1>Clinical clerking</h1><p>Choose a structured template and organise your patient encounter.</p></div><div className="template-grid">{templates.map(t => <article className={showNew && selectedSpecialty === t.id ? "template-card template-card-selected" : "template-card"} key={t.id}><span className="template-icon large">{t.icon}</span><span className="template-tag">{t.tag}</span><h3>{t.title}</h3><p>{t.detail}</p><button type="button" className="template-use-button" onClick={() => startClerking(t.id)}>{showNew && selectedSpecialty === t.id ? "Selected template ✓" : "Use template →"}</button></article>)}</div>{showNew && <div className="form-panel" ref={clerkingFormRef} tabIndex={-1}><div className="panel-heading"><div><span className="eyebrow">SELECTED TEMPLATE · {selectedTemplate.tag}</span><h3>{selectedTemplate.title}</h3><p>Use a non-identifying study reference. Do not enter patient names, hospital numbers or contact details.</p></div><button type="button" className="close-button" aria-label="Close clerking form" onClick={() => setShowNew(false)}>×</button></div>
            {clerkingFrameworksLoading && <p className="auth-message" role="status" aria-live="polite">Loading specialty guidance…</p>}
            {clerkingFrameworksError && <div className="auth-error" role="alert"><p>{clerkingFrameworksError}</p><button type="button" className="text-link" onClick={()=>setClerkingFrameworksRetry(value=>value+1)}>Try again</button></div>}
            {selectedTemplateFramework && <div className="selected-template-context"><strong>{selectedTemplateFramework.title} focus</strong><p>{selectedTemplateFramework.overview}</p><div><span>Specialty-specific sections</span><ul>{selectedTemplateFramework.unitSections.map(section => <li key={section.title}>{section.title}</li>)}</ul></div></div>}
            <div className="clerking-note-panel"><div className="clerking-note-heading"><div><span className="eyebrow">CLERKING NOTE ORGANISER</span><h3>Organise rough notes into a clear clinical history</h3><p>Upload a document or paste your notes. ClerkMe will arrange the information you provide and identify details that still need to be checked.</p></div><span className="upload-icon">✎</span></div>
              <label className="slide-file-picker"><span>⇧</span><span><strong>Upload existing clerking notes</strong><small>{STUDY_FILE_TYPES} · remove names and hospital identifiers first</small></span><input type="file" accept={STUDY_FILE_ACCEPT} onChange={async e=>{const file=e.target.files?.[0];if(!file)return;setOrganiseError("");try{const {extractStudyFile}=await import("../lib/file-text");const extracted=await extractStudyFile(file);setRawClerkingNotes(extracted.text);}catch(err){setOrganiseError(err instanceof Error?err.message:"Could not read that file.");}}}/></label>
              <label>Paste or edit your raw clerking notes<textarea rows={7} value={rawClerkingNotes} onChange={e=>setRawClerkingNotes(e.target.value)} placeholder="Paste your rough notes here: presenting complaint, chronology, associated symptoms, relevant negatives, past history, medications, examination and assessment…"/></label>
              <button className="primary-button" onClick={organiseClerking} disabled={organiseLoading||rawClerkingNotes.trim().length<30}>{organiseLoading?"Organising your clerking…":"Organise into clinical prose"} <span>→</span></button>
              {organiseError&&<p className="auth-error">{organiseError}</p>}
              {organisedClerkingProse&&<div className="organised-prose"><div className="panel-heading"><h3>Organised clinical history</h3><button type="button" className="text-link" onClick={copyOrganisedProse}>Copy prose</button></div><pre>{organisedClerkingProse}</pre>{copyNotice&&<p className="copy-status" role="status">{copyNotice}</p>}{organiseMissing.length>0&&<div className="prose-followups"><strong>Information still to obtain</strong><ul>{organiseMissing.map((item,i)=><li key={i}>{item}</li>)}</ul></div>}{organiseUnclear.length>0&&<div className="prose-followups"><strong>Unclear or conflicting details to verify</strong><ul>{organiseUnclear.map((item,i)=><li key={i}>{item}</li>)}</ul></div>}<small>Check every sentence against the original notes before using or saving this write-up. ClerkMe does not add missing clinical facts.</small></div>}
            </div>
            <label>Patient study identifier<input value={patientName} onChange={e => setPatientName(e.target.value)} placeholder="e.g. Case 001"/></label><label>Presenting complaint<input value={complaint} onChange={e => setComplaint(e.target.value)} placeholder="e.g. Fever for 5 days"/></label>
            <div className="clerking-section-title">01 · HISTORY OF PRESENTING COMPLAINT</div>
            <label>History of presenting complaint<textarea value={hpc} onChange={e=>setHpc(e.target.value)} placeholder="Onset, duration, progression, character, associated symptoms, aggravating and relieving factors, relevant negatives…" rows={4}/></label>
            <div className="clerking-fields"><label>Past medical and surgical history<textarea value={pastHistory} onChange={e=>setPastHistory(e.target.value)} rows={3}/></label><label>Medication history<textarea value={medications} onChange={e=>setMedications(e.target.value)} rows={3}/></label><label>Allergies<textarea value={allergies} onChange={e=>setAllergies(e.target.value)} rows={2}/></label><label>Family history<textarea value={familyHistory} onChange={e=>setFamilyHistory(e.target.value)} rows={2}/></label><label>Social history<textarea value={socialHistory} onChange={e=>setSocialHistory(e.target.value)} rows={2}/></label><label>Review of systems<textarea value={systemsReview} onChange={e=>setSystemsReview(e.target.value)} rows={3}/></label></div>
            <div className="clerking-section-title">02 · PHYSICAL EXAMINATION</div>
            <label>Vital signs<textarea value={vitals} onChange={e=>setVitals(e.target.value)} placeholder="BP, pulse, respiratory rate, temperature, SpO₂, weight…" rows={2}/></label>
            <label>Examination findings<textarea value={examination} onChange={e=>setExamination(e.target.value)} placeholder="General examination and relevant systemic examination findings…" rows={4}/></label>
            <div className="clerking-section-title">03 · CLINICAL ASSESSMENT</div>
            <label>Clinical summary<textarea value={assessment} onChange={e=>setAssessment(e.target.value)} rows={3}/></label>
            <label>Differential diagnoses<textarea value={differentials} onChange={e=>setDifferentials(e.target.value)} rows={3}/></label>
            <div className="clerking-section-title">04 · PLAN</div>
            <label>Investigation and management plan<textarea value={plan} onChange={e=>setPlan(e.target.value)} rows={4}/></label>
            <button className="primary-button" onClick={saveCase} disabled={!patientName.trim() || !complaint.trim() || saving}>{saving ? "Saving…" : "Save case securely"} <span>→</span></button>{apiError && <p className="auth-error">{apiError}</p>}{saved && <p className="success-note">Your case has been saved to your account.</p>}{!authUser && <p className="auth-message">Sign in is required to save cases. <a href="/login">Sign in with Google</a>.</p>}</div>}</>}

          {active === "patients" && <><div className="page-intro"><div className="eyebrow">PRIVATE CASE LIBRARY</div><h1>My cases</h1><p>Cases are visible only to the account that created them.</p></div><button className="primary-button" onClick={loadCases}>Refresh cases</button>{!authUser ? <div className="empty-state"><p>Sign in to view your saved cases.</p><a className="sign-in-link" href="/login">Sign in with Google</a></div> : <div className="panel case-library">{caseList.length ? caseList.map(c=><div className="template-row" key={c.id}><span className="template-icon">▤</span><span className="template-info"><strong>{c.title} · {c.case_reference}</strong><small>{c.specialty} · {c.presenting_complaint}</small></span><span className="template-tag">{c.status}</span></div>) : <div className="empty-state"><p>No saved cases yet. Start your first clerking.</p><button className="primary-button" onClick={() => startClerking()}>Start a clerking →</button></div>}</div>}</> }
          {(active === "guides" || visitedSections.has("guides")) && <div className="workspace-preserved-panel" hidden={active !== "guides"}><ClinicalGuides/></div>}
          {(active === "clinical-pharmacy" || visitedSections.has("clinical-pharmacy")) && <div className="workspace-preserved-panel" hidden={active !== "clinical-pharmacy"}><ClinicalPharmacy isActive={active === "clinical-pharmacy"}/></div>}
          {(active === "materials" || visitedSections.has("materials")) && <div className="workspace-preserved-panel" hidden={active !== "materials"}><MaterialsPanel userKey={authUser.id}/></div>}
          {(active === "flashcards" || visitedSections.has("flashcards")) && <div className="workspace-preserved-panel" hidden={active !== "flashcards"}><FlashcardsPanel userKey={authUser.id}/></div>}
          {(active === "videos" || visitedSections.has("videos")) && <div className="workspace-preserved-panel" hidden={active !== "videos"}><VideoLibraryPanel/></div>}
          {(active === "osce" || visitedSections.has("osce")) && <div className="workspace-preserved-panel" hidden={active !== "osce"}>
            <div className="page-intro"><div className="eyebrow">PRACTICAL EXAM PREPARATION</div><h1>OSCE & Viva practice</h1><p>Use unit-specific clinical prompts to practise your reasoning and oral presentation.</p></div>
            <div className="learning-toolbar"><label>Choose your unit<select value={osceUnit} onChange={e=>{setOsceUnit(e.target.value);setOsceIndex(0);setOsceReveal(false);}}>{clinicalUnits.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</select></label><p>Read the stem, formulate your answer aloud, then reveal the teaching points.</p></div>
            {osceQuestionsLoading || (osceQuestions.length === 0 && !osceQuestionsError)
              ? <p className="osce-loading" role="status" aria-live="polite">Loading viva questions…</p>
              : osceQuestionsError
                ? <div className="osce-load-error" role="alert"><p>{osceQuestionsError}</p><button type="button" className="secondary-button" onClick={()=>setOsceQuestionsRetry(value=>value+1)}>Try again</button></div>
                : (()=>{const qs=osceQuestions.filter(q=>q.unit===osceUnit);const q=qs.length?qs[osceIndex%qs.length]:null;return q?<div className="osce-card"><div className="question-topline"><span>VIVA STATION {String(osceIndex+1).padStart(2,"0")}</span><span>{q.topic} · {q.level}</span></div><h2>{q.q}</h2><p className="osce-instruction">Before revealing the answer, state your most likely answer and explain your clinical reasoning as if presenting to an examiner.</p><button className="primary-button" onClick={()=>setOsceReveal(v=>!v)}>{osceReveal?"Hide teaching points":"Reveal teaching points"} <span>→</span></button>{osceReveal&&<div className="guide-section"><h3>Examiner's teaching points</h3><p><strong>Best answer:</strong> {q.o[q.a]}</p><p>{q.e}</p></div>}<button className="secondary-button" onClick={()=>{setOsceIndex(i=>i+1);setOsceReveal(false);}}>Next viva prompt →</button></div>:<p>No prompts are available for this unit yet.</p>;})()}
          </div>}
          {active === "game" && <><div className="page-intro"><div className="eyebrow">SUBJECT- AND MATERIAL-ADAPTIVE LEARNING</div><h1>Flight simulator</h1><p>Practise with questions from your selected subject and uploaded study materials.</p></div><AdaptiveFlightGame onOpenMaterials={()=>setActive("materials")}/></>}
          {active === "simulation" && <ClinicalSimulation/>}
          {(active === "qbank" || visitedSections.has("qbank")) && <div className="workspace-preserved-panel" hidden={active !== "qbank"}><LearningQuestionBank/></div>}
          {active === "messages" && <MessagingEntryErrorBoundary><ClerkMeMessagingHub userId={authUser.id} initialSection={messagingInitialSection}/></MessagingEntryErrorBoundary>}
        </div>
        {visitedSections.has("rooms") && (
          <div className={"content study-rooms-persistent-content" + (active === "rooms" ? " is-active" : " is-background")}>
            <StudyRoomsWorkspace
              userName={authUser?.name || "Medical student"}
              isActive={active === "rooms"}
              onReturnToWorkspace={() => selectSection("rooms")}
              onOpenWorkspaceNavigation={openWorkspaceNavigation}
            />
          </div>
        )}
        {visitedSections.has("lecture-hall") && (
          <div className={"lecture-hall-persistent-content" + (active === "lecture-hall" ? " is-active" : " is-background")}>
            <LectureHallWorkspace
              userName={authUser?.name || "Medical student"}
              isActive={active === "lecture-hall"}
              onOpenWorkspaceNavigation={openWorkspaceNavigation}
              onReturnToWorkspace={() => selectSection("lecture-hall")}
            />
          </div>
        )}
      </section>
      {showSignOutConfirm && (
        <div
          className="signout-confirm-backdrop"
          role="presentation"
          onMouseDown={event => {
            if (event.target === event.currentTarget && !signingOut) {
              setShowSignOutConfirm(false);
              setSignOutError("");
            }
          }}
        >
          <section
            className="signout-confirm-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="signout-confirm-title"
            aria-describedby="signout-confirm-description"
          >
            <div className="signout-confirm-icon" aria-hidden="true">⏻</div>
            <span className="eyebrow">ACCOUNT</span>
            <h2 id="signout-confirm-title">Do you want to sign out?</h2>
            <p id="signout-confirm-description">You will need to sign in again to access your ClerkME workspace and saved learning materials.</p>
            {signOutError && <p className="signout-confirm-error" role="alert">{signOutError}</p>}
            <div className="signout-confirm-actions">
              <button
                type="button"
                className="signout-cancel-button"
                disabled={signingOut}
                onClick={() => { setShowSignOutConfirm(false); setSignOutError(""); }}
              >
                Cancel
              </button>
              <button
                ref={confirmSignOutButtonRef}
                type="button"
                className="signout-accept-button"
                disabled={signingOut}
                onClick={confirmSignOut}
              >
                {signingOut ? "Signing out…" : "Yes, sign out"}
              </button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
