"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { extractStudyFile, STUDY_FILE_ACCEPT, STUDY_FILE_TYPES } from "../lib/file-text";
import "./ask-clerkme.css";

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: number;
  attachmentName?: string;
  attachmentText?: string;
  sourceName?: string;
  materialId?: string;
};
type ChatThread = { id: string; title: string; updatedAt: number; messages: ChatMessage[] };
type SharedLink = { id: string; token: string; url: string; expiresAt: number };
type SourceMaterial = { id: string; title: string; unit?: string };
type VoiceStatus = "idle" | "connecting" | "connected";
type VoiceMode = "tutor" | "viva";
type Attachment = { name: string; text: string; characters: number };
type AudioInput = { deviceId: string; label: string };
type TranscriptionSource = "voice-note" | "live-auto" | "live-manual";
type TranscriptionOptions = { source: TranscriptionSource; liveRequestId?: string; durationSeconds?: number; inputLevel?: number };

type SpeechRecognitionAlternativeLike = { transcript?: string };
type SpeechRecognitionResultLike = ArrayLike<SpeechRecognitionAlternativeLike> & { isFinal: boolean };
type SpeechRecognitionEventLike = { resultIndex: number; results: ArrayLike<SpeechRecognitionResultLike> };
type SpeechRecognitionErrorLike = { error?: string };
type BrowserSpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorLike) => void) | null;
  onend: (() => void) | null;
  start: (audioTrack?: MediaStreamTrack) => void;
  stop: () => void;
  abort: () => void;
};
type BrowserSpeechRecognitionConstructor = new () => BrowserSpeechRecognitionLike;

function getBrowserSpeechRecognitionConstructor(): BrowserSpeechRecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const speechWindow = window as unknown as {
    SpeechRecognition?: BrowserSpeechRecognitionConstructor;
    webkitSpeechRecognition?: BrowserSpeechRecognitionConstructor;
  };
  return speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition || null;
}

function createBrowserSpeechRecognition(): BrowserSpeechRecognitionLike | null {
  const Constructor = getBrowserSpeechRecognitionConstructor();
  if (!Constructor) return null;
  try { return new Constructor(); } catch { return null; }
}

const storageKey = (userKey: string) => "clerkme:ask-threads:v1:" + userKey;
const shareStorageKey = (userKey: string) => "clerkme:ask-shares:v1:" + userKey;
const makeId = () => typeof crypto !== "undefined" && "randomUUID" in crypto
  ? crypto.randomUUID()
  : "ask-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
const stamp = () => Date.now();

function newThread(): ChatThread {
  return { id: makeId(), title: "New conversation", updatedAt: stamp(), messages: [] };
}

const WELCOME_MESSAGES = [
  "Your future patients deserve the thoughtful clinician you are becoming. Let’s make today’s study count.",
  "Every difficult concept you master today becomes one more thing you can explain with confidence tomorrow.",
  "You do not need to know everything at once. One good question and one focused step are enough to begin.",
  "Your consistency is building something meaningful. Let’s turn a little study time into real progress.",
  "A curious mind makes a stronger clinician. Bring your questions; we’ll work through them together.",
  "You are allowed to learn at your own pace. We’ll take this topic one clear step at a time.",
  "The effort you put in today is part of the care you will give tomorrow. I’m glad you’re here to study.",
  "Big clinical understanding grows from small moments of focused learning. Let’s make this one yours."
];

function resampleTo16k(input: Float32Array, inputRate: number): Int16Array {
  if (!input.length || !Number.isFinite(inputRate) || inputRate <= 0) return new Int16Array(0);
  const ratio = inputRate / 16000;
  const output = new Int16Array(Math.max(1, Math.floor(input.length / ratio)));
  for (let i = 0; i < output.length; i++) {
    const position = i * ratio;
    const left = Math.min(input.length - 1, Math.floor(position));
    const right = Math.min(input.length - 1, left + 1);
    const fraction = position - left;
    const sample = Math.max(-1, Math.min(1, input[left] * (1 - fraction) + input[right] * fraction));
    output[i] = sample < 0 ? sample * 32768 : sample * 32767;
  }
  return output;
}

async function transcribeCapturedAudio(blob: Blob, options: TranscriptionOptions): Promise<string> {
  const mimeType = (blob.type || "audio/wav").split(";")[0].trim().toLowerCase();
  const extension = mimeType === "audio/wav" ? "wav"
    : mimeType === "audio/mp4" ? "m4a"
    : mimeType === "audio/ogg" ? "ogg"
    : mimeType === "audio/mpeg" || mimeType === "audio/mp3" ? "mp3"
    : "webm";
  const audio = new Blob([blob], { type: mimeType });
  const form = new FormData();
  form.append("audio", audio, "clerkme-" + options.source + "." + extension);
  form.append("source", options.source);
  if (options.liveRequestId) form.append("liveRequestId", options.liveRequestId);
  if (Number.isFinite(options.durationSeconds)) form.append("durationSeconds", String(options.durationSeconds));
  if (Number.isFinite(options.inputLevel)) form.append("inputLevel", String(options.inputLevel));

  const response = await fetch("/api/learning/transcribe", {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: { "Accept": "application/json" },
    body: form
  });
  const data = await response.json().catch(() => ({})) as { transcript?: string; error?: string };
  if (!response.ok) throw new Error(data.error || "ClerkME could not transcribe that recording. Please try again.");
  const transcript = typeof data.transcript === "string" ? data.transcript.trim() : "";
  if (!transcript) throw new Error("No clear speech was recognised. Please speak a little closer to the microphone and try again.");
  return transcript;
}

function pcm16ToWavBlob(pcm: Int16Array): Blob {
  const bytes = 44 + pcm.length * 2;
  const buffer = new ArrayBuffer(bytes);
  const view = new DataView(buffer);
  const writeText = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index++) view.setUint8(offset + index, value.charCodeAt(index));
  };
  writeText(0, "RIFF");
  view.setUint32(4, bytes - 8, true);
  writeText(8, "WAVE");
  writeText(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true);
  view.setUint32(28, 32000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeText(36, "data");
  view.setUint32(40, pcm.length * 2, true);
  for (let index = 0; index < pcm.length; index++) view.setInt16(44 + index * 2, pcm[index], true);
  return new Blob([buffer], { type: "audio/wav" });
}

function pcmToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(bytes.length, offset + 0x8000)));
  }
  return window.btoa(binary);
}

async function audioBlobToPcm16(blob: Blob): Promise<Int16Array> {
  if (!blob.size) throw new Error("The recording is empty. Please record your answer again.");
  const context = new AudioContext({ latencyHint: "interactive" });
  try {
    const decoded = await context.decodeAudioData(await blob.arrayBuffer());
    if (!decoded.length || !decoded.numberOfChannels) {
      throw new Error("The recording could not be decoded. Please record your answer again.");
    }
    const mono = new Float32Array(decoded.length);
    for (let channel = 0; channel < decoded.numberOfChannels; channel++) {
      const samples = decoded.getChannelData(channel);
      for (let index = 0; index < samples.length; index++) mono[index] += samples[index] / decoded.numberOfChannels;
    }
    return resampleTo16k(mono, decoded.sampleRate);
  } finally {
    if (context.state !== "closed") await context.close();
  }
}

function base64ToPcm(value: string): Int16Array {
  const binary = window.atob(value);
  const bytes = new Uint8Array(binary.length - (binary.length % 2));
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Int16Array(bytes.buffer);
}

function appendTranscript(current: string, next: string): string {
  const value = next.trim();
  if (!value) return current;
  if (!current.trim()) return value;
  return current.trimEnd() + " " + value;
}

function formatClock(seconds: number) {
  return Math.floor(seconds / 60).toString().padStart(2, "0") + ":" + (seconds % 60).toString().padStart(2, "0");
}

const mathSymbols: Record<string, string> = {
  "\\mu": "μ", "\\alpha": "α", "\\beta": "β", "\\gamma": "γ", "\\delta": "δ",
  "\\Delta": "Δ", "\\theta": "θ", "\\lambda": "λ", "\\pi": "π", "\sigma": "σ",
  "\\omega": "ω", "\\Omega": "Ω", "\\times": "×", "\\cdot": "·", "\\pm": "±",
  "\\leq": "≤", "\\le": "≤", "\\geq": "≥", "\\ge": "≥", "\\neq": "≠",
  "\\approx": "≈", "\\rightarrow": "→", "\\to": "→", "\\infty": "∞",
  "\\degree": "°", "\\circ": "°"
};
const superscriptChars: Record<string, string> = {
  "0":"⁰","1":"¹","2":"²","3":"³","4":"⁴","5":"⁵","6":"⁶","7":"⁷","8":"⁸","9":"⁹",
  "+":"⁺","-":"⁻","=":"⁼","(":"⁽",")":"⁾","n":"ⁿ","i":"ⁱ"
};
const subscriptChars: Record<string, string> = {
  "0":"₀","1":"₁","2":"₂","3":"₃","4":"₄","5":"₅","6":"₆","7":"₇","8":"₈","9":"₉",
  "+":"₊","-":"₋","=":"₌","(":"₍",")":"₎","a":"ₐ","e":"ₑ","h":"ₕ","i":"ᵢ",
  "j":"ⱼ","k":"ₖ","l":"ₗ","m":"ₘ","n":"ₙ","o":"ₒ","p":"ₚ","r":"ᵣ","s":"ₛ","t":"ₜ","u":"ᵤ","v":"ᵥ","x":"ₓ"
};

function formatMath(source: string): string {
  let value = source.trim()
    .replace(/\\(?:left|right|displaystyle|textstyle|scriptstyle)\b/g, "")
    .replace(/\\(?:text|mathrm|textrm|operatorname)\s*\{([^{}]*)\}/g, "$1")
    .replace(/\\\\s*/g, " ")
    .replace(/\\(?:,|;|:|!|quad|qquad|enspace|thinspace)/g, " ");
  for (const [command, symbol] of Object.entries(mathSymbols)) value = value.split(command).join(symbol);
  value = value
    .replace(/\\(?:mathbf|mathit|mathsf|mathtt)\b/g, "")
    .replace(/[{}]/g, "")
    .replace(/\\([#$%&_])/g, "$1")
    .replace(/\\([A-Za-z]+)/g, "$1");
  value = value.replace(/\^\{([^{}]+)\}|\^([A-Za-z0-9+=()-])/g, (_match, group: string | undefined, single: string | undefined) =>
    [...(group || single || "")].map(char => superscriptChars[char] || char).join("")
  );
  value = value.replace(/_\{([^{}]+)\}|_([A-Za-z0-9+=()-])/g, (_match, group: string | undefined, single: string | undefined) =>
    [...(group || single || "")].map(char => subscriptChars[char] || char).join("")
  );
  return value.replace(/\s+/g, " ").trim();
}

function splitMarkdownTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.replace(/\\\|/g, "\u0000").split("|").map(cell => cell.replace(/\u0000/g, "|").trim());
}

function isMarkdownTableSeparator(line: string): boolean {
  const cells = splitMarkdownTableRow(line);
  return cells.length > 1 && cells.every(cell => /^:?-{3,}:?$/.test(cell));
}

function renderInline(value: string): ReactNode[] {
  const tokens = value.split(/(!\[[^\]]*\]\([^\s)]+\)|\$\$[\s\S]+?\$\$|\$[^$\n]+\$|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\]|\*\*[^*]+\*\*|\u0060[^\u0060]+\u0060|\*[^*]+\*)/g).filter(Boolean);
  return tokens.map((part, index) => {
    const image = part.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    if (image) {
      const [, alt, src] = image;
      // Only render ClerkME's authenticated image endpoint. Never fetch arbitrary
      // model-supplied URLs from inside a conversation.
      const safeImage = /^\/api\/learning\/ask-image\?id=[0-9a-f-]{36}$/i.test(src);
      if (!safeImage) return alt || "";
      return (
        <span className="ask-generated-visual" key={index}>
          <img src={src} alt={alt || "AI-generated educational illustration"} loading="lazy" decoding="async"/>
          <small>AI-generated study illustration · check details against trusted learning resources</small>
        </span>
      );
    }
    const isMath = (part.charAt(0) === "$" && part.endsWith("$")) ||
      (part.startsWith("\\(") && part.endsWith("\\)")) ||
      (part.startsWith("\\[") && part.endsWith("\\]"));
    if (isMath) {
      const display = (part.charAt(0) === "$" && part.charAt(1) === "$") || part.startsWith("\\[");
      const inner = display && part.charAt(0) === "$" ? part.slice(2, -2)
        : part.charAt(0) === "$" ? part.slice(1, -1) : part.slice(2, -2);
      return <span key={index} className={display ? "ask-math ask-math-display" : "ask-math"} aria-label={inner}>{formatMath(inner)}</span>;
    }
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={index}>{renderInline(part.slice(2, -2))}</strong>;
    const backtick = String.fromCharCode(96);
    if (part.startsWith(backtick) && part.endsWith(backtick)) return <code key={index}>{part.slice(1, -1)}</code>;
    if (part.startsWith("*") && part.endsWith("*")) return <em key={index}>{renderInline(part.slice(1, -1))}</em>;
    return part;
  });
}
type FlowNode = {
  id: string;
  label: string;
  shape: "box" | "decision" | "round";
  level: number;
  x: number;
  y: number;
};
type FlowEdge = { from: string; to: string; label: string };

function parseFlowchart(source: string): { nodes: FlowNode[]; edges: FlowEdge[]; width: number; height: number; direction: "TD" | "LR" } | null {
  const nodes = new Map<string, { id: string; label: string; shape: "box" | "decision" | "round"; level: number; x: number; y: number }>();
  const edges: FlowEdge[] = [];
  let direction: "TD" | "LR" = "TD";
  const addNode = (token: string) => {
    const match = token.trim().match(/^([A-Za-z][\w-]*)(?:\[([^\]]*)\]|\{([^}]*)\}|\(([^)]*)\))?$/);
    if (!match) return;
    const id = match[1];
    const shape = match[3] !== undefined ? "decision" : match[4] !== undefined ? "round" : "box";
    const label = (match[2] ?? match[3] ?? match[4] ?? id).trim().slice(0, 100);
    const existing = nodes.get(id);
    if (!existing || label !== id) nodes.set(id, { id, label: label || id, shape, level: 0, x: 0, y: 0 });
  };

  for (const rawLine of source.replace(/\r/g, "").split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("%%")) continue;
    const directive = line.match(/^(?:flowchart|graph)\s+(TD|TB|LR|RL|BT)\b/i);
    if (directive) {
      direction = /^(LR|RL)$/i.test(directive[1]) ? "LR" : "TD";
      continue;
    }
    if (/^(?:subgraph|end|style|classDef|class|click|linkStyle)\b/i.test(line)) continue;

    // Mask edge labels without changing character positions, so labels can
    // be recovered from the gap between the two connected node declarations.
    const masked = line.replace(/\|[^|]*\|/g, segment => " ".repeat(segment.length));
    const matches = [...masked.matchAll(/[A-Za-z][\w-]*(?:\[[^\]]*\]|\{[^}]*\}|\([^)]*\))?/g)];
    for (let index = 0; index < matches.length; index++) {
      const current = matches[index];
      addNode(current[0]);
      if (index === 0) continue;
      const previous = matches[index - 1];
      const previousEnd = (previous.index ?? 0) + previous[0].length;
      const currentStart = current.index ?? 0;
      const gap = line.slice(previousEnd, currentStart);
      if (!/(?:-->|---|==>|-\.->|--o|--x)/.test(gap)) continue;
      const fromMatch = previous[0].match(/^([A-Za-z][\w-]*)/);
      const toMatch = current[0].match(/^([A-Za-z][\w-]*)/);
      if (!fromMatch || !toMatch || fromMatch[1] === toMatch[1]) continue;
      const label = gap.match(/\|([^|]+)\|/)?.[1]?.trim().slice(0, 32) || "";
      if (!edges.some(edge => edge.from === fromMatch[1] && edge.to === toMatch[1] && edge.label === label)) {
        edges.push({ from: fromMatch[1], to: toMatch[1], label });
      }
    }
  }

  if (nodes.size < 2 || !edges.length) return null;
  const indegree = new Map([...nodes.keys()].map(id => [id, 0]));
  const outgoing = new Map([...nodes.keys()].map(id => [id, [] as string[]]));
  for (const edge of edges) {
    if (!nodes.has(edge.from) || !nodes.has(edge.to)) continue;
    indegree.set(edge.to, (indegree.get(edge.to) || 0) + 1);
    outgoing.get(edge.from)?.push(edge.to);
  }
  const queue = [...nodes.keys()].filter(id => (indegree.get(id) || 0) === 0);
  let cursor = 0;
  let visited = 0;
  while (cursor < queue.length) {
    const id = queue[cursor++];
    visited++;
    for (const next of outgoing.get(id) || []) {
      const current = nodes.get(next)!;
      current.level = Math.max(current.level, nodes.get(id)!.level + 1);
      indegree.set(next, (indegree.get(next) || 0) - 1);
      if (indegree.get(next) === 0) queue.push(next);
    }
  }
  if (visited !== nodes.size) return null;

  const nodeWidth = 208;
  const nodeHeight = 76;
  const pad = 34;
  const horizontalGap = 52;
  const verticalGap = 76;
  const maxLevel = Math.max(...[...nodes.values()].map(node => node.level));
  const layers = Array.from({ length: maxLevel + 1 }, (_unused, level) =>
    [...nodes.values()].filter(node => node.level === level)
  );
  let width = 0;
  let height = 0;

  if (direction === "LR") {
    const tallestLayer = Math.max(...layers.map(layer => layer.length));
    width = pad * 2 + (maxLevel + 1) * nodeWidth + maxLevel * verticalGap;
    height = pad * 2 + tallestLayer * nodeHeight + Math.max(0, tallestLayer - 1) * horizontalGap;
    layers.forEach((layer, level) => {
      const layerHeight = layer.length * nodeHeight + Math.max(0, layer.length - 1) * horizontalGap;
      layer.forEach((node, index) => {
        node.x = pad + level * (nodeWidth + verticalGap);
        node.y = (height - layerHeight) / 2 + index * (nodeHeight + horizontalGap);
      });
    });
  } else {
    const widestLayer = Math.max(...layers.map(layer => layer.length));
    width = pad * 2 + widestLayer * nodeWidth + Math.max(0, widestLayer - 1) * horizontalGap;
    height = pad * 2 + (maxLevel + 1) * nodeHeight + maxLevel * verticalGap;
    layers.forEach((layer, level) => {
      const layerWidth = layer.length * nodeWidth + Math.max(0, layer.length - 1) * horizontalGap;
      layer.forEach((node, index) => {
        node.x = (width - layerWidth) / 2 + index * (nodeWidth + horizontalGap);
        node.y = pad + level * (nodeHeight + verticalGap);
      });
    });
  }

  return { nodes: [...nodes.values()], edges, width, height, direction };
}

function FlowchartDiagram({ source }: { source: string }) {
  const graph = parseFlowchart(source);
  if (!graph) return <pre><code>{source}</code></pre>;
  const nodeById = new Map(graph.nodes.map(node => [node.id, node]));
  const nodeWidth = 208;
  const nodeHeight = 76;

  return (
    <div className="ask-flowchart-wrap" role="group" aria-label="Learning flowchart">
      <div className="ask-flowchart-heading"><span>LEARNING FLOWCHART</span><small>Follow the steps and decision points</small></div>
      <div className="ask-flowchart-scroll" tabIndex={0} aria-label="Scrollable flowchart">
        <div className="ask-flowchart-canvas" style={{ width: graph.width, height: graph.height }}>
          <svg className="ask-flowchart-edges" width={graph.width} height={graph.height} viewBox={"0 0 " + graph.width + " " + graph.height} aria-hidden="true">
            {graph.edges.map((edge, index) => {
              const from = nodeById.get(edge.from);
              const to = nodeById.get(edge.to);
              if (!from || !to) return null;
              const startX = graph.direction === "LR" ? from.x + nodeWidth : from.x + nodeWidth / 2;
              const startY = graph.direction === "LR" ? from.y + nodeHeight / 2 : from.y + nodeHeight;
              const endX = graph.direction === "LR" ? to.x : to.x + nodeWidth / 2;
              const endY = graph.direction === "LR" ? to.y + nodeHeight / 2 : to.y;
              const midX = (startX + endX) / 2;
              const midY = (startY + endY) / 2;
              const path = graph.direction === "LR"
                ? "M " + startX + " " + startY + " C " + midX + " " + startY + ", " + midX + " " + endY + ", " + (endX - 9) + " " + endY
                : "M " + startX + " " + startY + " C " + startX + " " + midY + ", " + endX + " " + midY + ", " + endX + " " + (endY - 9);
              const arrow = graph.direction === "LR"
                ? (endX + "," + endY + " " + (endX - 11) + "," + (endY - 6) + " " + (endX - 11) + "," + (endY + 6))
                : (endX + "," + endY + " " + (endX - 6) + "," + (endY - 11) + " " + (endX + 6) + "," + (endY - 11));
              return (
                <g key={index}>
                  <path className="ask-flowchart-line" d={path}/>
                  <polygon className="ask-flowchart-arrow" points={arrow}/>
                  {edge.label && <text className="ask-flowchart-edge-label" x={midX} y={midY - 7} textAnchor="middle">{edge.label}</text>}
                </g>
              );
            })}
          </svg>
          {graph.nodes.map(node => (
            <div key={node.id} className={"ask-flowchart-node" + (node.shape === "decision" ? " is-decision" : node.shape === "round" ? " is-terminal" : "")}
              style={{ left: node.x, top: node.y, width: nodeWidth, height: nodeHeight }}>
              {node.shape === "decision" && <span className="ask-flowchart-node-type">DECISION</span>}
              <span>{renderInline(node.label)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function FormattedAnswer({ content }: { content: string }) {
  const lines = content.replace(/\r/g, "").split("\n");
  const blocks: ReactNode[] = [];
  let paragraph: string[] = [];
  let list: string[] = [];
  let listType: "ul" | "ol" | null = null;
  let codeLines: string[] | null = null;
  let codeLanguage = "";

  const flushParagraph = () => {
    if (!paragraph.length) return;
    blocks.push(<p key={blocks.length}>{renderInline(paragraph.join(" "))}</p>);
    paragraph = [];
  };
  const flushList = () => {
    if (!list.length || !listType) return;
    const items = list.map((item, index) => <li key={index}>{renderInline(item)}</li>);
    blocks.push(listType === "ol" ? <ol key={blocks.length}>{items}</ol> : <ul key={blocks.length}>{items}</ul>);
    list = [];
    listType = null;
  };
  const flushCode = () => {
    if (!codeLines) return;
    const source = codeLines.join("\n");
    if (["mermaid", "flowchart"].includes(codeLanguage.toLowerCase())) {
      blocks.push(<FlowchartDiagram key={blocks.length} source={source}/>);
    } else {
      blocks.push(<pre key={blocks.length}><code>{source}</code></pre>);
    }
    codeLines = null;
    codeLanguage = "";
  };
  const addTable = (header: string[], rows: string[][]) => {
    const width = header.length;
    const fit = (row: string[]) => Array.from({ length: width }, (_unused, index) => row[index] || "");
    blocks.push(
      <div className="ask-table-wrap" key={blocks.length} role="region" aria-label="Comparison table" tabIndex={0}>
        <table className="ask-response-table">
          <thead><tr>{header.map((cell, index) => <th scope="col" key={index}>{renderInline(cell)}</th>)}</tr></thead>
          <tbody>{rows.map((row, rowIndex) => (
            <tr key={rowIndex}>{fit(row).map((cell, cellIndex) => <td key={cellIndex}>{renderInline(cell)}</td>)}</tr>
          ))}</tbody>
        </table>
      </div>
    );
  };

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (line.trim().startsWith(String.fromCharCode(96).repeat(3))) {
      flushParagraph(); flushList();
      if (codeLines) {
        flushCode();
      } else {
        codeLines = [];
        codeLanguage = line.trim().slice(3).trim().split(/\s+/)[0] || "";
      }
      continue;
    }
    if (codeLines) { codeLines.push(line); continue; }
    if (!line.trim()) { flushParagraph(); flushList(); continue; }

    // A Markdown table is identified by a header row followed by a separator row.
    if (line.includes("|") && index + 1 < lines.length && isMarkdownTableSeparator(lines[index + 1])) {
      flushParagraph(); flushList();
      const header = splitMarkdownTableRow(line);
      index++;
      const rows: string[][] = [];
      while (index + 1 < lines.length && lines[index + 1].trim() && lines[index + 1].includes("|")) {
        rows.push(splitMarkdownTableRow(lines[index + 1]));
        index++;
      }
      addTable(header, rows);
      continue;
    }

    const heading = line.match(/^#{1,4}\s+(.+)$/);
    if (heading) {
      flushParagraph(); flushList();
      blocks.push(<h3 key={blocks.length}>{renderInline(heading[1])}</h3>);
      continue;
    }
    if (/^\s*([-*_])\s*\1\s*\1\s*$/.test(line)) { flushParagraph(); flushList(); continue; }
    const unordered = line.match(/^\s*[-*•]\s+(.+)$/);
    const ordered = line.match(/^\s*\d+[.)]\s+(.+)$/);
    if (unordered || ordered) {
      flushParagraph();
      const type = unordered ? "ul" : "ol";
      if (listType && listType !== type) flushList();
      listType = type;
      list.push((unordered || ordered)![1]);
      continue;
    }
    const quote = line.match(/^\s*>\s?(.*)$/);
    if (quote) {
      flushParagraph(); flushList();
      blocks.push(<blockquote key={blocks.length}>{renderInline(quote[1])}</blockquote>);
      continue;
    }
    flushList();
    paragraph.push(line.trim());
  }
  flushParagraph(); flushList(); flushCode();
  return <div className="ask-formatted-answer">{blocks}</div>;
}
type AskIconName =
  | "sparkles" | "menu" | "plus" | "x" | "paperclip" | "folder" | "mic"
  | "headphones" | "clipboard-check" | "layers" | "arrow-up" | "message"
  | "file" | "shield-check" | "clock" | "chevron-right" | "trash" | "mic-off" | "arrow-left" | "waveform" | "share" | "copy" | "external-link" | "refresh-cw";

function AskIcon({ name, size = 16, strokeWidth = 1.9 }: { name: AskIconName; size?: number; strokeWidth?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {name === "sparkles" && <>
        <path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z"/>
        <path d="m19 16 .9 2.1L22 19l-2.1.9L19 22l-.9-2.1L16 19l2.1-.9L19 16Z"/>
        <path d="m5 2 .7 1.6L7.5 4.5l-1.8.7L5 7l-.7-1.8-1.8-.7 1.8-.9L5 2Z"/>
      </>}
      {name === "menu" && <><path d="M4 6h16M4 12h16M4 18h16"/></>}
      {name === "plus" && <><path d="M12 5v14M5 12h14"/></>}
      {name === "x" && <><path d="m18 6-12 12M6 6l12 12"/></>}
      {name === "paperclip" && <path d="m8 12.5 6.2-6.2a3.2 3.2 0 0 1 4.5 4.5l-8.5 8.5a5 5 0 0 1-7.1-7.1l8.1-8.1"/>}
      {name === "folder" && <path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H10l2 2h6.5A2.5 2.5 0 0 1 21 9.5v8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5v-10Z"/>}
      {name === "mic" && <><rect x="9" y="2.5" width="6" height="12" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3.5M9 21.5h6"/></>}
      {name === "mic-off" && <><rect x="9" y="2.5" width="6" height="12" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 11.1 4.6M12 18v3.5M9 21.5h6M3 3l18 18"/></>}
      {name === "headphones" && <><path d="M3 13v-1a9 9 0 0 1 18 0v1"/><rect x="3" y="12" width="4" height="7" rx="2"/><rect x="17" y="12" width="4" height="7" rx="2"/><path d="M17 20a5 5 0 0 1-5 2"/></>}
      {name === "clipboard-check" && <><rect x="5" y="4.5" width="14" height="17" rx="2"/><path d="M9 4.5V3h6v1.5M8.5 13l2.2 2.2 4.8-4.8"/></>}
      {name === "layers" && <><path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5M3 16l9 5 9-5"/></>}
      {name === "arrow-up" && <><path d="M12 19V5M6 11l6-6 6 6"/></>}
      {name === "message" && <><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l-3 2v-9.5A7.5 7.5 0 0 1 10.5 4h2A7.5 7.5 0 0 1 20 11.5Z"/><path d="M8 11h8M8 14h5"/></>}
      {name === "file" && <><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z"/><path d="M13 2v7h7"/></>}
      {name === "shield-check" && <><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/></>}
      {name === "clock" && <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>}
      {name === "chevron-right" && <path d="m9 18 6-6-6-6"/>}
      {name === "arrow-left" && <path d="M19 12H5M12 19l-7-7 7-7"/>}
      {name === "waveform" && <><path d="M3 10v4M7 6v12M11 3v18M15 7v10M19 9v6M23 11v2"/></>}
      {name === "share" && <><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.7 10.7 6.6-4.4M8.7 13.3l6.6 4.4"/></>}
      {name === "copy" && <><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></>}
      {name === "external-link" && <><path d="M14 4h6v6M20 4l-9 9"/><path d="M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5"/></>}
      {name === "refresh-cw" && <><path d="M20 7v5h-5"/><path d="M4 17v-5h5"/><path d="M5.6 9A7 7 0 0 1 18 6l2 6M4 12l2 6a7 7 0 0 0 12.4-3"/></>}
      {name === "trash" && <><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 10v6M14 10v6"/></>}
    </svg>
  );
}

function AssistantMessage({ message, onShare, onCopyShare, onRevokeShare, onRegenerate, canRegenerate, regenerateBusy, shareLink, shareBusy, shareFeedback }: {
  message: ChatMessage;
  onShare: (messageId: string) => void;
  onRegenerate: (messageId: string) => void;
  canRegenerate: boolean;
  regenerateBusy: boolean;
  onCopyShare: (messageId: string) => void;
  onRevokeShare: (messageId: string) => void;
  shareLink?: SharedLink;
  shareBusy: boolean;
  shareFeedback: string;
}) {
  return (
    <article className={"ask-message-row " + (message.role === "user" ? "is-user" : "is-assistant")}>
      {message.role === "assistant" && <span className="ask-message-avatar ask-message-avatar-brand" aria-label="ClerkME"><img src="/clerkme-mark-navy.svg" alt="" width="26" height="26" decoding="async"/></span>}
      <div className="ask-message-bubble">
        {message.attachmentName && <div className="ask-message-attachment"><AskIcon name="file" size={13}/> {message.attachmentName}</div>}
        <div className="ask-message-text">{message.role === "assistant" ? <FormattedAnswer content={message.content}/> : message.content}</div>
        {message.role === "assistant" && (
          <div className="ask-message-share">
            <div className="ask-message-share-actions">
              <button type="button" className="ask-regenerate-button" onClick={() => onRegenerate(message.id)} disabled={!canRegenerate || regenerateBusy} aria-label="Regenerate this answer" title={canRegenerate ? "Generate a fresh answer to the same question" : "The original uploaded source is no longer available in this saved conversation"}>
                <AskIcon name="refresh-cw" size={14}/><span>{regenerateBusy ? "Regenerating…" : "Regenerate"}</span>
              </button>
              <button type="button" onClick={() => onShare(message.id)} disabled={shareBusy} aria-label="Share this ClerkME response" title="Share this response">
                <AskIcon name="share" size={14}/><span>{shareBusy ? "Creating link…" : shareLink ? "Share link ready" : "Share"}</span>
              </button>
              {shareLink && <>
                <button type="button" onClick={() => onCopyShare(message.id)} aria-label="Copy shared conversation link" title="Copy link"><AskIcon name="copy" size={13}/><span>Copy link</span></button>
                <a href={shareLink.url} target="_blank" rel="noopener noreferrer" aria-label="Open shared conversation" title="Open shared conversation"><AskIcon name="external-link" size={13}/></a>
                <button type="button" className="is-revoke" onClick={() => onRevokeShare(message.id)} aria-label="Revoke this shared conversation link" title="Revoke link"><AskIcon name="x" size={13}/><span>Revoke</span></button>
              </>}
            </div>
            {shareFeedback && <span className="ask-message-share-feedback" role="status">{shareFeedback}</span>}
          </div>
        )}
        <time>{new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" }).format(new Date(message.createdAt))}</time>
      </div>
    </article>
  );
}

export default function AskClerkMePanel({ userKey, userName = "", onBack }: { userKey: string; userName?: string; onBack: () => void }) {
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState("");
  const [hydrated, setHydrated] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [regeneratingMessageId, setRegeneratingMessageId] = useState("");
  const [notice, setNotice] = useState("");
  const [attachment, setAttachment] = useState<Attachment | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [materialId, setMaterialId] = useState("");
  const [materialTitle, setMaterialTitle] = useState("");
  const [materials, setMaterials] = useState<SourceMaterial[]>([]);
  const [showMaterials, setShowMaterials] = useState(false);
  const [showHistoryMobile, setShowHistoryMobile] = useState(false);
  const [historyCollapsed, setHistoryCollapsed] = useState(() => typeof window !== "undefined" && window.matchMedia("(max-width: 1050px)").matches);
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>("idle");
  const [voiceMode, setVoiceMode] = useState<VoiceMode>("tutor");
  const [voiceReconnecting, setVoiceReconnecting] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState("");
  const [voiceDiagnostics, setVoiceDiagnostics] = useState("");
  const [voiceMuted, setVoiceMuted] = useState(false);
  const [voiceElapsed, setVoiceElapsed] = useState(0);
  const [voiceTranscript, setVoiceTranscript] = useState("");
  const [nativeSpeechSupported, setNativeSpeechSupported] = useState(false);
  const [nativeSpeechActive, setNativeSpeechActive] = useState(false);
  const [dictating, setDictating] = useState(false);
  const [dictationProcessing, setDictationProcessing] = useState(false);
  const [liveFallbackRecording, setLiveFallbackRecording] = useState(false);
  const [liveFallbackProcessing, setLiveFallbackProcessing] = useState(false);
  const [audioInputs, setAudioInputs] = useState<AudioInput[]>([]);
  const [selectedAudioInput, setSelectedAudioInput] = useState("");
  const [microphoneLevel, setMicrophoneLevel] = useState(0);
  const [microphoneSwitching, setMicrophoneSwitching] = useState(false);
  const [welcomeMessageIndex, setWelcomeMessageIndex] = useState(0);
  const [sharingMessageId, setSharingMessageId] = useState("");
  const [sharedLinks, setSharedLinks] = useState<Record<string, SharedLink>>({});
  const [shareFeedback, setShareFeedback] = useState<Record<string, string>>({});

  useEffect(() => {
    // Ask ClerkME mounts when a user enters this workspace. Pick a fresh,
    // hydration-safe welcome line for each visit (without random SSR output).
    setWelcomeMessageIndex(Math.floor(Math.random() * WELCOME_MESSAGES.length));
  }, [userKey]);

  useEffect(() => {
    setNativeSpeechSupported(Boolean(getBrowserSpeechRecognitionConstructor()));
  }, []);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const textarea = composerRef.current;
    if (!textarea) return;
    const maxHeight = 160;
    textarea.style.height = "auto";
    const contentHeight = textarea.scrollHeight;
    textarea.style.height = Math.min(contentHeight, maxHeight) + "px";
    textarea.style.overflowY = contentHeight > maxHeight ? "auto" : "hidden";
  }, [draft, hydrated]);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const pendingAudioFramesRef = useRef<Int16Array[]>([]);
  const pendingAudioSamplesRef = useRef(0);
  const preRollFramesRef = useRef<Int16Array[]>([]);
  const preRollSamplesRef = useRef(0);
  const detectedSpeechSamplesRef = useRef(0);
  const liveRequestIdRef = useRef("");
  const silentGainRef = useRef<GainNode | null>(null);
  const outputSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextPlaybackTimeRef = useRef(0);
  const setupReadyRef = useRef(false);
  const endingRef = useRef(false);
  const mutedRef = useRef(false);
  const callAttemptRef = useRef(0);
  const connectionTimeoutRef = useRef<number | null>(null);
  const studentTranscriptRef = useRef("");
  const assistantTranscriptRef = useRef("");
  const pendingTranscriptionsRef = useRef(0);
  const transcriptCommitRequestedRef = useRef(false);
  const transcriptionQueueRef = useRef<Promise<void>>(Promise.resolve());
  const activeThreadIdRef = useRef("");
  const dictationRecorderRef = useRef<MediaRecorder | null>(null);
  const dictationRecognitionRef = useRef<BrowserSpeechRecognitionLike | null>(null);
  const dictationNativeTextRef = useRef("");
  const dictationChunksRef = useRef<Blob[]>([]);
  const dictationStreamRef = useRef<MediaStream | null>(null);
  const dictationStartedAtRef = useRef(0);
  const dictationPeakLevelRef = useRef(0);
  const dictationStopTimerRef = useRef<number | null>(null);
  const dictationMeterContextRef = useRef<AudioContext | null>(null);
  const dictationMeterSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const dictationMeterFrameRef = useRef<number | null>(null);
  const dictationAttemptRef = useRef(0);
  const liveFallbackRecorderRef = useRef<MediaRecorder | null>(null);
  const liveFallbackChunksRef = useRef<Blob[]>([]);
  const liveFallbackStopTimerRef = useRef<number | null>(null);
  const liveFallbackStartedAtRef = useRef(0);
  const liveFallbackPeakLevelRef = useRef(0);
  const liveFallbackAttemptRef = useRef(0);
  const manualLiveCaptureRef = useRef(false);
  const dictationSignalDetectedRef = useRef(false);
  const microphoneInputDetectedRef = useRef(false);
  const pendingSpeechTurnRef = useRef(false);
  const speechResponseTimerRef = useRef<number | null>(null);
  const voiceListeningHintTimerRef = useRef<number | null>(null);
  const liveRecognitionRef = useRef<BrowserSpeechRecognitionLike | null>(null);
  const liveRecognitionTurnBufferRef = useRef("");
  const liveSpeechRestartTimerRef = useRef<number | null>(null);
  const liveTextCommitTimerRef = useRef<number | null>(null);
  const liveUsesNativeSpeechRef = useRef(false);
  const voiceDiagnosticStagesRef = useRef<Set<string>>(new Set());
  const microphoneMeterUpdatedAtRef = useRef(0);
  const dictationHintTimerRef = useRef<number | null>(null);
  const dictationHeardWordsRef = useRef(false);
  const dictationHadErrorRef = useRef(false);
  const speechActiveRef = useRef(false);
  const lastSpeechAtRef = useRef(0);
  const microphoneNoiseFloorRef = useRef(0.00045);
  const microphoneCalibrationUntilRef = useRef(0);
  const startedAtRef = useRef(0);
  const sessionHandleRef = useRef("");
  const liveTokenExpiresAtRef = useRef(0);
  const reconnectAttemptsRef = useRef(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const assistantAudioReceivedRef = useRef(false);

  const activeThread = threads.find(thread => thread.id === activeThreadId) || null;
  const activeMessages = activeThread?.messages || [];
  const hasContext = Boolean(attachment || materialId);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey(userKey));
      const parsed = raw ? JSON.parse(raw) : [];
      const saved = Array.isArray(parsed) ? parsed.filter((item: any) =>
        item && typeof item.id === "string" && Array.isArray(item.messages)
      ).slice(0, 12) as ChatThread[] : [];
      if (saved.length) {
        setThreads(saved);
        setActiveThreadId(saved[0].id);
      } else {
        const first = newThread();
        setThreads([first]);
        setActiveThreadId(first.id);
      }
    } catch {
      const first = newThread();
      setThreads([first]);
      setActiveThreadId(first.id);
      setNotice("Previous conversations could not be read from this browser. A new conversation is ready.");
    }
    try {
      const rawShares = window.localStorage.getItem(shareStorageKey(userKey));
      const parsedShares = rawShares ? JSON.parse(rawShares) : {};
      const safeShares: Record<string, SharedLink> = {};
      if (parsedShares && typeof parsedShares === "object" && !Array.isArray(parsedShares)) {
        for (const [messageId, value] of Object.entries(parsedShares)) {
          if (!messageId || !value || typeof value !== "object") continue;
          const candidate = value as Record<string, unknown>;
          const token = typeof candidate.token === "string" ? candidate.token : "";
          const expiresAt = typeof candidate.expiresAt === "number" ? candidate.expiresAt : 0;
          if (!/^[a-f0-9]{64}$/i.test(token) || typeof candidate.id !== "string" || expiresAt <= Date.now()) continue;
          try {
            const parsedUrl = new URL(typeof candidate.url === "string" ? candidate.url : "", window.location.origin);
            if (parsedUrl.origin !== window.location.origin || parsedUrl.pathname.replace(/\/$/, "") !== "/share" || parsedUrl.searchParams.get("t") !== token) continue;
            safeShares[messageId] = { id: candidate.id, token, url: parsedUrl.toString(), expiresAt };
          } catch { continue; }
        }
      }
      setSharedLinks(safeShares);
    } catch {
      setSharedLinks({});
    }
    setHydrated(true);
  }, [userKey]);

  useEffect(() => {
    activeThreadIdRef.current = activeThreadId;
  }, [activeThreadId]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      const compact = threads.slice(0, 8).map(thread => ({
        ...thread,
        messages: thread.messages.slice(-24).map(message => ({
          ...message,
          content: message.content.slice(0, 6000)
        }))
      }));
      window.localStorage.setItem(storageKey(userKey), JSON.stringify(compact));
    } catch {
      setNotice("Your browser storage is nearly full. Older conversations may not be saved.");
    }
  }, [threads, hydrated, userKey]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      const activeLinks = Object.fromEntries(
        Object.entries(sharedLinks).filter(([, link]) => link.expiresAt > Date.now()).slice(-100)
      );
      window.localStorage.setItem(shareStorageKey(userKey), JSON.stringify(activeLinks));
    } catch {
      setNotice("Your shared-link list could not be saved in this browser.");
    }
  }, [sharedLinks, hydrated, userKey]);

  useEffect(() => {
    fetch("/api/learning/materials", { credentials: "same-origin", cache: "no-store" })
      .then(async response => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "Could not load your saved lectures.");
        setMaterials(Array.isArray(data.materials) ? data.materials : []);
      })
      .catch(() => setMaterials([]));
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [activeMessages.length, sending]);

  useEffect(() => {
    if (voiceStatus !== "connected") return;
    const timer = window.setInterval(() => {
      setVoiceElapsed(Math.max(0, Math.floor((Date.now() - startedAtRef.current) / 1000)));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [voiceStatus]);

  const updateThread = (threadId: string, updater: (thread: ChatThread) => ChatThread) => {
    setThreads(current => current.map(thread => thread.id === threadId
      ? updater(thread)
      : thread
    ).sort((a, b) => b.updatedAt - a.updatedAt));
  };

  const createConversation = () => {
    const thread = newThread();
    setThreads(current => [thread, ...current].slice(0, 8));
    setActiveThreadId(thread.id);
    setAttachment(null);
    setMaterialId("");
    setMaterialTitle("");
    setDraft("");
    setNotice("");
    setShowHistoryMobile(false);
    setShowMaterials(false);
  };

  const selectConversation = (threadId: string) => {
    setActiveThreadId(threadId);
    setAttachment(null);
    setMaterialId("");
    setMaterialTitle("");
    setNotice("");
    setShowHistoryMobile(false);
    setShowMaterials(false);
  };

  const pickFile = async (file?: File) => {
    if (!file) return;
    setNotice("");
    setExtracting(true);
    try {
      const extracted = await extractStudyFile(file);
      const text = extracted.text.trim();
      if (text.length < 20) throw new Error("ClerkME could not find enough readable text in that file. Try a text-based PDF or clearer image.");
      setAttachment({ name: file.name, text: text.slice(0, 85000), characters: text.length });
      setMaterialId("");
      setMaterialTitle("");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The file could not be read. Please try another file.");
    } finally {
      setExtracting(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const selectMaterial = (material: SourceMaterial) => {
    setMaterialId(material.id);
    setMaterialTitle(material.title);
    setAttachment(null);
    setShowMaterials(false);
    setNotice("");
  };

  const appendMessages = (threadId: string, messages: ChatMessage[]) => {
    if (!messages.length) return;
    updateThread(threadId, thread => ({
      ...thread,
      title: thread.messages.length === 0
        ? (messages.find(message => message.role === "user")?.content.slice(0, 48) || "New conversation")
        : thread.title,
      updatedAt: stamp(),
      messages: [...thread.messages, ...messages].slice(-36)
    }));
  };

  const sendMessage = async (suggested?: string) => {
    const question = (suggested ?? draft).trim();
    if ((!question && !hasContext) || sending || extracting) return;
    const thread = activeThread || newThread();
    const threadId = thread.id;
    if (!activeThread) {
      setThreads(current => [thread, ...current]);
      setActiveThreadId(threadId);
    }
    const userMessage: ChatMessage = {
      id: makeId(), role: "user",
      content: question || "Please help me understand the attached learning material.",
      createdAt: stamp(),
      ...(attachment ? { attachmentName: attachment.name, attachmentText: attachment.text, sourceName: attachment.name } : materialTitle ? { attachmentName: materialTitle, sourceName: materialTitle, materialId } : {})
    };
    const prior = thread.messages || [];
    const history = [...prior, userMessage].slice(-18);
    setThreads(current => {
      const updated = current.some(item => item.id === threadId)
        ? current.map(item => item.id === threadId
          ? { ...item, title: item.messages.length ? item.title : userMessage.content.slice(0, 48), updatedAt: stamp(), messages: [...item.messages, userMessage].slice(-36) }
          : item)
        : [{ ...thread, title: userMessage.content.slice(0, 48), updatedAt: stamp(), messages: [userMessage] }, ...current];
      return updated.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 8);
    });
    setDraft("");
    setNotice("");
    setSending(true);
    try {
      const response = await fetch("/api/learning/assistant", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({
          message: userMessage.content,
          history: history.slice(0, -1).map(message => ({ role: message.role, content: message.content })),
          attachmentText: attachment?.text || "",
          sourceName: attachment?.name || materialTitle || "",
          materialId
        })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || typeof data.answer !== "string") throw new Error(data.error || "ClerkME could not complete that answer.");
      appendMessages(threadId, [{ id: makeId(), role: "assistant", content: data.answer, createdAt: stamp() }]);
    } catch (error) {
      updateThread(threadId, current => {
        const messages = current.messages.filter(message => message.id !== userMessage.id);
        return { ...current, title: messages.length ? current.title : "New conversation", updatedAt: stamp(), messages };
      });
      setDraft(question);
      setNotice(error instanceof Error ? error.message : "ClerkME could not complete that answer. Please retry.");
    } finally {
      setSending(false);
      composerRef.current?.focus();
    }
  };

  const regenerateAnswer = async (assistantMessageId: string) => {
    const thread = activeThread;
    if (!thread || sending) return;
    const assistantIndex = thread.messages.findIndex(message => message.id === assistantMessageId && message.role === "assistant");
    if (assistantIndex < 0) return;
    let userIndex = assistantIndex - 1;
    while (userIndex >= 0 && thread.messages[userIndex].role !== "user") userIndex--;
    if (userIndex < 0) {
      setNotice("ClerkME could not find the original question for this answer.");
      return;
    }
    const userMessage = thread.messages[userIndex];
    if (userMessage.attachmentName && !userMessage.attachmentText && !userMessage.materialId) {
      setNotice("This saved answer used an uploaded file that is no longer available. Reattach the file and ask the question again to regenerate it.");
      return;
    }

    setSending(true);
    setRegeneratingMessageId(assistantMessageId);
    setNotice("");
    try {
      const response = await fetch("/api/learning/assistant", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({
          message: userMessage.content,
          history: thread.messages.slice(0, userIndex).slice(-17).map(message => ({ role: message.role, content: message.content })),
          attachmentText: userMessage.attachmentText || "",
          sourceName: userMessage.sourceName || userMessage.attachmentName || "",
          materialId: userMessage.materialId || ""
        })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || typeof data.answer !== "string") throw new Error(data.error || "ClerkME could not regenerate that answer.");
      updateThread(thread.id, current => ({
        ...current,
        updatedAt: stamp(),
        messages: current.messages.map(message => message.id === assistantMessageId
          ? { ...message, content: data.answer, createdAt: stamp() }
          : message)
      }));
      setShareFeedback(current => ({ ...current, [assistantMessageId]: "" }));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "ClerkME could not regenerate that answer. Please try again.");
    } finally {
      setRegeneratingMessageId("");
      setSending(false);
      composerRef.current?.focus();
    }
  };

  const copySharedLink = async (messageId: string) => {
    const link = sharedLinks[messageId];
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.url);
      setShareFeedback(current => ({ ...current, [messageId]: "Link copied to your clipboard." }));
    } catch {
      window.prompt("Copy this shared conversation link:", link.url);
      setShareFeedback(current => ({ ...current, [messageId]: "Copy the link shown above to share it." }));
    }
  };

  const shareAssistantResponse = async (messageId: string) => {
    const thread = activeThread;
    if (!thread || sharingMessageId) return;
    if (sharedLinks[messageId]) { await copySharedLink(messageId); return; }
    const messageIndex = thread.messages.findIndex(message => message.id === messageId);
    if (messageIndex < 0 || thread.messages[messageIndex].role !== "assistant") return;
    let messages = thread.messages.slice(0, messageIndex + 1);
    if (messages.length > 24) {
      messages = messages.slice(-24);
      if (messages[0]?.role === "assistant") messages = messages.slice(1);
    }
    if (messages[messages.length - 1]?.role !== "assistant" || !messages.some(message => message.role === "user")) {
      setShareFeedback(current => ({ ...current, [messageId]: "This response is not ready to share yet." }));
      return;
    }
    const confirmed = window.confirm(
      "Anyone with the link can view the conversation messages up to this response. The uploaded source files themselves are not shared, but text written in the chat is. The link expires after 30 days and you can revoke it. Do not share identifiable patient information. Create this link?"
    );
    if (!confirmed) return;
    setSharingMessageId(messageId);
    setShareFeedback(current => ({ ...current, [messageId]: "" }));
    try {
      const response = await fetch("/api/learning/shares", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({
          title: thread.title || "Ask ClerkME conversation",
          messages: messages.map(message => ({
            role: message.role,
            content: message.content,
            createdAt: message.createdAt,
            ...(message.attachmentName ? { attachmentName: message.attachmentName } : {})
          }))
        })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || typeof data.token !== "string" || typeof data.id !== "string") {
        throw new Error(data.error || "ClerkME could not create this share link.");
      }
      const share: SharedLink = {
        id: data.id,
        token: data.token,
        url: new URL(data.path || ("/share/?t=" + data.token), window.location.origin).toString(),
        expiresAt: Number(data.expiresAt) || Date.now() + 30 * 24 * 60 * 60 * 1000
      };
      setSharedLinks(current => ({ ...current, [messageId]: share }));
      try {
        await navigator.clipboard.writeText(share.url);
        setShareFeedback(current => ({ ...current, [messageId]: "Link copied. Anyone with it can view this conversation for 30 days." }));
      } catch {
        setShareFeedback(current => ({ ...current, [messageId]: "Your link is ready. Use Copy link to copy it." }));
      }
    } catch (error) {
      setShareFeedback(current => ({ ...current, [messageId]: error instanceof Error ? error.message : "Could not create a share link." }));
    } finally {
      setSharingMessageId("");
    }
  };

  const revokeSharedLink = async (messageId: string) => {
    const link = sharedLinks[messageId];
    if (!link || !window.confirm("Revoke this link? Anyone who has it will no longer be able to open the shared conversation.")) return;
    try {
      const response = await fetch("/api/learning/shares/" + encodeURIComponent(link.token), {
        method: "DELETE",
        credentials: "same-origin",
        headers: { "Accept": "application/json" }
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Could not revoke this link.");
      setSharedLinks(current => { const next = { ...current }; delete next[messageId]; return next; });
      setShareFeedback(current => ({ ...current, [messageId]: "Share link revoked." }));
    } catch (error) {
      setShareFeedback(current => ({ ...current, [messageId]: error instanceof Error ? error.message : "Could not revoke this link." }));
    }
  };

  const clearDictationHint = () => {
    if (dictationHintTimerRef.current !== null) {
      window.clearTimeout(dictationHintTimerRef.current);
      dictationHintTimerRef.current = null;
    }
  };

  const releaseDictationInput = () => {
    if (dictationMeterFrameRef.current !== null) {
      window.cancelAnimationFrame(dictationMeterFrameRef.current);
      dictationMeterFrameRef.current = null;
    }
    if (dictationMeterContextRef.current && dictationMeterContextRef.current.state !== "closed") {
      void dictationMeterContextRef.current.close();
    }
    dictationMeterContextRef.current = null;
    try { dictationMeterSourceRef.current?.disconnect(); } catch {}
    dictationMeterSourceRef.current = null;
    dictationStreamRef.current?.getTracks().forEach(track => track.stop());
    dictationStreamRef.current = null;
    dictationSignalDetectedRef.current = false;
    setMicrophoneLevel(0);
  };

  const startDictation = async () => {
    if (dictating) {
      clearDictationHint();
      if (dictationStopTimerRef.current !== null) window.clearTimeout(dictationStopTimerRef.current);
      dictationStopTimerRef.current = null;
      const nativeRecognition = dictationRecognitionRef.current;
      if (nativeRecognition) {
        setNotice("Finishing your voice transcription…");
        try { nativeRecognition.stop(); } catch {
          dictationRecognitionRef.current = null;
          setDictating(false);
          setNotice("Voice transcription stopped. Please try again.");
        }
        return;
      }
      const recorder = dictationRecorderRef.current;
      if (recorder?.state === "recording") {
        setDictating(false);
        setDictationProcessing(true);
        setNotice("Transcribing your voice…");
        recorder.stop();
      } else {
        dictationAttemptRef.current += 1;
        setDictating(false);
        releaseDictationInput();
        setNotice("Voice typing stopped.");
      }
      return;
    }
    if (voiceStatus !== "idle") {
      setNotice("Finish the live voice conversation before starting voice typing.");
      return;
    }
    const nativeRecognition = createBrowserSpeechRecognition();
    if (nativeRecognition) {
      const attempt = ++dictationAttemptRef.current;
      dictationNativeTextRef.current = "";
      dictationRecognitionRef.current = nativeRecognition;
      let recognitionError = "";
      nativeRecognition.lang = navigator.language?.toLowerCase().startsWith("en-") ? navigator.language : "en-GB";
      nativeRecognition.continuous = true;
      nativeRecognition.interimResults = true;
      nativeRecognition.maxAlternatives = 1;
      nativeRecognition.onresult = event => {
        if (attempt !== dictationAttemptRef.current) return;
        const finalParts: string[] = [];
        const interimParts: string[] = [];
        for (let index = event.resultIndex; index < event.results.length; index++) {
          const result = event.results[index];
          const words = (result[0]?.transcript || "").trim();
          if (!words) continue;
          if (result.isFinal) finalParts.push(words);
          else interimParts.push(words);
        }
        if (finalParts.length) {
          dictationNativeTextRef.current = appendTranscript(dictationNativeTextRef.current, finalParts.join(" "));
        }
        const preview = appendTranscript(dictationNativeTextRef.current, interimParts.join(" "));
        if (preview) setNotice("Recognising your words: " + preview.slice(-180));
      };
      nativeRecognition.onerror = event => {
        const code = event.error || "speech-recognition-error";
        if (code === "no-speech" || code === "aborted") return;
        recognitionError = code === "not-allowed" || code === "service-not-allowed"
          ? "Chrome blocked speech recognition. Allow microphone access and speech recognition for ClerkME."
          : code === "network"
            ? "The browser speech service could not connect. Check your internet connection and try again."
            : "Browser speech recognition stopped (" + code + "). Please try again.";
        setNotice(recognitionError);
      };
      nativeRecognition.onend = () => {
        if (attempt !== dictationAttemptRef.current) return;
        dictationRecognitionRef.current = null;
        setDictating(false);
        const transcript = dictationNativeTextRef.current.trim();
        if (transcript) {
          setDraft(current => (current ? current.trimEnd() + " " : "") + transcript);
          setNotice("Voice typing added the recognised words to your question. Review them before sending.");
        } else {
          setNotice(recognitionError || "No speech was recognised. Check Chrome’s selected microphone and try again.");
        }
      };
      try {
        setDictationProcessing(false);
        setDictating(true);
        setNotice("Listening. Speak naturally, then tap the microphone again to finish.");
        nativeRecognition.start();
      } catch (error) {
        dictationRecognitionRef.current = null;
        setDictating(false);
        setNotice(error instanceof Error ? "Chrome could not start speech recognition: " + error.message : "Chrome could not start speech recognition. Check microphone access.");
      }
      return;
    }

    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setNotice("This browser does not support speech recognition or microphone recording. You can still type your question.");
      return;
    }

    const attempt = ++dictationAttemptRef.current;
    let stream: MediaStream | null = null;
    try {
      setDictationProcessing(false);
      setDictating(true);
      dictationPeakLevelRef.current = 0;
      dictationSignalDetectedRef.current = false;
      dictationStartedAtRef.current = 0;
      setNotice("Allow microphone access for voice typing.");
      const makeAudioConstraints = (deviceId: string): MediaTrackConstraints => {
        const constraints: MediaTrackConstraints = {
          echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1
        };
        if (deviceId) constraints.deviceId = { exact: deviceId };
        return constraints;
      };
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: makeAudioConstraints(selectedAudioInput) });
      } catch (error) {
        const name = error instanceof DOMException ? error.name : "";
        if (!selectedAudioInput || (name !== "NotFoundError" && name !== "OverconstrainedError")) throw error;
        stream = await navigator.mediaDevices.getUserMedia({ audio: makeAudioConstraints("") });
        setNotice("The selected microphone is unavailable. Voice typing is using your default input.");
      }
      if (attempt !== dictationAttemptRef.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      dictationStreamRef.current = stream;
      const track = stream.getAudioTracks()[0];
      if (!track) throw new Error("No microphone audio track was created.");
      const actualDeviceId = track.getSettings().deviceId || "";
      if (actualDeviceId) setSelectedAudioInput(actualDeviceId);
      void refreshAudioInputs();

      const meterContext = new AudioContext({ latencyHint: "interactive" });
      dictationMeterContextRef.current = meterContext;
      await meterContext.resume();
      if (attempt !== dictationAttemptRef.current) {
        releaseDictationInput();
        return;
      }
      const analyser = meterContext.createAnalyser();
      analyser.fftSize = 256;
      const meterSource = meterContext.createMediaStreamSource(stream);
      meterSource.connect(analyser);
      dictationMeterSourceRef.current = meterSource;
      const samples = new Float32Array(analyser.fftSize);
      const updateMeter = () => {
        if (attempt !== dictationAttemptRef.current || dictationMeterContextRef.current !== meterContext) return;
        analyser.getFloatTimeDomainData(samples);
        let energy = 0;
        for (let index = 0; index < samples.length; index++) energy += samples[index] * samples[index];
        const rms = Math.sqrt(energy / samples.length);
        const level = Math.min(1, rms * 45);
        dictationPeakLevelRef.current = Math.max(dictationPeakLevelRef.current, level);
        dictationSignalDetectedRef.current = rms > 0.001;
        setMicrophoneLevel(level);
        dictationMeterFrameRef.current = window.requestAnimationFrame(updateMeter);
      };
      updateMeter();

      const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find(type => MediaRecorder.isTypeSupported(type));
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      dictationRecorderRef.current = recorder;
      dictationChunksRef.current = [];
      recorder.ondataavailable = event => {
        if (event.data.size > 0) dictationChunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        if (attempt !== dictationAttemptRef.current) return;
        clearDictationHint();
        if (dictationStopTimerRef.current !== null) window.clearTimeout(dictationStopTimerRef.current);
        dictationStopTimerRef.current = null;
        dictationRecorderRef.current = null;
        dictationChunksRef.current = [];
        dictationAttemptRef.current += 1;
        setDictating(false);
        setDictationProcessing(false);
        releaseDictationInput();
        setNotice("Voice typing could not record from this microphone. Choose another input and try again.");
      };
      recorder.onstop = () => {
        if (attempt !== dictationAttemptRef.current) return;
        clearDictationHint();
        if (dictationStopTimerRef.current !== null) window.clearTimeout(dictationStopTimerRef.current);
        dictationStopTimerRef.current = null;
        dictationRecorderRef.current = null;
        const blob = new Blob(dictationChunksRef.current, { type: recorder.mimeType || "audio/webm" });
        dictationChunksRef.current = [];
        const durationSeconds = dictationStartedAtRef.current ? Math.max(0, (Date.now() - dictationStartedAtRef.current) / 1000) : 0;
        const peakInputLevel = dictationPeakLevelRef.current;
        dictationStartedAtRef.current = 0;
        releaseDictationInput();
        setDictating(false);
        setDictationProcessing(true);
        if (peakInputLevel < 0.015) {
          setDictationProcessing(false);
          setNotice("ClerkME received almost no microphone signal. Open the microphone menu, select the microphone you are speaking into, make sure it is unmuted, and record again.");
          return;
        }
        if (blob.size < 1200) {
          setDictationProcessing(false);
          setNotice("No microphone audio was captured. Choose another microphone or check that the input is unmuted.");
          return;
        }
        void (async () => {
          try {
            const transcript = await transcribeCapturedAudio(blob, {
              source: "voice-note",
              durationSeconds,
              inputLevel: peakInputLevel
            });
            setDraft(current => (current ? current.trimEnd() + " " : "") + transcript);
            setNotice("Voice typing added your words.");
          } catch (error) {
            setNotice(error instanceof Error ? error.message : "Voice typing could not transcribe that recording. Please try again.");
          } finally {
            setDictationProcessing(false);
            composerRef.current?.focus();
          }
        })();
      };
      dictationStartedAtRef.current = Date.now();
      recorder.start(250);
      setNotice("Voice typing is recording. Speak, then tap Stop to add your words.");
      dictationHintTimerRef.current = window.setTimeout(() => {
        dictationHintTimerRef.current = null;
        if (dictationRecorderRef.current === recorder && recorder.state === "recording") {
          setNotice(dictationSignalDetectedRef.current
            ? "Microphone signal detected. Keep speaking, then tap Stop to transcribe."
            : "No microphone signal detected. Choose another microphone or check that the input is unmuted.");
        }
      }, 8000);
      dictationStopTimerRef.current = window.setTimeout(() => {
        if (dictationRecorderRef.current === recorder && recorder.state === "recording") {
          clearDictationHint();
          setDictating(false);
          setDictationProcessing(true);
          setNotice("Voice typing reached its 30-second limit. Transcribing your words…");
          recorder.stop();
        }
      }, 30000);
    } catch (error) {
      clearDictationHint();
      if (dictationStopTimerRef.current !== null) window.clearTimeout(dictationStopTimerRef.current);
      dictationStopTimerRef.current = null;
      if (attempt === dictationAttemptRef.current) {
        setDictating(false);
        setDictationProcessing(false);
        dictationRecorderRef.current = null;
        releaseDictationInput();
        const name = error instanceof DOMException ? error.name : "";
        setNotice(name === "NotAllowedError"
          ? "Microphone access was denied. Allow microphone access for ClerkME in Chrome, then try again."
          : "Voice typing could not start. Check Chrome’s microphone permission and selected input.");
      } else {
        stream?.getTracks().forEach(track => track.stop());
      }
    }
  };

  const refreshAudioInputs = async () => {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      setAudioInputs(devices
        .filter(device => device.kind === "audioinput" && device.deviceId)
        .map((device, index) => ({ deviceId: device.deviceId, label: device.label || "Microphone " + (index + 1) })));
    } catch {
      setAudioInputs([]);
    }
  };

  const switchVoiceInput = async (deviceId: string) => {
    if (microphoneSwitching) return;
    setMicrophoneSwitching(true);
    let replacementStream: MediaStream | null = null;
    try {
      const audio: MediaTrackConstraints = {
        echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1
      };
      if (deviceId) audio.deviceId = { exact: deviceId };
      replacementStream = await navigator.mediaDevices.getUserMedia({ audio });
      const audioContext = audioContextRef.current;
      const processor = processorRef.current;
      if (!audioContext || audioContext.state === "closed" || !processor || endingRef.current) {
        replacementStream.getTracks().forEach(track => track.stop());
        return;
      }
      await audioContext.resume();
      const nextSource = audioContext.createMediaStreamSource(replacementStream);
      nextSource.connect(processor);
      const previousSource = sourceRef.current;
      const previousStream = streamRef.current;
      sourceRef.current = nextSource;
      streamRef.current = replacementStream;
      replacementStream = null;
      try { previousSource?.disconnect(); } catch {}
      previousStream?.getTracks().forEach(track => track.stop());
      setSelectedAudioInput(deviceId);
      microphoneNoiseFloorRef.current = 0.00045;
      microphoneCalibrationUntilRef.current = Date.now() + 500;
      microphoneInputDetectedRef.current = false;
      speechActiveRef.current = false;
      pendingSpeechTurnRef.current = false;
      lastSpeechAtRef.current = 0;
      clearSpeechResponseTimer();
      clearVoiceListeningHint();
      clearPendingAudio();
      setMicrophoneLevel(0);
      setVoiceNotice("Microphone changed. Speak and watch the level bar.");
      reportVoiceDiagnostic("client_mic_switched");
    } catch (error) {
      const name = error instanceof DOMException ? error.name : "";
      setVoiceNotice(name === "NotFoundError" || name === "OverconstrainedError"
        ? "That microphone is unavailable. Choose another input."
        : "ClerkME could not open that microphone. Check Chrome’s microphone permission.");
    } finally {
      replacementStream?.getTracks().forEach(track => track.stop());
      setMicrophoneSwitching(false);
    }
  };

  const clearConnectionTimeout = () => {
    if (connectionTimeoutRef.current !== null) {
      window.clearTimeout(connectionTimeoutRef.current);
      connectionTimeoutRef.current = null;
    }
  };

  const clearSpeechResponseTimer = () => {
    if (speechResponseTimerRef.current !== null) {
      window.clearTimeout(speechResponseTimerRef.current);
      speechResponseTimerRef.current = null;
    }
  };

  const clearVoiceListeningHint = () => {
    if (voiceListeningHintTimerRef.current !== null) {
      window.clearTimeout(voiceListeningHintTimerRef.current);
      voiceListeningHintTimerRef.current = null;
    }
  };

  const scheduleVoiceListeningHint = () => {
    clearVoiceListeningHint();
    if (!setupReadyRef.current || mutedRef.current || endingRef.current) return;
    voiceListeningHintTimerRef.current = window.setTimeout(() => {
      voiceListeningHintTimerRef.current = null;
      if (!setupReadyRef.current || mutedRef.current || endingRef.current || speechActiveRef.current || pendingSpeechTurnRef.current) return;
      setVoiceNotice("I haven’t detected your voice yet. Check Chrome’s selected microphone, then try speaking again.");
    }, 10000);
  };

  const reportVoiceDiagnostic = (stage: string, detail = "") => {
    const liveRequestId = liveRequestIdRef.current;
    if (!liveRequestId || voiceDiagnosticStagesRef.current.has(stage)) return;
    voiceDiagnosticStagesRef.current.add(stage);
    void fetch("/api/learning/assistant", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({ intent: "live-diagnostic", liveRequestId, stage, detail: detail.slice(0, 180) })
    }).then(response => {
      if (!response.ok) voiceDiagnosticStagesRef.current.delete(stage);
    }).catch(() => voiceDiagnosticStagesRef.current.delete(stage));
  };


  const clearPlayback = () => {
    outputSourcesRef.current.forEach(source => { try { source.stop(); } catch {} });
    outputSourcesRef.current.clear();
    nextPlaybackTimeRef.current = 0;
  };

  const releaseVoiceMedia = () => {
    processorRef.current?.disconnect();
    processorRef.current = null;
    sourceRef.current?.disconnect();
    sourceRef.current = null;
    silentGainRef.current?.disconnect();
    silentGainRef.current = null;
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    clearPlayback();
    const audioContext = audioContextRef.current;
    audioContextRef.current = null;
    if (audioContext && audioContext.state !== "closed") void audioContext.close();
  };

  const commitVoiceTranscript = () => {
    // A completed Live answer can arrive before its independent caption.
    // Defer the save until every captured utterance has a transcript result.
    if (pendingTranscriptionsRef.current > 0) {
      transcriptCommitRequestedRef.current = true;
      return;
    }
    transcriptCommitRequestedRef.current = false;
    const turns: ChatMessage[] = [];
    const student = studentTranscriptRef.current.trim();
    const assistant = assistantTranscriptRef.current.trim();
    studentTranscriptRef.current = "";
    assistantTranscriptRef.current = "";
    if (student) turns.push({ id: makeId(), role: "user", content: student, createdAt: stamp() });
    if (assistant) turns.push({ id: makeId(), role: "assistant", content: assistant, createdAt: stamp() });
    if (turns.length) appendMessages(activeThreadIdRef.current, turns);
    setVoiceTranscript("");
  };

  const clearLiveSpeechTimers = () => {
    if (liveSpeechRestartTimerRef.current !== null) window.clearTimeout(liveSpeechRestartTimerRef.current);
    liveSpeechRestartTimerRef.current = null;
    if (liveTextCommitTimerRef.current !== null) window.clearTimeout(liveTextCommitTimerRef.current);
    liveTextCommitTimerRef.current = null;
  };

  const sendLiveTextTurn = (socket: WebSocket, transcript: string) => {
    const text = transcript.trim();
    if (text.length < 2) return false;
    if (socket.readyState !== WebSocket.OPEN || !setupReadyRef.current) {
      setVoiceNotice("The Live connection is not ready. Please reconnect and repeat your question.");
      return false;
    }
    pendingSpeechTurnRef.current = true;
    assistantAudioReceivedRef.current = false;
    speechActiveRef.current = false;
    setMicrophoneLevel(0);
    clearVoiceListeningHint();
    clearSpeechResponseTimer();
    // Stop listening while ClerkME speaks. This prevents the browser recogniser
    // from hearing the tutor's own voice through the laptop speakers.
    const recognition = liveRecognitionRef.current;
    liveRecognitionRef.current = null;
    try { recognition?.stop(); } catch {}
    setNativeSpeechActive(false);
    try {
      // The exact browser-recognised text shown to the student is the content
      // sent to Gemini. No second speech recogniser interprets the same audio.
      socket.send(JSON.stringify({
        clientContent: {
          turns: [{ role: "user", parts: [{ text }] }],
          turnComplete: true
        }
      }));
    } catch {
      pendingSpeechTurnRef.current = false;
      setVoiceNotice("ClerkME could not send the recognised words. Please try again.");
      return false;
    }
    reportVoiceDiagnostic("client_text_turn_sent", "source=browser-speech-recognition; chars=" + text.length);
    setVoiceDiagnostics("The recognised text was sent to Gemini Live.");
    setVoiceNotice("ClerkME is responding to the words shown above…");
    speechResponseTimerRef.current = window.setTimeout(() => {
      speechResponseTimerRef.current = null;
      if (!pendingSpeechTurnRef.current || !setupReadyRef.current || endingRef.current) return;
      pendingSpeechTurnRef.current = false;
      setVoiceDiagnostics("The recognised text was sent, but Google Live did not return a spoken response.");
      setVoiceNotice("I received your words, but no spoken reply arrived. Please try again or use text chat.");
      commitVoiceTranscript();
      if (liveUsesNativeSpeechRef.current) startNativeLiveRecognition();
      else scheduleVoiceListeningHint();
    }, 25000);
    return true;
  };

  const startNativeLiveRecognition = () => {
    if (!liveUsesNativeSpeechRef.current || !setupReadyRef.current || mutedRef.current || endingRef.current) return false;
    if (liveRecognitionRef.current) return true;
    const recognition = createBrowserSpeechRecognition();
    if (!recognition) {
      liveUsesNativeSpeechRef.current = false;
      setNativeSpeechActive(false);
      setVoiceNotice("This browser does not support continuous speech recognition. Use the text chat or browser voice typing.");
      return false;
    }

    recognition.lang = navigator.language?.toLowerCase().startsWith("en-") ? navigator.language : "en-GB";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    liveRecognitionRef.current = recognition;
    setNativeSpeechActive(true);
    setVoiceDiagnostics("Browser speech recognition is listening for your words.");
    setVoiceNotice("Microphone on. Speak naturally; the words recognised by your browser will be sent to ClerkME.");
    reportVoiceDiagnostic("client_mic_ready", "input=browser-speech-recognition");
    recognition.onresult = event => {
      if (endingRef.current || mutedRef.current || !setupReadyRef.current) return;
      clearVoiceListeningHint();
      speechActiveRef.current = true;
      const finalParts: string[] = [];
      const interimParts: string[] = [];
      for (let index = event.resultIndex; index < event.results.length; index++) {
        const result = event.results[index];
        const words = (result[0]?.transcript || "").trim();
        if (!words) continue;
        if (result.isFinal) finalParts.push(words);
        else interimParts.push(words);
      }

      if (finalParts.length) {
        const finalText = finalParts.join(" ");
        liveRecognitionTurnBufferRef.current = appendTranscript(liveRecognitionTurnBufferRef.current, finalText);
        studentTranscriptRef.current = appendTranscript(studentTranscriptRef.current, finalText);
        setVoiceTranscript(current => appendTranscript(current, "You: " + finalText));
        setMicrophoneLevel(0.6);
        setVoiceNotice("Recognised: " + liveRecognitionTurnBufferRef.current.slice(-160));
        if (liveTextCommitTimerRef.current !== null) window.clearTimeout(liveTextCommitTimerRef.current);
        liveTextCommitTimerRef.current = window.setTimeout(() => {
          liveTextCommitTimerRef.current = null;
          const transcript = liveRecognitionTurnBufferRef.current.trim();
          liveRecognitionTurnBufferRef.current = "";
          const activeSocket = socketRef.current;
          if (!transcript || !activeSocket || !sendLiveTextTurn(activeSocket, transcript)) {
            if (transcript) setVoiceNotice("Your recognised words are saved above, but could not be sent. Please repeat them.");
          }
        }, 1000);
      } else if (interimParts.length) {
        setVoiceNotice("Listening: " + interimParts.join(" ").slice(0, 140));
        setMicrophoneLevel(0.28);
      }
    };
    recognition.onerror = event => {
      const code = event.error || "speech-recognition-error";
      if (code === "no-speech" || code === "aborted") return;
      liveUsesNativeSpeechRef.current = false;
      setNativeSpeechActive(false);
      setMicrophoneLevel(0);
      setVoiceNotice(code === "not-allowed" || code === "service-not-allowed"
        ? "Chrome blocked speech recognition. Allow microphone access for ClerkME, then end and restart Live Tutor."
        : code === "network"
          ? "Chrome's speech-recognition service could not connect. Check your internet connection, then restart Live Tutor."
          : "Browser speech recognition stopped (" + code + "). End this session and restart Live Tutor.");
    };
    recognition.onend = () => {
      if (liveRecognitionRef.current !== recognition) return;
      liveRecognitionRef.current = null;
      setMicrophoneLevel(0);
      if (liveUsesNativeSpeechRef.current && !endingRef.current && setupReadyRef.current && !mutedRef.current) {
        liveSpeechRestartTimerRef.current = window.setTimeout(() => {
          liveSpeechRestartTimerRef.current = null;
          startNativeLiveRecognition();
        }, 300);
      }
    };
    try {
      recognition.start();
      return true;
    } catch (error) {
      liveRecognitionRef.current = null;
      liveUsesNativeSpeechRef.current = false;
      setNativeSpeechActive(false);
      setVoiceNotice(error instanceof Error
        ? "Chrome could not start speech recognition: " + error.message
        : "Chrome could not start speech recognition. Check microphone access and restart Live Tutor.");
      return false;
    }
  };


  // Live receives the original PCM. Whisper is only used for the transcript
  // displayed to the student; its output never changes the model's audio input.
  const sendLiveAudioTurn = (
    socket: WebSocket,
    utterance: Int16Array,
    source: "live-auto" | "live-manual",
    durationSeconds: number,
    inputLevel: number
  ) => {
    if (socket.readyState !== WebSocket.OPEN || !setupReadyRef.current) {
      setVoiceNotice("The Live connection is not ready. Reconnect and try speaking again.");
      return false;
    }
    if (utterance.length < 4000) {
      reportVoiceDiagnostic("client_audio_turn_rejected", `source=${source}; samples=${utterance.length}; reason=short_audio`);
      setVoiceNotice("I did not capture enough speech. Please repeat your question.");
      scheduleVoiceListeningHint();
      return false;
    }
    if (!Number.isFinite(inputLevel) || inputLevel < 0.015) {
      reportVoiceDiagnostic("client_audio_turn_rejected", `source=${source}; samples=${utterance.length}; inputLevel=${Number.isFinite(inputLevel) ? inputLevel.toFixed(3) : "invalid"}; reason=low_microphone_signal`);
      setVoiceNotice("ClerkME received almost no microphone signal. Check the selected microphone, make sure it is unmuted, and try again.");
      scheduleVoiceListeningHint();
      return false;
    }

    const pendingAudio = pcmToBase64(utterance);
    pendingSpeechTurnRef.current = true;
    assistantAudioReceivedRef.current = false;
    clearVoiceListeningHint();
    clearSpeechResponseTimer();

    try {
      // Gemini 3.8 Live currently has a realtimeInput audio regression.
      // Submit this completed utterance as a discrete PCM audio turn instead.
      socket.send(JSON.stringify({
        clientContent: {
          turns: [{
            role: "user",
            parts: [{
              inlineData: {
                mimeType: "audio/pcm;rate=16000",
                data: pendingAudio
              }
            }]
          }],
          turnComplete: true
        }
      }));
    } catch {
      pendingSpeechTurnRef.current = false;
      clearSpeechResponseTimer();
      setVoiceNotice("Your audio could not be sent. Check the connection and try again.");
      scheduleVoiceListeningHint();
      return false;
    }

    reportVoiceDiagnostic("client_audio_turn_sent", `source=${source}; samples=${utterance.length}; duration=${durationSeconds.toFixed(2)}s; inputLevel=${inputLevel.toFixed(3)}`);
    setVoiceNotice("Your audio is with ClerkME. Preparing the spoken reply and transcript…");
    setVoiceDiagnostics("Original microphone audio sent to Live; preparing a separate caption for the conversation.");

    // Gemini 3.8 Live does not return inputTranscription for committed
    // clientContent audio turns. Whisper therefore produces the visible
    // caption/history independently. Its text is NEVER sent back to Gemini.
    pendingTranscriptionsRef.current += 1;
    const captionTask = transcriptionQueueRef.current.then(async () => {
      try {
        const transcript = await transcribeCapturedAudio(pcm16ToWavBlob(utterance), {
          source,
          liveRequestId: liveRequestIdRef.current,
          durationSeconds,
          inputLevel
        });
        studentTranscriptRef.current = appendTranscript(studentTranscriptRef.current, transcript);
        setVoiceTranscript(current => appendTranscript(current, "You: " + transcript));
        reportVoiceDiagnostic("client_speech_transcribed", `source=${source}; transcriptChars=${transcript.length}`);
      } catch (error) {
        const fallback = "[Voice transcript unavailable]";
        studentTranscriptRef.current = appendTranscript(studentTranscriptRef.current, fallback);
        setVoiceTranscript(current => appendTranscript(current, "You: " + fallback));
        reportVoiceDiagnostic("client_speech_transcribed", `source=${source}; transcript=unavailable`);
        if (!endingRef.current) {
          setVoiceNotice("ClerkME received your original audio. The spoken reply can continue, but its written transcript could not be prepared.");
          setVoiceDiagnostics(error instanceof Error
            ? "Original audio reached Live; separate transcription failed."
            : "Original audio reached Live; separate transcription unavailable.");
        }
      } finally {
        pendingTranscriptionsRef.current = Math.max(0, pendingTranscriptionsRef.current - 1);
        if (pendingTranscriptionsRef.current === 0 && transcriptCommitRequestedRef.current) {
          commitVoiceTranscript();
        }
      }
    });
    transcriptionQueueRef.current = captionTask.then(() => undefined, () => undefined);

    speechResponseTimerRef.current = window.setTimeout(() => {
      speechResponseTimerRef.current = null;
      if (!pendingSpeechTurnRef.current || !setupReadyRef.current || endingRef.current) return;
      pendingSpeechTurnRef.current = false;
      setVoiceDiagnostics("Your original audio was sent, but Google Live did not return a spoken response.");
      setVoiceNotice("I received your audio, but no spoken reply arrived. Please try again or use text chat.");
      commitVoiceTranscript();
    }, 25000);

    // The setup enables Gemini Live inputAudioTranscription. Use that single
    // transcript source for this call so the caption and spoken answer are
    // derived from the same audio session. Whisper remains for standalone notes.
    reportVoiceDiagnostic("client_live_audio_committed", `source=${source}; duration=${durationSeconds.toFixed(2)}s`);

    return true;
  };

  const sendCapturedVoiceTurn = (socket: WebSocket) => {
    if (socket.readyState !== WebSocket.OPEN || !setupReadyRef.current) return false;
    const sampleCount = pendingAudioSamplesRef.current;
    const detectedSamples = detectedSpeechSamplesRef.current;
    // Reject brief clicks/noise while retaining short spoken answers.
    if (sampleCount < 4000 || detectedSamples < 2400) {
      reportVoiceDiagnostic("client_audio_turn_rejected", `samples=${sampleCount}; speechSamples=${detectedSamples}; duration=${(sampleCount / 16000).toFixed(2)}s`);
      clearPendingAudio();
      speechActiveRef.current = false;
      lastSpeechAtRef.current = 0;
      pendingSpeechTurnRef.current = false;
      clearSpeechResponseTimer();
      setVoiceNotice("I detected a brief sound, but not enough clear speech. Please repeat your answer.");
      scheduleVoiceListeningHint();
      return false;
    }

    const utterance = new Int16Array(sampleCount);
    let offset = 0;
    for (const frame of pendingAudioFramesRef.current) {
      utterance.set(frame, offset);
      offset += frame.length;
    }
    let energy = 0;
    for (let index = 0; index < utterance.length; index++) {
      const value = utterance[index] / 32768;
      energy += value * value;
    }
    const inputLevel = Math.min(1, Math.sqrt(energy / utterance.length) * 45);
    const durationSeconds = sampleCount / 16000;

    clearPendingAudio();
    speechActiveRef.current = false;
    lastSpeechAtRef.current = 0;
    return sendLiveAudioTurn(socket, utterance, "live-auto", durationSeconds, inputLevel);
  };

  const stopLiveVoiceRecording = () => {
    if (liveFallbackStopTimerRef.current !== null) window.clearTimeout(liveFallbackStopTimerRef.current);
    liveFallbackStopTimerRef.current = null;
    const recorder = liveFallbackRecorderRef.current;
    if (recorder?.state !== "recording") return;
    setLiveFallbackRecording(false);
    setLiveFallbackProcessing(true);
    setVoiceNotice("Preparing your recorded answer…");
    try {
      recorder.stop();
    } catch {
      liveFallbackAttemptRef.current += 1;
      liveFallbackRecorderRef.current = null;
      liveFallbackChunksRef.current = [];
      manualLiveCaptureRef.current = false;
      setLiveFallbackProcessing(false);
      setVoiceNotice("The recording could not be stopped. Please try again.");
    }
  };

  const startLiveVoiceRecording = () => {
    if (liveFallbackRecording || liveFallbackRecorderRef.current?.state === "recording") {
      stopLiveVoiceRecording();
      return;
    }
    if (!setupReadyRef.current || voiceStatus !== "connected") {
      setVoiceNotice("Wait for ClerkME to finish connecting, then try recording again.");
      return;
    }
    if (mutedRef.current || voiceMuted) {
      setVoiceNotice("Unmute your microphone before recording an answer.");
      return;
    }
    if (pendingSpeechTurnRef.current) {
      setVoiceNotice("ClerkME is replying. You can record again when it has finished.");
      return;
    }
    const stream = streamRef.current;
    if (!stream || stream.getAudioTracks().every(track => track.readyState !== "live")) {
      setVoiceNotice("The selected microphone is no longer active. Choose a microphone and reconnect.");
      return;
    }
    if (typeof MediaRecorder === "undefined") {
      setVoiceNotice("This browser cannot record a voice message. Please use the text box below.");
      return;
    }

    const supportedTypes = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
    const mimeType = typeof MediaRecorder.isTypeSupported === "function"
      ? supportedTypes.find(type => MediaRecorder.isTypeSupported(type))
      : undefined;
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    } catch {
      setVoiceNotice("This browser could not start a voice recording. Please choose another microphone or use text chat.");
      return;
    }

    const attempt = ++liveFallbackAttemptRef.current;
    liveFallbackStartedAtRef.current = Date.now();
    liveFallbackPeakLevelRef.current = 0;
    manualLiveCaptureRef.current = true;
    clearPendingAudio();
    speechActiveRef.current = false;
    lastSpeechAtRef.current = 0;
    liveFallbackChunksRef.current = [];
    liveFallbackRecorderRef.current = recorder;
    recorder.ondataavailable = event => {
      if (event.data.size > 0) liveFallbackChunksRef.current.push(event.data);
    };
    recorder.onerror = () => {
      if (attempt !== liveFallbackAttemptRef.current) return;
      liveFallbackAttemptRef.current += 1;
      manualLiveCaptureRef.current = false;
      liveFallbackRecorderRef.current = null;
      liveFallbackChunksRef.current = [];
      if (liveFallbackStopTimerRef.current !== null) window.clearTimeout(liveFallbackStopTimerRef.current);
      liveFallbackStopTimerRef.current = null;
      setLiveFallbackRecording(false);
      setLiveFallbackProcessing(false);
      setVoiceNotice("Chrome could not capture this recording. Check the selected microphone and try again.");
      try { if (recorder.state === "recording") recorder.stop(); } catch {}
    };
    recorder.onstop = () => {
      if (liveFallbackRecorderRef.current === recorder) liveFallbackRecorderRef.current = null;
      if (liveFallbackStopTimerRef.current !== null) window.clearTimeout(liveFallbackStopTimerRef.current);
      liveFallbackStopTimerRef.current = null;
      const chunks = liveFallbackChunksRef.current;
      liveFallbackChunksRef.current = [];
      if (attempt !== liveFallbackAttemptRef.current || endingRef.current) return;

      const recordingType = (recorder.mimeType || chunks[0]?.type || mimeType || "").split(";")[0].toLowerCase();
      const recording = new Blob(chunks, { type: recordingType });
      const durationSeconds = liveFallbackStartedAtRef.current ? Math.max(0, (Date.now() - liveFallbackStartedAtRef.current) / 1000) : 0;
      const peakInputLevel = liveFallbackPeakLevelRef.current;
      liveFallbackStartedAtRef.current = 0;
      if (!recording.size) {
        manualLiveCaptureRef.current = false;
        setLiveFallbackProcessing(false);
        setVoiceNotice("Chrome captured no audio. Check the selected microphone and its input level, then try again.");
        scheduleVoiceListeningHint();
        return;
      }
      if (!["audio/webm", "audio/mp4", "audio/ogg", "audio/wav"].includes(recordingType)) {
        manualLiveCaptureRef.current = false;
        setLiveFallbackProcessing(false);
        setVoiceNotice("This browser returned an audio format ClerkME cannot transcribe. Try a different browser or use text chat.");
        scheduleVoiceListeningHint();
        return;
      }

      void (async () => {
        try {
          const socket = socketRef.current;
          if (!setupReadyRef.current || !socket || socket.readyState !== WebSocket.OPEN) {
            setVoiceNotice("The Live connection closed before your audio could be sent. Reconnect and try again.");
            return;
          }
          const utterance = await audioBlobToPcm16(recording);
          if (attempt !== liveFallbackAttemptRef.current || endingRef.current) return;
          sendLiveAudioTurn(socket, utterance, "live-manual", durationSeconds, peakInputLevel);
        } catch (error) {
          if (attempt === liveFallbackAttemptRef.current && !endingRef.current) {
            setVoiceNotice(error instanceof Error
              ? error.message
              : "ClerkME could not decode the recording. Please try again or use text chat.");
          }
        } finally {
          if (attempt === liveFallbackAttemptRef.current) {
            manualLiveCaptureRef.current = false;
            setLiveFallbackProcessing(false);
            if (!endingRef.current && setupReadyRef.current) scheduleVoiceListeningHint();
          }
        }
      })();
    };

    try {
      recorder.start(250);
      setLiveFallbackRecording(true);
      setLiveFallbackProcessing(false);
      setMicrophoneLevel(0);
      setVoiceNotice("Recording your answer. Speak now, then choose Stop & send.");
      liveFallbackStopTimerRef.current = window.setTimeout(() => {
        liveFallbackStopTimerRef.current = null;
        setVoiceNotice("The 30-second recording limit was reached. Sending your original audio…");
        stopLiveVoiceRecording();
      }, 30000);
    } catch {
      liveFallbackAttemptRef.current += 1;
      liveFallbackRecorderRef.current = null;
      liveFallbackChunksRef.current = [];
      manualLiveCaptureRef.current = false;
      setLiveFallbackRecording(false);
      setVoiceNotice("Chrome could not start recording. Check the selected microphone and try again.");
    }
  };

  const clearPendingAudio = () => {
    pendingAudioFramesRef.current = [];
    pendingAudioSamplesRef.current = 0;
    preRollFramesRef.current = [];
    preRollSamplesRef.current = 0;
    detectedSpeechSamplesRef.current = 0;
  };

  const stopVoiceCall = (notify = true) => {
    callAttemptRef.current += 1;
    clearConnectionTimeout();
    clearSpeechResponseTimer();
    clearVoiceListeningHint();
    pendingSpeechTurnRef.current = false;
    liveFallbackAttemptRef.current += 1;
    manualLiveCaptureRef.current = false;
    if (liveFallbackStopTimerRef.current !== null) window.clearTimeout(liveFallbackStopTimerRef.current);
    liveFallbackStopTimerRef.current = null;
    setLiveFallbackRecording(false);
    setLiveFallbackProcessing(false);
    const liveFallbackRecorder = liveFallbackRecorderRef.current;
    liveFallbackRecorderRef.current = null;
    liveFallbackChunksRef.current = [];
    try { if (liveFallbackRecorder?.state === "recording") liveFallbackRecorder.stop(); } catch {}
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    endingRef.current = true;
    clearLiveSpeechTimers();
    liveUsesNativeSpeechRef.current = false;
    const liveRecognition = liveRecognitionRef.current;
    liveRecognitionRef.current = null;
    try { liveRecognition?.stop(); } catch {}
    setNativeSpeechActive(false);
    liveRecognitionTurnBufferRef.current = "";
    const socket = socketRef.current;
    setupReadyRef.current = false;
    // Discard an unfinished utterance when the student ends the call.
    clearPendingAudio();
    speechActiveRef.current = false;
    lastSpeechAtRef.current = 0;
    socketRef.current = null;
    try { if (socket && socket.readyState < WebSocket.CLOSING) socket.close(1000, "Student ended voice session"); } catch {}
    releaseVoiceMedia();
    setMicrophoneLevel(0);
    setMicrophoneSwitching(false);
    mutedRef.current = false;
    setVoiceMuted(false);
    commitVoiceTranscript();
    sessionHandleRef.current = "";
    liveTokenExpiresAtRef.current = 0;
    reconnectAttemptsRef.current = 0;
    setVoiceStatus("idle");
    setVoiceReconnecting(false);
    if (notify) setVoiceNotice("Voice session ended. The conversation transcript has been added to your chat.");
  };

  const startVoiceCall = async (mode: VoiceMode = "tutor") => {
    if (voiceStatus !== "idle") return;
    if (pendingTranscriptionsRef.current > 0) {
      setNotice("ClerkME is finishing the transcript from your previous voice session. Please try again in a moment.");
      return;
    }
    transcriptionQueueRef.current = Promise.resolve();
    transcriptCommitRequestedRef.current = false;
    setVoiceMode(mode);
    setVoiceReconnecting(false);
    setVoiceNotice("");
    const nativeSpeechAvailable = Boolean(getBrowserSpeechRecognitionConstructor());
    if ((!nativeSpeechAvailable && !navigator.mediaDevices?.getUserMedia) || typeof WebSocket === "undefined" || typeof AudioContext === "undefined") {
      const message = "Live voice needs a modern browser with microphone access. You can continue with text chat.";
      setVoiceNotice(message);
      setNotice(message);
      return;
    }

    const attempt = ++callAttemptRef.current;
    endingRef.current = false;
    setupReadyRef.current = false;
    liveUsesNativeSpeechRef.current = nativeSpeechAvailable;
    setNativeSpeechActive(false);
    liveRecognitionTurnBufferRef.current = "";
    clearLiveSpeechTimers();
    setMicrophoneLevel(0);
    setMicrophoneSwitching(false);
    sessionHandleRef.current = "";
    liveTokenExpiresAtRef.current = 0;
    reconnectAttemptsRef.current = 0;
    voiceDiagnosticStagesRef.current.clear();
    liveFallbackAttemptRef.current += 1;
    manualLiveCaptureRef.current = false;
    setLiveFallbackRecording(false);
    setLiveFallbackProcessing(false);
    clearVoiceListeningHint();
    microphoneInputDetectedRef.current = false;
    assistantAudioReceivedRef.current = false;
    pendingSpeechTurnRef.current = false;
    clearSpeechResponseTimer();
    clearVoiceListeningHint();
    speechActiveRef.current = false;
    lastSpeechAtRef.current = 0;
    microphoneNoiseFloorRef.current = 0.00045;
    microphoneCalibrationUntilRef.current = Date.now() + 800;
    preRollFramesRef.current = [];
    preRollSamplesRef.current = 0;
    detectedSpeechSamplesRef.current = 0;
    liveRequestIdRef.current = "";
    setVoiceDiagnostics("Requesting microphone permission…");
    clearPendingAudio();
    startedAtRef.current = 0;
    studentTranscriptRef.current = "";
    assistantTranscriptRef.current = "";
    setVoiceTranscript("");
    setVoiceElapsed(0);
    setVoiceNotice("Preparing your secure voice session…");
    setVoiceStatus("connecting");

    try {
      if (nativeSpeechAvailable) {
        // Chrome handles microphone capture and speech recognition directly.
        // No MediaRecorder, custom PCM buffers or Whisper upload are needed.
        const audioContext = new AudioContext({ latencyHint: "interactive" });
        audioContextRef.current = audioContext;
        await audioContext.resume();
        setVoiceDiagnostics("Audio output is ready; Chrome will recognise your spoken words.");
        setVoiceNotice("Allow Chrome to use your microphone. Your recognised words will be shown before ClerkME responds.");
      } else {
        const audioConstraints: MediaTrackConstraints = {
          echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1
        };
        if (selectedAudioInput) audioConstraints.deviceId = { exact: selectedAudioInput };
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
        } catch (error) {
          if (!selectedAudioInput) throw error;
          const fallbackName = error instanceof DOMException ? error.name : "";
          if (!["NotFoundError", "OverconstrainedError"].includes(fallbackName)) throw error;
          setSelectedAudioInput("");
          setVoiceNotice("Your saved microphone is unavailable. Trying Chrome’s default input…");
          stream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }
          });
        }
        if (attempt !== callAttemptRef.current || endingRef.current) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }
        streamRef.current = stream;
        setSelectedAudioInput(stream.getAudioTracks()[0]?.getSettings().deviceId || selectedAudioInput);
        setMicrophoneLevel(0);
        void refreshAudioInputs();
        setVoiceDiagnostics("Microphone permission granted; preparing audio…");
        const audioContext = new AudioContext({ latencyHint: "interactive" });
        audioContextRef.current = audioContext;
        await audioContext.resume();
        setVoiceDiagnostics("Microphone is ready; requesting a secure Live session…");
        if (attempt !== callAttemptRef.current || endingRef.current) {
          stream.getTracks().forEach(track => track.stop());
          if (audioContext.state !== "closed") void audioContext.close();
          return;
        }

        const microphone = audioContext.createMediaStreamSource(stream);
        // Capture small microphone buffers locally; completed utterances are
        // encoded and sent as a single PCM audio turn after the student pauses.
        const processor = audioContext.createScriptProcessor(1024, 1, 1);
        const silentGain = audioContext.createGain();
        silentGain.gain.value = 0;
        sourceRef.current = microphone;
        processorRef.current = processor;
        silentGainRef.current = silentGain;
        processor.onaudioprocess = event => {
          const samples = event.inputBuffer.getChannelData(0);
          let energy = 0;
          for (let index = 0; index < samples.length; index++) energy += samples[index] * samples[index];
          const rms = Math.sqrt(energy / samples.length);
          const now = Date.now();

          // Briefly estimate the ambient microphone floor while idle. The window
          // starts after the processor is connected, not when permission is requested.
          if (now < microphoneCalibrationUntilRef.current &&
              !speechActiveRef.current && !pendingSpeechTurnRef.current && !manualLiveCaptureRef.current &&
              rms < 0.004) {
            microphoneNoiseFloorRef.current = Math.max(
              0.00035,
              Math.min(0.0035, microphoneNoiseFloorRef.current * 0.9 + rms * 0.1)
            );
          }
          if (!setupReadyRef.current) return;
          const socket = socketRef.current;
          if (mutedRef.current || !socket || socket.readyState !== WebSocket.OPEN) return;
          if (now - microphoneMeterUpdatedAtRef.current >= 120) {
            microphoneMeterUpdatedAtRef.current = now;
            const inputLevel = Math.min(1, rms * 45);
            setMicrophoneLevel(inputLevel);
            if (manualLiveCaptureRef.current) {
              liveFallbackPeakLevelRef.current = Math.max(liveFallbackPeakLevelRef.current, inputLevel);
            }
          }
          if (manualLiveCaptureRef.current || (!speechActiveRef.current && pendingSpeechTurnRef.current)) return;
          // Keep sensitivity for quieter speakers and soft opening syllables,
          // while adapting above the measured room-noise floor.
          const speechThreshold = Math.max(0.0012, Math.min(0.006, microphoneNoiseFloorRef.current * 1.8));
          const speechDetected = rms >= speechThreshold;
          const pcm = resampleTo16k(samples, audioContext.sampleRate);
          if (!pcm.length) return;

          if (!speechActiveRef.current && !speechDetected) {
            if (rms < microphoneNoiseFloorRef.current * 1.25) {
              microphoneNoiseFloorRef.current =
                microphoneNoiseFloorRef.current * 0.98 + rms * 0.02;
            }
            preRollFramesRef.current.push(pcm);
            preRollSamplesRef.current += pcm.length;
            // Retain the latest 500 ms so soft opening syllables are preserved.
            while (preRollSamplesRef.current > 8000 && preRollFramesRef.current.length) {
              const first = preRollFramesRef.current[0];
              const excess = preRollSamplesRef.current - 8000;
              if (first.length <= excess) {
                preRollFramesRef.current.shift();
                preRollSamplesRef.current -= first.length;
              } else {
                preRollFramesRef.current[0] = first.subarray(excess);
                preRollSamplesRef.current -= excess;
              }
            }
            return;
          }

          if (speechDetected && !microphoneInputDetectedRef.current) {
            microphoneInputDetectedRef.current = true;
            reportVoiceDiagnostic("client_speech_detected", `rms=${rms.toFixed(5)}; threshold=${speechThreshold.toFixed(5)}; noiseFloor=${microphoneNoiseFloorRef.current.toFixed(5)}; preRollMs=${Math.round(preRollSamplesRef.current / 16)}`);
            setVoiceDiagnostics("Microphone input detected. Capturing your question…");
          }

          if (speechDetected && !speechActiveRef.current) {
            speechActiveRef.current = true;
            pendingSpeechTurnRef.current = true;
            assistantAudioReceivedRef.current = false;
            clearSpeechResponseTimer();
            pendingAudioFramesRef.current = [...preRollFramesRef.current, pcm];
            pendingAudioSamplesRef.current = preRollSamplesRef.current + pcm.length;
            detectedSpeechSamplesRef.current = pcm.length;
            preRollFramesRef.current = [];
            preRollSamplesRef.current = 0;
            clearVoiceListeningHint();
            setVoiceNotice("I can hear you. Keep speaking, then pause when you finish.");
            lastSpeechAtRef.current = now;
            return;
          }

          pendingAudioFramesRef.current.push(pcm);
          pendingAudioSamplesRef.current += pcm.length;
          if (speechDetected) {
            detectedSpeechSamplesRef.current += pcm.length;
            lastSpeechAtRef.current = now;
          }

          // Commit the full utterance after 1.1 seconds of silence. Split very
          // long speech into bounded turns so the WebSocket payload stays safe.
          if (!speechDetected && now - lastSpeechAtRef.current >= 1100) {
            sendCapturedVoiceTurn(socket);
          } else if (pendingAudioSamplesRef.current >= 16000 * 30) {
            sendCapturedVoiceTurn(socket);
          }
        };

        microphoneCalibrationUntilRef.current = Date.now() + 700;
        microphone.connect(processor);
        processor.connect(silentGain);
        silentGain.connect(audioContext.destination);
  
      }

      const response = await fetch("/api/learning/assistant", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({
          intent: "live-token",
          voiceMode: mode,
          userName,
          history: activeMessages.slice(-10).map(message => ({ role: message.role, content: message.content })),
          attachmentText: attachment?.text || "",
          sourceName: attachment?.name || materialTitle || "",
          materialId
        })
      });
      const rawTokenResponse = await response.text();
      let tokenData: { token?: string; systemInstruction?: string; error?: string | Record<string, unknown>; code?: string; upstreamCode?: string; upstreamMessage?: string; requestId?: string; model?: string } = {};
      try { tokenData = JSON.parse(rawTokenResponse) as typeof tokenData; } catch { /* retain a safe preview of unexpected gateway responses below */ }
      if (!response.ok || typeof tokenData.token !== "string" || !tokenData.token) {
        const payload = tokenData as typeof tokenData & Record<string, unknown>;
        const nestedError = payload.error && typeof payload.error === "object"
          ? payload.error as Record<string, unknown>
          : null;
        const providerErrors = Array.isArray(payload.errors) ? payload.errors as Array<Record<string, unknown>> : [];
        const firstProviderError = providerErrors[0];
        const messageCandidate = [
          typeof payload.error === "string" ? payload.error : "",
          typeof nestedError?.message === "string" ? nestedError.message : "",
          typeof payload.message === "string" ? payload.message : "",
          typeof payload.detail === "string" ? payload.detail : "",
          typeof payload.upstreamMessage === "string" ? payload.upstreamMessage : "",
          typeof firstProviderError?.message === "string" ? firstProviderError.message : ""
        ].find(Boolean) || "";
        const codeCandidate = [
          payload.code, payload.upstreamCode, nestedError?.status, nestedError?.code,
          firstProviderError?.code, payload.status
        ].find(value => typeof value === "string" || typeof value === "number");
        const requestId = typeof payload.requestId === "string" ? payload.requestId
          : typeof payload.request_id === "string" ? payload.request_id : "";
        const reference = [
          typeof codeCandidate === "number" ? "code " + codeCandidate : codeCandidate,
          requestId ? "ref " + requestId : ""
        ].filter(Boolean).join(" / ");
        const safeMessage = String(messageCandidate)
          .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[redacted API key]")
          .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
          .slice(0, 200);
        const contentType = response.headers.get("content-type") || "unknown response type";
        const cfRay = response.headers.get("cf-ray");
        const htmlTitle = rawTokenResponse.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
        const gatewayHint = !contentType.toLowerCase().includes("json") && htmlTitle ? " · " + htmlTitle.slice(0, 90) : "";
        const keys = payload && typeof payload === "object" ? Object.keys(payload).slice(0, 10).join(",") : typeof payload;
        const diagnostics = ["HTTP " + response.status, contentType, cfRay ? "CF-Ray " + cfRay : ""].filter(Boolean).join(" · ");
        const diagnostic = " ( " + (reference ? reference + " · " : "") + diagnostics + gatewayHint + " )";
        const fallbackMessage = contentType.toLowerCase().includes("json")
          ? "ClerkME could not obtain a Live API session."
          : "The Live session endpoint returned a gateway response instead of its normal JSON reply.";
        const detail = safeMessage || (keys ? "JSON response fields: " + keys : fallbackMessage);
        throw new Error(detail + diagnostic);
      }
      if (attempt !== callAttemptRef.current || endingRef.current) return;
      const token = tokenData.token as string;
      setVoiceDiagnostics("Secure token issued; opening Google Live WebSocket…");
      const liveModel = typeof tokenData.model === "string" && tokenData.model.startsWith("models/")
        ? tokenData.model
        : "models/gemini-3.8-live";
      liveRequestIdRef.current = typeof tokenData.requestId === "string" ? tokenData.requestId : "";
      const voiceSystemInstruction = typeof tokenData.systemInstruction === "string" ? tokenData.systemInstruction : "";
      // Gemini's ephemeral-token guidance allows session resumption with this
      // same token for its 30-minute lifetime, even when uses is set to one.
      liveTokenExpiresAtRef.current = Date.now() + 30 * 60 * 1000;

      const connectSocket = (resumeHandle = "") => {
        if (attempt !== callAttemptRef.current || endingRef.current) return;
        setupReadyRef.current = false;
        if (resumeHandle) {
          // A partial speech turn cannot be continued on a fresh socket. Start
          // the next user utterance with a clean boundary after setup completes.
          speechActiveRef.current = false;
          lastSpeechAtRef.current = 0;
          pendingSpeechTurnRef.current = false;
          clearSpeechResponseTimer();
          clearPendingAudio();
        }
        clearConnectionTimeout();
        const endpoint = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=" + encodeURIComponent(token);
        const socket = new WebSocket(endpoint);
        socket.binaryType = "arraybuffer";
        socketRef.current = socket;
        connectionTimeoutRef.current = window.setTimeout(() => {
          if (attempt !== callAttemptRef.current || setupReadyRef.current) return;
          stopVoiceCall(false);
          const reference = liveRequestIdRef.current ? " (ref " + liveRequestIdRef.current + ")" : "";
          const message = resumeHandle
            ? "ClerkME could not restore the live session. Your completed transcript is saved; start another voice session to continue." + reference
            : "Google Live did not send setupComplete within 22 seconds. Check connectivity and retry." + reference;
          setVoiceNotice(message);
          setNotice(message);
        }, 22000);

        socket.onopen = () => {
          if (attempt !== callAttemptRef.current || endingRef.current) {
            try { socket.close(1000, "Session no longer active"); } catch {}
            return;
          }
          setVoiceDiagnostics("WebSocket connected; sending Live session setup…");
          socket.send(JSON.stringify({
            setup: {
              model: liveModel,
              ...(voiceSystemInstruction ? { systemInstruction: { parts: [{ text: voiceSystemInstruction }] } } : {}),
              generationConfig: {
                responseModalities: ["AUDIO"],
                speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: "Kore" } } }
              },
              // Student audio is sent as committed clientContent turns.
              // Those turns do not expose inputTranscription on this model path;
              // the separate Whisper caption is displayed without altering input.
              outputAudioTranscription: {},
              sessionResumption: resumeHandle ? { handle: resumeHandle } : {}
            }
          }));
        };

        socket.onmessage = async event => {
          let rawMessage = "";
          try {
            if (typeof event.data === "string") rawMessage = event.data;
            else if (event.data instanceof ArrayBuffer) rawMessage = new TextDecoder().decode(event.data);
            else if (event.data instanceof Blob) rawMessage = await event.data.text();
            else return;
          } catch {
            setVoiceNotice("Google Live sent a message ClerkME could not read. Reconnecting is recommended.");
            return;
          }
          let message: Record<string, any>;
          try { message = JSON.parse(rawMessage) as Record<string, any>; }
          catch {
            setVoiceNotice("Google Live returned an unreadable session message.");
            return;
          }
          const serverContent = message.serverContent as Record<string, any> | undefined;
          const resumptionUpdate = message.sessionResumptionUpdate ?? serverContent?.sessionResumptionUpdate;
          if (resumptionUpdate?.resumable && typeof resumptionUpdate.newHandle === "string" && resumptionUpdate.newHandle) {
            sessionHandleRef.current = resumptionUpdate.newHandle;
            reconnectAttemptsRef.current = 0;
          }

          const outputText = message.outputTranscription?.text ?? serverContent?.outputTranscription?.text;
          if (outputText) {
            reportVoiceDiagnostic("live_output_transcription");
            assistantTranscriptRef.current = appendTranscript(assistantTranscriptRef.current, String(outputText));
            setVoiceTranscript(current => appendTranscript(current, "ClerkME: " + String(outputText)));
            if (pendingSpeechTurnRef.current && !assistantAudioReceivedRef.current) {
              setVoiceNotice("ClerkME has your question and is preparing the spoken reply…");
              clearSpeechResponseTimer();
              speechResponseTimerRef.current = window.setTimeout(() => {
                speechResponseTimerRef.current = null;
                if (!pendingSpeechTurnRef.current || assistantAudioReceivedRef.current || !setupReadyRef.current || endingRef.current) return;
                pendingSpeechTurnRef.current = false;
                setVoiceDiagnostics("Google returned response text but no spoken audio.");
                setVoiceNotice("ClerkME prepared a written answer, but the audio was silent. The answer has been saved in chat.");
                commitVoiceTranscript();
                if (liveUsesNativeSpeechRef.current) startNativeLiveRecognition();
                else scheduleVoiceListeningHint();
              }, 12000);
            }
          }

          if (message.error) {
            clearConnectionTimeout();
            const serverError = typeof message.error === "string"
              ? message.error
              : String(message.error?.message || message.error?.status || "Unknown Live API error");
            const serverCode = message.error && typeof message.error === "object" && message.error.code != null
              ? " (Google error " + String(message.error.code) + ")"
              : "";
            const reference = liveRequestIdRef.current ? " · ref " + liveRequestIdRef.current : "";
            setVoiceDiagnostics("Google rejected Live setup" + serverCode + ": " + serverError.slice(0, 120));
            stopVoiceCall(false);
            const messageText = "Google Live rejected the session" + serverCode + ": " + serverError.slice(0, 180) + reference;
            setVoiceNotice(messageText);
            setNotice(messageText);
            return;
          }

          if (message.setupComplete) {
            clearConnectionTimeout();
            setupReadyRef.current = true;
            reportVoiceDiagnostic("client_mic_ready");
            reportVoiceDiagnostic("live_setup_complete");
            if (!startedAtRef.current) startedAtRef.current = Date.now();
            setVoiceStatus("connected");
            setVoiceReconnecting(false);
            if (resumeHandle) {
              setVoiceDiagnostics("Google Live session restored; continuing the conversation…");
              setVoiceNotice("Reconnected securely. Your live conversation is continuing.");
              if (liveUsesNativeSpeechRef.current) startNativeLiveRecognition();
            } else {
              const openingPrompt = mode === "viva"
                ? "Start this Viva session now. Greet me briefly by my first name, then ask which medical topic I want to be examined on. Do not ask an exam question until I answer. Keep the opening to one or two sentences."
                : "Start this Tutor session now. Greet me briefly by my first name, then ask what medical topic I want to learn. Keep the opening to one or two sentences and wait for my answer.";
              try {
                pendingSpeechTurnRef.current = true;
                assistantAudioReceivedRef.current = false;
                clearSpeechResponseTimer();
                socket.send(JSON.stringify({
                  clientContent: {
                    turns: [{ role: "user", parts: [{ text: openingPrompt }] }],
                    turnComplete: true
                  }
                }));
                setVoiceDiagnostics("Google Live session is ready; sending ClerkME's opening greeting…");
                setVoiceNotice("ClerkME is greeting you…");
                speechResponseTimerRef.current = window.setTimeout(() => {
                  speechResponseTimerRef.current = null;
                  if (!pendingSpeechTurnRef.current || !setupReadyRef.current || endingRef.current) return;
                  pendingSpeechTurnRef.current = false;
                  setVoiceDiagnostics("Google Live did not return the opening greeting as spoken audio.");
                  setVoiceNotice("ClerkME connected but did not speak. You can still ask your question.");
                  if (liveUsesNativeSpeechRef.current) startNativeLiveRecognition();
                }, 25000);
              } catch {
                pendingSpeechTurnRef.current = false;
                clearSpeechResponseTimer();
                setVoiceDiagnostics("Google Live connected, but the opening greeting could not be sent.");
                setVoiceNotice("ClerkME connected but could not start the greeting. You can still ask your question.");
                if (liveUsesNativeSpeechRef.current) startNativeLiveRecognition();
              }
            }
            return;
          }

          if (message.goAway) {
            setVoiceNotice("Refreshing the live connection to keep your session active…");
          }
          if (!serverContent) return;
          if (serverContent.interrupted) clearPlayback();
          const parts = Array.isArray(serverContent.modelTurn?.parts) ? serverContent.modelTurn.parts : [];
          for (const part of parts) {
            const audioData = part.inlineData?.data;
            if (typeof audioData !== "string" || audioData.length < 8) continue;
            reportVoiceDiagnostic("live_output_audio");
            if (pendingSpeechTurnRef.current) {
              pendingSpeechTurnRef.current = false;
              clearSpeechResponseTimer();
            }
            if (!assistantAudioReceivedRef.current) {
              assistantAudioReceivedRef.current = true;
              setVoiceDiagnostics("Google Live audio received; playing the spoken response…");
            }
            setVoiceNotice("ClerkME is speaking…");
            const context = audioContextRef.current;
            if (!context || context.state === "closed") continue;
            try {
              const pcm = base64ToPcm(audioData);
              if (pcm.length < 8) continue;
              const buffer = context.createBuffer(1, pcm.length, 24000);
              const channel = buffer.getChannelData(0);
              for (let i = 0; i < pcm.length; i++) channel[i] = pcm[i] / 32768;
              const player = context.createBufferSource();
              player.buffer = buffer;
              player.connect(context.destination);
              const startAt = Math.max(context.currentTime + 0.025, nextPlaybackTimeRef.current);
              nextPlaybackTimeRef.current = startAt + buffer.duration;
              outputSourcesRef.current.add(player);
              player.onended = () => outputSourcesRef.current.delete(player);
              player.start(startAt);
            } catch {
              setVoiceNotice("ClerkME's audio could not be played. Check your speaker or headphone output.");
            }
          }
          if (serverContent.turnComplete) {
            speechActiveRef.current = false;
            lastSpeechAtRef.current = 0;
            pendingSpeechTurnRef.current = false;
            clearSpeechResponseTimer();
            reportVoiceDiagnostic("live_turn_complete");
            if (!assistantAudioReceivedRef.current) {
              setVoiceDiagnostics("Google finished the turn without sending spoken audio.");
              setVoiceNotice("ClerkME finished the reply without audio. You can try another spoken question or use chat.");
            } else {
              setVoiceNotice("Microphone on. Speak naturally and pause when finished.");
            }
            commitVoiceTranscript();
            if (assistantAudioReceivedRef.current) scheduleVoiceListeningHint();
            if (liveUsesNativeSpeechRef.current && !liveRecognitionRef.current) startNativeLiveRecognition();
          }
        };

        socket.onerror = () => {
          reportVoiceDiagnostic("live_socket_error");
          // Browsers omit the handshake response body from the ErrorEvent.
          // Keep the socket alive until onclose so its close code and reason
          // can identify whether this is auth, configuration, or networking.
          setVoiceDiagnostics("Browser reported a WebSocket error; checking the close code…");
          setVoiceNotice(!setupReadyRef.current
            ? "Google Live is opening the secure connection…"
            : "The connection encountered a problem. Checking whether it can recover…");
        };

        socket.onclose = event => {
          if (endingRef.current || attempt !== callAttemptRef.current) return;
          reportVoiceDiagnostic("live_socket_close");
          const hadCompletedSetup = setupReadyRef.current;
          clearConnectionTimeout();
          commitVoiceTranscript();
          const handle = sessionHandleRef.current;
          const canResume = Boolean(
            handle &&
            Date.now() < liveTokenExpiresAtRef.current &&
            reconnectAttemptsRef.current < 2
          );
          if (canResume) {
            reconnectAttemptsRef.current += 1;
            setupReadyRef.current = false;
            setVoiceReconnecting(true);
            setVoiceStatus("connecting");
            setVoiceNotice("Reconnecting securely to keep your session active…");
            reconnectTimerRef.current = window.setTimeout(() => {
              reconnectTimerRef.current = null;
              if (attempt === callAttemptRef.current && !endingRef.current) connectSocket(handle);
            }, 350);
            return;
          }

          const closeReason = String(event.reason || "").slice(0, 160);
          const reference = liveRequestIdRef.current ? " · ref " + liveRequestIdRef.current : "";
          const messageText = event.code === 1000 && hadCompletedSetup
            ? "Voice session ended. The transcript is saved in this conversation."
            : "Google Live closed " + (hadCompletedSetup ? "the active session" : "before setup completed") +
              " (WebSocket " + event.code + (closeReason ? ": " + closeReason : "") + ")." + reference;
          setVoiceDiagnostics("Live WebSocket closed with code " + event.code + (closeReason ? ": " + closeReason : ""));
          stopVoiceCall(false);
          setVoiceNotice(messageText);
          setNotice(messageText);
        };
      };

      connectSocket();
    } catch (error) {
      if (attempt !== callAttemptRef.current || endingRef.current) return;
      stopVoiceCall(false);
      const name = error instanceof DOMException ? error.name : "";
      const messages: Record<string, string> = {
        NotAllowedError: "Microphone permission was denied. Allow microphone access in your browser settings and retry.",
        NotFoundError: "No microphone was found. Enable a microphone, then retry.",
        NotReadableError: "The microphone is being used by another app. Close that app and retry.",
        SecurityError: "Microphone access requires HTTPS. Open ClerkME using its secure address."
      };
      const message = messages[name] || (error instanceof Error ? error.message : "ClerkME could not start the voice session.");
      setVoiceDiagnostics("Live startup failed: " + message.slice(0, 140));
      setVoiceNotice(message);
      setNotice(message);
      setVoiceStatus("idle");
    }
  };
  const toggleMute = () => {
    const next = !mutedRef.current;
    const socket = socketRef.current;
    if (next) {
      clearVoiceListeningHint();
      setMicrophoneLevel(0);
      if (liveTextCommitTimerRef.current !== null) window.clearTimeout(liveTextCommitTimerRef.current);
      liveTextCommitTimerRef.current = null;
      const bufferedText = liveRecognitionTurnBufferRef.current.trim();
      liveRecognitionTurnBufferRef.current = "";
      if (bufferedText && socket?.readyState === WebSocket.OPEN && setupReadyRef.current) {
        sendLiveTextTurn(socket, bufferedText);
      }
      const recognition = liveRecognitionRef.current;
      liveRecognitionRef.current = null;
      try { recognition?.stop(); } catch {}
      setNativeSpeechActive(false);
      try {
        if (!liveUsesNativeSpeechRef.current && socket?.readyState === WebSocket.OPEN && setupReadyRef.current && speechActiveRef.current) {
          sendCapturedVoiceTurn(socket);
        }
      } catch {
        setVoiceNotice("The microphone could not be paused cleanly. End the session and reconnect.");
      }
      preRollFramesRef.current = [];
      preRollSamplesRef.current = 0;
    }
    mutedRef.current = next;
    setVoiceMuted(next);
    setVoiceNotice(next ? "Your microphone is muted." : "Microphone on. Continue speaking naturally.");
    if (!next) {
      if (liveUsesNativeSpeechRef.current && !pendingSpeechTurnRef.current) startNativeLiveRecognition();
      else if (!liveUsesNativeSpeechRef.current) scheduleVoiceListeningHint();
    }
  };

  useEffect(() => () => {
    endingRef.current = true;
    callAttemptRef.current += 1;
    clearConnectionTimeout();
    clearSpeechResponseTimer();
    clearVoiceListeningHint();
    clearLiveSpeechTimers();
    liveUsesNativeSpeechRef.current = false;
    try { liveRecognitionRef.current?.abort(); } catch {}
    liveRecognitionRef.current = null;
    try { dictationRecognitionRef.current?.abort(); } catch {}
    dictationRecognitionRef.current = null;
    clearDictationHint();
    liveFallbackAttemptRef.current += 1;
    manualLiveCaptureRef.current = false;
    if (liveFallbackStopTimerRef.current !== null) window.clearTimeout(liveFallbackStopTimerRef.current);
    liveFallbackStopTimerRef.current = null;
    const liveFallbackRecorder = liveFallbackRecorderRef.current;
    liveFallbackRecorderRef.current = null;
    liveFallbackChunksRef.current = [];
    try { if (liveFallbackRecorder?.state === "recording") liveFallbackRecorder.stop(); } catch {}
    if (reconnectTimerRef.current !== null) window.clearTimeout(reconnectTimerRef.current);
    reconnectTimerRef.current = null;
    pendingSpeechTurnRef.current = false;
    speechActiveRef.current = false;
    sessionHandleRef.current = "";
    liveTokenExpiresAtRef.current = 0;
    try { socketRef.current?.close(); } catch {}
    socketRef.current = null;
    releaseVoiceMedia();
    clearDictationHint();
    dictationAttemptRef.current += 1;
    if (dictationStopTimerRef.current !== null) window.clearTimeout(dictationStopTimerRef.current);
    dictationStopTimerRef.current = null;
    dictationRecorderRef.current?.stop();
    dictationRecorderRef.current = null;
    if (dictationMeterFrameRef.current !== null) window.cancelAnimationFrame(dictationMeterFrameRef.current);
    if (dictationMeterContextRef.current && dictationMeterContextRef.current.state !== "closed") void dictationMeterContextRef.current.close();
    try { dictationMeterSourceRef.current?.disconnect(); } catch {}
    dictationMeterSourceRef.current = null;
    dictationStreamRef.current?.getTracks().forEach(track => track.stop());
    dictationMeterFrameRef.current = null;
    dictationMeterContextRef.current = null;
    dictationStreamRef.current = null;
  }, []);

  const suggestions = [
    { icon: "sparkles" as AskIconName, title: "Explain a difficult topic", prompt: "Teach me a difficult medical topic step by step, using clinical examples and exam pearls." },
    { icon: "clipboard-check" as AskIconName, title: "Test my knowledge", prompt: "Create five challenging single-best-answer medical questions. Ask them one at a time and wait for my answer before explaining." },
    { icon: "layers" as AskIconName, title: "Create flashcards", prompt: "Help me turn the key facts in my lecture into concise active-recall flashcards." },
    { icon: "message" as AskIconName, title: "Viva by chat", prompt: "Act as a medical examiner and conduct a challenging Viva. Ask one question at a time and give feedback after each answer." }
  ];

  useEffect(() => {
    if (!hydrated) return;
    const field = composerRef.current;
    if (!field) return;
    field.style.height = "auto";
    const maximum = window.matchMedia("(max-width: 760px)").matches ? 96 : 150;
    const nextHeight = Math.min(Math.max(field.scrollHeight, 48), maximum);
    field.style.height = nextHeight + "px";
    field.style.overflowY = field.scrollHeight > maximum ? "auto" : "hidden";
  }, [draft, hydrated]);

  const sendAllowed = (draft.trim().length > 0 || hasContext) && !sending && !extracting;
  const currentTitle = activeThread?.title || "New conversation";

  if (!hydrated) return <section className="ask-workspace-loading"><span className="ask-loading-mark"><img src="/clerkme-mark-navy.svg" alt="" width={38} height={38} decoding="async"/></span><p>Preparing your learning assistant…</p></section>;

  return (
    <section className="ask-clerkme" aria-label="Ask ClerkME AI learning workspace">
      <div className={"ask-workspace" + (historyCollapsed ? " is-history-collapsed" : "")}>
        <aside id="ask-conversation-history" className={"ask-history-panel" + (showHistoryMobile ? " is-mobile-open" : "")}>
          <div className="ask-history-top">
            <div className="ask-history-brand"><span className="ask-history-brand-mark"><img src="/clerkme-mark-navy.svg" alt="" width="34" height="34" decoding="async"/></span><div><strong>Ask ClerkME</strong><small>YOUR MEDICAL LEARNING COMPANION</small></div></div>
            <button type="button" className="ask-icon-button ask-history-close" onClick={() => setShowHistoryMobile(false)} aria-label="Close conversation history"><AskIcon name="x"/></button>
          </div>
          <button type="button" className="ask-new-chat" onClick={createConversation}><span><AskIcon name="plus" size={16}/></span> New conversation</button>
          <div className="ask-history-heading"><span>RECENT CONVERSATIONS</span><span>{threads.length}</span></div>
          <div className="ask-history-list">
            {threads.map(thread => (
              <button type="button" key={thread.id} className={"ask-history-item" + (thread.id === activeThreadId ? " is-active" : "")} onClick={() => selectConversation(thread.id)}>
                <span className="ask-history-item-icon"><AskIcon name="message" size={14}/></span>
                <span><strong>{thread.title}</strong><small>{thread.messages.length ? thread.messages.length + " messages" : "New conversation"}</small></span>
              </button>
            ))}
          </div>
          <div className="ask-history-footer"><span className="ask-history-footer-mark"><AskIcon name="shield-check" size={12}/></span><span>Saved in this browser for this account</span></div>
        </aside>

        {showHistoryMobile && <button type="button" className="ask-history-scrim" onClick={() => setShowHistoryMobile(false)} aria-label="Close history"/>}

        <div className="ask-conversation">
          <header className="ask-conversation-header">
            <div className="ask-conversation-heading">
              <button type="button" className="ask-icon-button ask-desktop-history" onClick={() => setHistoryCollapsed(value => !value)} aria-label={historyCollapsed ? "Show conversation history" : "Hide conversation history"} aria-expanded={!historyCollapsed} aria-controls="ask-conversation-history"><AskIcon name="menu" size={18}/></button>
              <button type="button" className="ask-icon-button ask-mobile-home" onClick={onBack} aria-label="Back to Home" title="Back to Home"><AskIcon name="arrow-left" size={18}/></button>
              <button type="button" className="ask-icon-button ask-mobile-history" onClick={() => setShowHistoryMobile(true)} aria-label="Open conversation history" aria-expanded={showHistoryMobile} aria-controls="ask-conversation-history"><AskIcon name="menu" size={18}/></button>
              <span className="ask-conversation-mark"><img src="/clerkme-mark-navy.svg" alt="" width="32" height="32" decoding="async"/></span>
              <div><strong>{currentTitle}</strong><small><i/> Medical learning assistant</small></div>
            </div>
            <div className="ask-header-actions">
              <button type="button" className="ask-header-action" onClick={createConversation} aria-label="Start a new conversation" title="Start a new conversation"><AskIcon name="plus" size={16}/> <span>New chat</span></button>
              {(attachment || materialId) && <button type="button" className="ask-icon-button ask-clear-source" onClick={() => { setAttachment(null); setMaterialId(""); setMaterialTitle(""); }} aria-label="Clear attached learning source" title="Clear attached source"><AskIcon name="x" size={15}/></button>}
            </div>
          </header>

          <div className={"ask-message-scroll" + (!activeMessages.length ? " is-welcome" : "")}>
            {activeMessages.length === 0 ? (
              <div className="ask-welcome">
                <span className="ask-welcome-kicker">YOUR PERSONAL MEDICAL LEARNING SPACE</span>
                <div className="ask-welcome-orb" aria-hidden="true"><span><img src="/clerkme-mark-navy.svg" alt="" width="48" height="48" decoding="async"/></span><i/><b/></div>
                <h1>Good to see you, {userName.trim() || "future clinician"}.</h1>
                <p className="ask-welcome-message">{WELCOME_MESSAGES[welcomeMessageIndex]}</p>
                <span className="ask-welcome-prompt">What would you like to learn today?</span>
                <div className="ask-shortcut-row" role="group" aria-label="Quick learning tools">
                  {suggestions.map(item => (
                    <button type="button" key={item.title} onClick={() => void sendMessage(item.prompt)} disabled={sending}>
                      <span><AskIcon name={item.icon} size={15}/></span><strong>{item.title}</strong>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="ask-message-list">
                <div className="ask-date-divider"><span>YOUR CONVERSATION</span></div>
                {activeMessages.map((message, index) => {
                  const previousUser = message.role === "assistant"
                    ? [...activeMessages.slice(0, index)].reverse().find(item => item.role === "user")
                    : undefined;
                  const canRegenerate = Boolean(previousUser && (!previousUser.attachmentName || previousUser.attachmentText || previousUser.materialId));
                  return <AssistantMessage
                  key={message.id}
                  message={message}
                  onRegenerate={regenerateAnswer}
                  canRegenerate={canRegenerate}
                  regenerateBusy={regeneratingMessageId === message.id}
                  onShare={shareAssistantResponse}
                  onCopyShare={copySharedLink}
                  onRevokeShare={revokeSharedLink}
                  shareLink={sharedLinks[message.id]}
                  shareBusy={sharingMessageId === message.id}
                  shareFeedback={shareFeedback[message.id] || ""}
                />;})}
                {sending && <div className="ask-message-row is-assistant"><span className="ask-message-avatar ask-message-avatar-brand" aria-label="ClerkME"><img src="/clerkme-mark-navy.svg" alt="" width="26" height="26" decoding="async"/></span><div className="ask-thinking"><i/><i/><i/><span>ClerkME is thinking</span></div></div>}
                <div ref={messagesEndRef}/>
              </div>
            )}
          </div>

          <div className="ask-composer-area">
            {(attachment || materialId) && (
              <div className="ask-source-chip">
                <span><AskIcon name="file" size={15}/></span><span><strong>{attachment?.name || materialTitle}</strong><small>{materialId ? "Saved lecture · private library" : "Lecture text ready · " + (attachment?.characters || 0).toLocaleString() + " characters"}</small></span>
                <button type="button" onClick={() => { setAttachment(null); setMaterialId(""); setMaterialTitle(""); }} aria-label="Remove attached source"><AskIcon name="x" size={14}/></button>
              </div>
            )}
            {showMaterials && (
              <div className="ask-material-picker" id="ask-material-picker">
                <div><strong>Choose from My materials</strong><button type="button" onClick={() => setShowMaterials(false)} aria-label="Close materials picker"><AskIcon name="x" size={14}/></button></div>
                {materials.length ? materials.map(material => (
                  <button type="button" key={material.id} onClick={() => selectMaterial(material)}>
                    <span><AskIcon name="file" size={15}/></span><span><strong>{material.title}</strong><small>{material.unit || "Uploaded lecture"}</small></span><b><AskIcon name="plus" size={14}/></b>
                  </button>
                )) : <p>No saved lectures found. Upload a file using Attach.</p>}
              </div>
            )}
            {notice && <p className="ask-notice" role="alert">{notice}</p>}
            <form className="ask-composer" onSubmit={event => { event.preventDefault(); void sendMessage(); }}>
              <details className="ask-add-menu">
                <summary className="ask-add-trigger" aria-label="Add a file, choose materials or open Viva" title="Add to your question">
                  <AskIcon name="plus" size={21}/>
                </summary>
                <div className="ask-add-menu-popover" role="group" aria-label="Add to your ClerkME question">
                  <button type="button" className="ask-add-menu-item" onClick={event => { event.currentTarget.closest("details")?.removeAttribute("open"); fileInputRef.current?.click(); }} disabled={extracting}>
                    <span><AskIcon name="paperclip" size={16}/></span>
                    <span><strong>{extracting ? "Reading file…" : "Attach a file"}</strong><small>PDF, Word, PowerPoint and more</small></span>
                  </button>
                  <button type="button" className="ask-add-menu-item" onClick={event => { event.currentTarget.closest("details")?.removeAttribute("open"); setShowMaterials(value => !value); setNotice(""); }} aria-expanded={showMaterials}>
                    <span><AskIcon name="folder" size={16}/></span>
                    <span><strong>My materials</strong><small>Use one of your saved lectures</small></span>
                  </button>
                  <button type="button" className="ask-add-menu-item" onClick={event => { event.currentTarget.closest("details")?.removeAttribute("open"); void startVoiceCall("viva"); }} disabled={voiceStatus !== "idle" || dictating || dictationProcessing}>
                    <span><AskIcon name="clipboard-check" size={16}/></span>
                    <span><strong>Viva exam</strong><small>Practise with a clinical examiner</small></span>
                  </button>
                  {audioInputs.length > 1 && !nativeSpeechSupported && <label className="ask-add-menu-input"><span>Microphone input</span><select value={selectedAudioInput} disabled={dictating || microphoneSwitching || dictationProcessing} onChange={event => setSelectedAudioInput(event.target.value)} aria-label="Choose microphone input"><option value="">Default</option>{audioInputs.map(input => <option key={input.deviceId} value={input.deviceId}>{input.label}</option>)}</select></label>}
                </div>
              </details>
              <input ref={fileInputRef} type="file" accept={STUDY_FILE_ACCEPT} hidden onChange={event => void pickFile(event.target.files?.[0])}/>
              <textarea
                ref={composerRef}
                rows={1}
                value={draft}
                onChange={event => setDraft(event.currentTarget.value)}
                onKeyDown={event => {
                  if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void sendMessage(); }
                }}
                placeholder="Ask ClerkME anything…"
                aria-label="Ask ClerkME a question"
                aria-describedby="ask-composer-help"
                disabled={sending}
              />
              <button
                type="button"
                className={"ask-composer-mic-button" + (dictating ? " is-recording" : "")}
                onClick={() => void startDictation()}
                disabled={dictationProcessing || voiceStatus !== "idle"}
                aria-label={dictating ? "Stop voice note recording" : dictationProcessing ? "Transcribing voice note" : "Record a voice note"}
                aria-pressed={dictating}
                title={dictating ? "Stop recording" : "Record a voice note"}
              >
                <AskIcon name={dictating ? "mic-off" : "mic"} size={20}/>
              </button>
              {draft.trim().length > 0 || hasContext ? (
                <button type="submit" className="ask-composer-primary-button" disabled={!sendAllowed} aria-label="Send message" title="Send message">
                  <AskIcon name="arrow-up" size={20}/>
                </button>
              ) : (
                <button type="button" className="ask-composer-primary-button is-voice" onClick={() => void startVoiceCall("tutor")} disabled={voiceStatus !== "idle" || dictating || dictationProcessing} aria-label="Start live voice with ClerkME" title="Talk naturally with ClerkME">
                  <AskIcon name="waveform" size={21}/>
                </button>
              )}
              <div id="ask-composer-help" className="ask-composer-foot"><span>Enter to send · Shift + Enter for a new line. Use the microphone for a voice note or the voice button to talk live.</span></div>
            </form>
          </div>
        </div>
      </div>

      {voiceStatus !== "idle" && (
        <div className="ask-voice-overlay" role="dialog" aria-modal="true" aria-label={voiceMode === "viva" ? "Viva examiner voice session" : "Live voice conversation with ClerkME"}>
          <section className="ask-voice-card">
            <div className="ask-voice-top">
              <button type="button" className="ask-icon-button" onClick={() => stopVoiceCall(true)} aria-label="Close voice conversation"><AskIcon name="x"/></button>
              <span>{voiceMode === "viva" ? "CLERKME · VIVA EXAMINER" : "CLERKME · LIVE VOICE"}</span>
              <span className="ask-voice-live-dot"/>
            </div>
            <div className={"ask-voice-orb" + (voiceStatus === "connected" ? " is-listening" : " is-connecting")}><span><img src="/clerkme-mark-navy.svg" alt="" width="64" height="64" decoding="async"/></span><i/><b/></div>
            <span className="ask-voice-state">{voiceStatus === "connecting"
              ? (voiceReconnecting ? "RESTORING LIVE CONNECTION" : "CONNECTING TO CLERKME")
              : voiceMuted ? "MICROPHONE MUTED" : voiceMode === "viva" ? "VIVA SESSION ACTIVE" : "YOU'RE TALKING TO CLERKME"}</span>
            <h2>{voiceStatus === "connecting"
              ? (voiceReconnecting ? "Reconnecting securely…" : voiceMode === "viva" ? "Preparing your Viva examiner…" : "Getting your voice session ready…")
              : (voiceMode === "viva" ? "Your Viva is under way" : "What would you like to learn?")}</h2>
            <p className="ask-voice-subtitle">{voiceStatus === "connecting"
              ? (voiceReconnecting ? "Your conversation is being preserved. Stay on this screen while ClerkME restores the audio connection." : "Allow microphone access when your browser asks.")
              : voiceMode === "viva"
                ? "Answer aloud, one question at a time. ClerkME will give examiner-style feedback after each response."
                : "Speak naturally. You can interrupt, ask follow-up questions and change direction at any time."}</p>
            {voiceStatus === "connected" && <span className="ask-voice-timer">{formatClock(voiceElapsed)}</span>}
            {voiceStatus === "connected" && (
              <div className="ask-voice-mic-check">
                {nativeSpeechSupported ? (
                  <>
                    <div className="ask-voice-mic-heading">
                      <label>Voice input</label>
                      <strong>Chrome speech recognition</strong>
                    </div>
                    <div className="ask-voice-meter" role="meter" aria-label="Speech activity" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(microphoneLevel * 100)}>
                      <span style={{ width: Math.round(microphoneLevel * 100) + "%" }}/>
                    </div>
                    <small>Using the default microphone selected by your browser. Speak clearly and pause between questions.</small>
                  </>
                ) : (
                  <>
                    <div className="ask-voice-mic-heading">
                      <label htmlFor="ask-voice-mic-select">Microphone input</label>
                      <select
                        id="ask-voice-mic-select"
                        value={selectedAudioInput}
                        disabled={microphoneSwitching || liveFallbackRecording || liveFallbackProcessing || audioInputs.length === 0}
                        onChange={event => void switchVoiceInput(event.target.value)}
                        aria-label="Choose a microphone"
                      >
                        <option value="">Default microphone</option>
                        {audioInputs.map(input => <option key={input.deviceId} value={input.deviceId}>{input.label}</option>)}
                      </select>
                    </div>
                    <div className="ask-voice-meter" role="meter" aria-label="Microphone input level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(microphoneLevel * 100)}>
                      <span style={{ width: Math.round(microphoneLevel * 100) + "%" }}/>
                    </div>
                    <small>{microphoneSwitching ? "Changing microphone…" : microphoneLevel > 0.05 ? "Microphone signal detected" : "Speak to check the microphone"}</small>
                  </>
                )}
              </div>
            )}
            <div className="ask-voice-transcript" aria-live="polite">
              {voiceTranscript || (voiceStatus === "connected" ? "ClerkME is greeting you…" : "Preparing a secure connection…")}
            </div>
            <small className="ask-voice-caption-note">{nativeSpeechSupported
              ? "Chrome’s speech service recognises your words. The exact text shown above is sent to ClerkME."
              : "ClerkME listens to your original audio. The text above is an automatic caption."}</small>
            {voiceNotice && <p className="ask-voice-notice" role="status">{voiceNotice}</p>}
            {voiceStatus === "connected" && !nativeSpeechSupported && <div className="ask-voice-fallback">
              <button type="button" className={liveFallbackRecording ? "is-recording" : ""} onClick={() => liveFallbackRecording ? stopLiveVoiceRecording() : startLiveVoiceRecording()} disabled={liveFallbackProcessing} aria-label={liveFallbackRecording ? "Stop and send recorded answer" : liveFallbackProcessing ? "Preparing recorded answer" : "Record a voice answer"}>
                <AskIcon name={liveFallbackRecording ? "x" : "mic"} size={15}/>
                <span>{liveFallbackRecording ? "Stop & send" : liveFallbackProcessing ? "Preparing…" : "Record a voice answer"}</span>
              </button>
              <small>{liveFallbackRecording ? "Speak now. Your recording stops after 30 seconds." : liveFallbackProcessing ? "Your words will be sent into this spoken conversation." : "Live listens automatically. If it misses you, record up to 30 seconds and send it."}</small>
            </div>}
            <div className="ask-voice-controls">
              <button type="button" onClick={toggleMute} disabled={voiceStatus !== "connected" || liveFallbackRecording || liveFallbackProcessing} className={voiceMuted ? "is-muted" : ""} aria-label={voiceMuted ? "Unmute microphone" : "Mute microphone"}><span><AskIcon name={voiceMuted ? "mic-off" : "mic"} size={17}/></span><small>{voiceMuted ? "Unmute" : "Mute"}</small></button>
              <button type="button" className="ask-voice-end" onClick={() => stopVoiceCall(true)}><span><AskIcon name="x" size={17}/></span><small>End session</small></button>
              <button type="button" onClick={() => setVoiceNotice("Use headphones if you hear an echo. Your transcript will be saved in the conversation.")}><span><AskIcon name="message" size={17}/></span><small>Help</small></button>
            </div>
            <p className="ask-voice-disclaimer">Educational support only. Do not share identifiable real-patient information.</p>
          </section>
        </div>
      )}
    </section>
  );
}
