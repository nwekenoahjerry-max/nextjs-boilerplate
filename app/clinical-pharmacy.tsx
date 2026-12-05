"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import "./clinical-pharmacy.css";

type Tool = "home" | "reference" | "authenticity" | "interactions" | "learning";
type ReferenceMode = "disease" | "medicine";
type BarcodeResult = { rawValue?: string };

type BarcodeDetectorLike = {
  detect(source: HTMLVideoElement): Promise<BarcodeResult[]>;
};
type BarcodeDetectorConstructorLike = new (options?: { formats?: string[] }) => BarcodeDetectorLike;

type ParsedMedicineCode = {
  url?: string;
  domain?: string;
  gtin?: string;
  lot?: string;
  expiry?: string;
  serial?: string;
  registrationNumber?: string;
  packCode12?: string;
  isGs1Resolver: boolean;
  isGs1DigitalLink: boolean;
  isVerifyNg: boolean;
};

function extractNafdacRegistration(value: string): string {
  const match = value.match(/\bNAFDAC(?:\s+(?:REG(?:ISTRATION)?(?:\s+(?:NO|NUMBER))?|NO\.?))?\s*[:#-]?\s*([A-Z0-9][A-Z0-9/-]{3,})/i);
  return match?.[1]?.replace(/[.,;]+$/, "") || "";
}

function parseMedicineCode(raw: string): ParsedMedicineCode {
  const parsed: ParsedMedicineCode = { isGs1Resolver: false, isGs1DigitalLink: false, isVerifyNg: false };
  const source = raw.trim();
  if (!source) return parsed;

  const urlText = source.match(/https?:\/\/[^\s"'<>]+/i)?.[0]?.replace(/[),.;]+$/, "");
  if (urlText) {
    try {
      const url = new URL(urlText);
      if (url.protocol === "https:" || url.protocol === "http:") {
        parsed.url = url.toString();
        parsed.domain = url.hostname;
        const hostname = url.hostname.toLowerCase().replace(/^www\./, "");
        parsed.isGs1Resolver = hostname === "id.gs1.org" || hostname.endsWith(".gs1.org");
        parsed.isVerifyNg = hostname === "verifyng.org" || hostname.endsWith(".verifyng.org");
        const path = url.pathname.split("/").filter(Boolean);
        for (let i = 0; i + 1 < path.length; i += 1) {
          const ai = path[i].toLowerCase();
          const value = decodeURIComponent(path[i + 1]);
          if (ai === "01" || ai === "gtin") parsed.gtin = value;
          if (ai === "10" || ai === "lot" || ai === "batch") parsed.lot = value;
          if (ai === "17" || ai === "exp" || ai === "expiry") parsed.expiry = value;
          if (ai === "21" || ai === "ser" || ai === "serial") parsed.serial = value;
        }
        parsed.isGs1DigitalLink = Boolean(parsed.gtin && (parsed.isGs1Resolver || path.some(segment => segment.toLowerCase() === "gtin")));
        if (parsed.isVerifyNg) {
          const tokenInPath = path.find(segment => /^\d{12}$/.test(segment));
          const tokenInQuery = ["code", "token", "id", "serial"].map(key => url.searchParams.get(key)).find(value => value && /^\d{12}$/.test(value));
          parsed.packCode12 = tokenInPath || tokenInQuery || undefined;
        }
        const aliases: Record<string, keyof Pick<ParsedMedicineCode, "gtin" | "lot" | "expiry" | "serial">> = {
          "01": "gtin", gtin: "gtin", gtin14: "gtin",
          "10": "lot", lot: "lot", batch: "lot", batchno: "lot",
          "17": "expiry", exp: "expiry", expiry: "expiry", expiration: "expiry",
          "21": "serial", ser: "serial", serial: "serial", sn: "serial", serialnumber: "serial"
        };
        url.searchParams.forEach((value, key) => {
          const target = aliases[key.toLowerCase().replace(/[-_]/g, "")];
          if (target && !parsed[target]) parsed[target] = value;
        });
      }
    } catch {
      // The scanned string may contain a URL-like token that is not a valid web address.
    }
  }

  const setAi = (ai: string, value: string) => {
    const clean = value.trim().replace(/[\u001d\r\n]+$/, "");
    if (!clean) return;
    if (ai === "01" && !parsed.gtin) parsed.gtin = clean;
    if (ai === "10" && !parsed.lot) parsed.lot = clean;
    if (ai === "17" && !parsed.expiry) parsed.expiry = clean;
    if (ai === "21" && !parsed.serial) parsed.serial = clean;
  };

  for (const match of source.matchAll(/\((01|10|17|21)\)([^()\u001d]+)/g)) {
    setAi(match[1], match[2]);
  }
  const elementString = source.replace(/^\][A-Za-z0-9]/, "").replace(/\u001d/g, "\n");
  const compactGtin = elementString.match(/(?:^|\n)01(\d{14})/);
  if (compactGtin) setAi("01", compactGtin[1]);
  if (compactGtin) {
    let remaining = elementString.slice(elementString.indexOf(compactGtin[0]) + compactGtin[0].length);
    while (remaining) {
      remaining = remaining.replace(/^[\n\u001d]+/, "");
      if (remaining.startsWith("17") && /^17\d{6}/.test(remaining)) {
        setAi("17", remaining.slice(2, 8));
        remaining = remaining.slice(8);
        continue;
      }
      const variableAi = remaining.match(/^(10|21)([^\n\u001d]*)/);
      if (variableAi) {
        setAi(variableAi[1], variableAi[2]);
        remaining = remaining.slice(variableAi[0].length);
        continue;
      }
      break;
    }
  }

  const labelledNafdac = extractNafdacRegistration(source);
  if (labelledNafdac) parsed.registrationNumber = labelledNafdac;
  const packedDigits = source.replace(/[\s-]/g, "");
  const labelledPackCode = source.match(/(?:verifyng|verification\s*code|authentication\s*code|pack\s*code|unique\s*code)[^0-9]*(\d{12})/i)?.[1];
  const urlPackCode = source.match(/(?:[?&/]|^)(?:code|token|id)[=/:](\d{12})(?:[&#/]|$)/i)?.[1];
  if (labelledPackCode || urlPackCode || /^\d{12}$/.test(packedDigits)) {
    parsed.packCode12 = labelledPackCode || urlPackCode || packedDigits;
  }

  if (parsed.expiry && /^\d{6}$/.test(parsed.expiry)) {
    const value = parsed.expiry;
    const year = Number(value.slice(0, 2));
    const month = value.slice(2, 4);
    const day = value.slice(4, 6);
    parsed.expiry = `20${String(year).padStart(2, "0")}-${month}-${day === "00" ? "last day" : day}`;
  }
  return parsed;
}

const tools: Array<{
  id: Exclude<Tool, "home">;
  number: string;
  title: string;
  description: string;
  action: string;
  icon: string;
  tag: string;
}> = [
  {
    id: "reference",
    number: "01",
    title: "Drug & disease reference",
    description: "Search an illness or a medicine. Explore therapeutic options, reference doses, adverse effects, contraindications and key counselling points.",
    action: "Explore medicines",
    icon: "capsule",
    tag: "THERAPEUTICS"
  },
  {
    id: "authenticity",
    number: "02",
    title: "Medicine authenticity checker",
    description: "Scan a pack QR code or enter its NAFDAC registration number. Check the official registration record and learn how to authenticate the individual pack.",
    action: "Check a medicine",
    icon: "scan",
    tag: "MEDICINE SAFETY"
  },
  {
    id: "interactions",
    number: "03",
    title: "Drug interaction checker",
    description: "Review a combination of medicines for clinically important interactions, mechanisms, severity, precautions and monitoring.",
    action: "Check interactions",
    icon: "interactions",
    tag: "PRESCRIPTION SAFETY"
  },
  {
    id: "learning",
    number: "04",
    title: "Clinical pharmacy learning",
    description: "Build practical knowledge through drug-class reviews, dose calculations, prescription interpretation and case-based learning.",
    action: "Start learning",
    icon: "book",
    tag: "LEARNING & PRACTICE"
  }
];

function PharmacyIcon({ name, size = 24 }: { name: string; size?: number }) {
  const common = { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true as const };
  if (name === "capsule") return <svg {...common}><path d="m4.9 19.1-.1-.1a5.7 5.7 0 0 1 0-8l6.2-6.2a5.7 5.7 0 0 1 8.1 8.1l-6.2 6.2a5.7 5.7 0 0 1-8 0Z"/><path d="m8.3 8.3 7.4 7.4"/></svg>;
  if (name === "scan") return <svg {...common}><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><path d="M7 9h10M7 12h10M7 15h10"/></svg>;
  if (name === "interactions") return <svg {...common}><path d="M8 7h8M8 17h8"/><circle cx="6" cy="7" r="3"/><circle cx="18" cy="17" r="3"/><path d="m16 7 2-2 2 2M8 17l-2 2-2-2"/></svg>;
  if (name === "book") return <svg {...common}><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 0 4 22z"/><path d="M4 5.5v14A2.5 2.5 0 0 1 6.5 17H20M8 7h8M8 11h7"/></svg>;
  if (name === "shield") return <svg {...common}><path d="M12 3 20 6v5c0 5-3.4 8.5-8 10-4.6-1.5-8-5-8-10V6z"/><path d="m8.5 12 2.2 2.2 4.8-5"/></svg>;
  if (name === "arrow") return <svg {...common}><path d="M5 12h14M13 6l6 6-6 6"/></svg>;
  if (name === "back") return <svg {...common}><path d="M19 12H5M11 18l-6-6 6-6"/></svg>;
  if (name === "close") return <svg {...common}><path d="m6 6 12 12M18 6 6 18"/></svg>;
  if (name === "alert") return <svg {...common}><path d="M12 3 2.8 19h18.4z"/><path d="M12 9v4M12 16.5h.01"/></svg>;
  if (name === "search") return <svg {...common}><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.5 4.5"/></svg>;
  return <svg {...common}><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></svg>;
}

function ToolHeader({ title, description, onBack }: { title: string; description: string; onBack: () => void }) {
  return (
    <div className="cp-tool-header">
      <button type="button" className="cp-back-button" onClick={onBack}>
        <PharmacyIcon name="back" size={18}/> <span>Clinical Pharmacy</span>
      </button>
      <div className="cp-tool-heading">
        <span className="cp-eyebrow">CLINICAL PHARMACY TOOL</span>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
    </div>
  );
}

function ResultPanel({ title, result, loading, error }: { title: string; result: string; loading: boolean; error: string }) {
  if (loading) return <section className="cp-result-panel cp-result-loading" aria-live="polite"><span className="cp-spinner"/><div><strong>Preparing your clinical reference</strong><p>Reviewing the question and preparing a structured learning response…</p></div></section>;
  if (error) return <section className="cp-result-panel cp-result-error" role="alert"><strong>We could not complete this request</strong><p>{error}</p></section>;
  if (!result) return null;
  return <section className="cp-result-panel" aria-live="polite"><div className="cp-result-heading"><span className="cp-result-mark"><PharmacyIcon name="book" size={18}/></span><div><span className="cp-eyebrow">CLERKME CLINICAL REFERENCE</span><h3>{title}</h3></div></div><div className="cp-result-content">{result}</div><p className="cp-result-footnote">Educational reference generated with AI. Confirm every medicine, dose, duration and interaction against a current authoritative reference and local protocol before clinical use.</p></section>;
}

export default function ClinicalPharmacy({ isActive = true }: { isActive?: boolean }) {
  const [activeTool, setActiveTool] = useState<Tool>("home");
  const [referenceMode, setReferenceMode] = useState<ReferenceMode>("disease");
  const [referenceQuery, setReferenceQuery] = useState("");
  const [referencePopulation, setReferencePopulation] = useState("adult");
  const [referenceResult, setReferenceResult] = useState("");
  const [referenceLoading, setReferenceLoading] = useState(false);
  const [referenceError, setReferenceError] = useState("");
  const [interactionMedicines, setInteractionMedicines] = useState("");
  const [interactionContext, setInteractionContext] = useState("");
  const [interactionResult, setInteractionResult] = useState("");
  const [interactionLoading, setInteractionLoading] = useState(false);
  const [interactionError, setInteractionError] = useState("");
  const [learningTopic, setLearningTopic] = useState("");
  const [learningResult, setLearningResult] = useState("");
  const [learningLoading, setLearningLoading] = useState(false);
  const [learningError, setLearningError] = useState("");
  const [registrationNumber, setRegistrationNumber] = useState("");
  const [productName, setProductName] = useState("");
  const [masPin, setMasPin] = useState("");
  const [masProvider, setMasProvider] = useState("");
  const [scannedValue, setScannedValue] = useState("");
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerMessage, setScannerMessage] = useState("");
  const [copyNotice, setCopyNotice] = useState("");
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const scanActiveRef = useRef(false);

  const stopScanner = () => {
    scanActiveRef.current = false;
    if (scanTimerRef.current !== null) window.clearTimeout(scanTimerRef.current);
    scanTimerRef.current = null;
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setScannerOpen(false);
  };

  useEffect(() => {
    if (isActive) return;
    scanActiveRef.current = false;
    if (scanTimerRef.current !== null) window.clearTimeout(scanTimerRef.current);
    scanTimerRef.current = null;
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setScannerOpen(false);
  }, [isActive]);

  useEffect(() => () => {
    scanActiveRef.current = false;
    if (scanTimerRef.current !== null) window.clearTimeout(scanTimerRef.current);
    streamRef.current?.getTracks().forEach(track => track.stop());
  }, []);

  const startScanner = async () => {
    setScannerMessage("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setScannerMessage("Camera access is not available in this browser. Paste the QR/barcode contents or enter the NAFDAC registration number instead.");
      return;
    }
    const BarcodeDetector = (window as unknown as { BarcodeDetector?: BarcodeDetectorConstructorLike }).BarcodeDetector;
    if (!BarcodeDetector) {
      setScannerMessage("This browser does not support built-in QR/barcode scanning. Paste the QR/barcode contents or enter the NAFDAC registration number below.");
      return;
    }
    try {
      let detector: BarcodeDetectorLike;
      try {
        const preferredFormats = ["qr_code", "data_matrix", "ean_13", "ean_8", "code_128", "upc_a", "upc_e"];
        const detectorWithFormats = BarcodeDetector as BarcodeDetectorConstructorLike & { getSupportedFormats?: () => Promise<string[]> };
        const supported = await detectorWithFormats.getSupportedFormats?.();
        const formats = supported?.length ? preferredFormats.filter(format => supported.includes(format)) : preferredFormats;
        detector = new BarcodeDetector({ formats: formats.length ? formats : ["qr_code"] });
      } catch {
        detector = new BarcodeDetector({ formats: ["qr_code"] });
      }
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      streamRef.current = stream;
      setScannerOpen(true);
      await new Promise<void>(resolve => window.setTimeout(resolve, 80));
      const video = videoRef.current;
      if (!video) throw new Error("The camera preview could not be started.");
      video.srcObject = stream;
      await video.play();
      scanActiveRef.current = true;
      const scan = async () => {
        if (!scanActiveRef.current || !videoRef.current) return;
        try {
          const values = await detector.detect(videoRef.current);
          const value = values.find(item => typeof item.rawValue === "string" && item.rawValue.trim())?.rawValue?.trim();
          if (value) {
            setScannedValue(value);
            setCopyNotice("Code scanned. Review its contents and compare the product details before continuing.");
            stopScanner();
            return;
          }
        } catch {
          // Keep the camera available; a transient frame can fail to decode.
        }
        if (scanActiveRef.current) scanTimerRef.current = window.setTimeout(scan, 450);
      };
      scanTimerRef.current = window.setTimeout(scan, 450);
    } catch (error) {
      stopScanner();
      setScannerMessage(error instanceof Error ? error.message : "Camera access was blocked. Check your browser permission and try again.");
    }
  };

  const askClinicalAssistant = async (message: string) => {
    const response = await fetch("/api/learning/assistant", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({
        message,
        history: [],
        sourceName: "ClerkMe Clinical Pharmacy"
      })
    });
    const data = await response.json().catch(() => ({})) as { answer?: string; error?: string };
    if (!response.ok || typeof data.answer !== "string" || !data.answer.trim()) {
      throw new Error(data.error || "ClerkMe could not generate this clinical reference. Please try again.");
    }
    return data.answer.trim();
  };

  const submitReference = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const term = referenceQuery.trim();
    if (term.length < 2 || referenceLoading) return;
    setReferenceLoading(true);
    setReferenceError("");
    setReferenceResult("");
    const population = referencePopulation === "adult" ? "adult educational reference" : referencePopulation === "paediatric" ? "paediatric educational reference" : referencePopulation === "pregnancy" ? "pregnancy and lactation-focused educational reference" : "older adult educational reference";
    const prompt = referenceMode === "disease"
      ? [
          "CLINICAL PHARMACY EDUCATIONAL DISEASE-TO-TREATMENT REFERENCE",
          "The student is asking for an undergraduate medical/pharmacy learning reference, not advice for a real patient. Do not diagnose or prescribe for an individual.",
          "Condition: " + term,
          "Population focus: " + population,
          "Structure the answer under: (1) brief condition overview and treatment goals; (2) usual first-line treatment options and why; (3) alternatives for relevant contraindications, allergy or treatment failure; (4) drug class and generic medicine names; (5) reference doses, route, frequency and typical duration only where the dose is well-established and you are confident; state the population and formulation to which each dose applies; (6) important adverse effects; (7) contraindications and key precautions; (8) clinically important interactions; (9) monitoring, counselling and antimicrobial stewardship where relevant; (10) major guideline or reference limitations.",
          "Distinguish uncomplicated from severe disease and identify when urgent hospital or specialist care is required. Do not assume a pathogen, severity, pregnancy status, renal function or patient weight that was not supplied. Never invent guideline recommendations, dose ranges, durations, brand names, registration status or citations. If a dose varies by guideline, region, formulation, age, weight or renal function, say so and explain what must be checked. Prefer generic names and established guidance relevant to Nigeria where reliably known; clearly state when a current Nigerian protocol is not verified.",
          "Make the response readable, use a concise comparison table where useful, and clearly label all doses as reference information requiring verification."
        ].join("\n\n")
      : [
          "CLINICAL PHARMACY EDUCATIONAL DRUG MONOGRAPH",
          "The student is asking for an undergraduate medical/pharmacy learning reference, not advice for a real patient. Do not prescribe for an individual.",
          "Medicine: " + term,
          "Population focus: " + population,
          "Cover generic name, drug class, mechanism, indications, reference doses by indication and population only when well-established, route, frequency, typical duration where applicable, important adverse effects, contraindications, precautions, renal/hepatic considerations, pregnancy/lactation cautions, major interactions, monitoring, counselling and important toxicity/overdose considerations.",
          "Do not invent doses, indications, contraindications, monitoring parameters, guideline recommendations or citations. If dose depends on a clinical factor or formulation, identify the dependency instead of guessing. Prefer generic terminology and explain where a current local protocol must be checked.",
          "Use clear headings and a compact table where useful. Label doses as educational reference information, not patient-specific prescribing."
        ].join("\n\n");
    try {
      const answer = await askClinicalAssistant(prompt);
      setReferenceResult(answer);
    } catch (error) {
      setReferenceError(error instanceof Error ? error.message : "The medicine reference could not be prepared.");
    } finally {
      setReferenceLoading(false);
    }
  };

  const submitInteractions = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const medicines = interactionMedicines.split(/[\n,;]+/).map(item => item.trim()).filter(Boolean);
    if (medicines.length < 2 || interactionLoading) return;
    setInteractionLoading(true);
    setInteractionError("");
    setInteractionResult("");
    const prompt = [
      "CLINICAL PHARMACY DRUG-DRUG INTERACTION REVIEW FOR UNDERGRADUATE LEARNING",
      "Medicines supplied: " + medicines.join("; "),
      interactionContext.trim() ? "Additional context supplied for interpretation (not a complete prescription): " + interactionContext.trim().slice(0, 700) : "",
      "Check each pair and the overall combination for clinically meaningful interactions. Report only interactions you can substantiate. For each, state the interacting medicines, severity (contraindicated/major/moderate/minor or state that a validated severity classification is unavailable), mechanism, likely clinical consequence, evidence/strength when known, and practical management or monitoring. Include additive pharmacodynamic effects, QT prolongation, bleeding, serotonergic toxicity, CNS/respiratory depression, renal/electrolyte effects and enzyme/transporter issues only when relevant to these medicines.",
      "Flag duplicate therapy and therapeutic duplication where evident. Distinguish established interactions from theoretical or low-quality evidence. Do not infer doses, patient conditions or laboratory results. Clearly state missing factors that materially change risk (dose, route, age, pregnancy, renal/hepatic function, ECG, electrolytes, duration). Do not state that a combination is safe merely because no interaction is found in your knowledge. Recommend confirmation with an up-to-date interaction database or pharmacist before use.",
      "Finish with a compact summary table and a short list of what to monitor. This is an educational screen, not a patient-specific medication clearance."
    ].filter(Boolean).join("\n\n");
    try {
      const answer = await askClinicalAssistant(prompt);
      setInteractionResult(answer);
    } catch (error) {
      setInteractionError(error instanceof Error ? error.message : "The interaction review could not be completed.");
    } finally {
      setInteractionLoading(false);
    }
  };

  const submitLearning = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const topic = learningTopic.trim();
    if (topic.length < 2 || learningLoading) return;
    setLearningLoading(true);
    setLearningError("");
    setLearningResult("");
    const prompt = [
      "CLINICAL PHARMACY UNDERGRADUATE LEARNING SESSION",
      "Topic: " + topic,
      "Teach at an MBBS/pharmacy undergraduate level. Explain the pharmacological principles and link them to safe clinical practice. Include learning objectives, key concepts, relevant drug classes, practical prescription considerations, common pitfalls, a worked example or short case if useful, and five short self-test questions with answers at the end.",
      "Do not invent clinical doses, references or guidelines. If calculations require patient-specific inputs, state the formula and show a clearly labelled hypothetical worked example rather than assuming real patient details. Use British English."
    ].join("\n\n");
    try {
      const answer = await askClinicalAssistant(prompt);
      setLearningResult(answer);
    } catch (error) {
      setLearningError(error instanceof Error ? error.message : "The learning session could not be prepared.");
    } finally {
      setLearningLoading(false);
    }
  };

  const openTool = (tool: Tool) => {
    setActiveTool(tool);
    setCopyNotice("");
    if (tool === "authenticity") setScannerMessage("");
  };

  const parsedMedicineCode = parseMedicineCode(scannedValue);
  const extractedRegistration = parsedMedicineCode.registrationNumber || "";

  const copyScannedValue = async () => {
    try {
      await navigator.clipboard.writeText(scannedValue);
      setCopyNotice("QR/barcode contents copied.");
    } catch {
      setCopyNotice("Select and copy the scanned contents manually.");
    }
  };

  const copyPackCode12 = async () => {
    if (!parsedMedicineCode.packCode12) return;
    try {
      await navigator.clipboard.writeText(parsedMedicineCode.packCode12);
      setCopyNotice("12-digit code copied. Paste it into VerifyNG.");
    } catch {
      setCopyNotice("Select the 12-digit code in the scanned data and copy it manually.");
    }
  };

  return (
    <section className="clinical-pharmacy-workspace" aria-label="Clinical Pharmacy">
      {activeTool === "home" ? (
        <>
          <div className="cp-hero">
            <div className="cp-hero-copy">
              <span className="cp-eyebrow"><span className="cp-live-dot"/> CLINICAL PHARMACY · MEDICINE KNOWLEDGE & SAFETY</span>
              <h1>Clinical Pharmacy</h1>
              <p>A connected medicine-reference workspace for understanding treatment, checking interactions and making safer medicine choices through evidence-informed learning.</p>
              <div className="cp-hero-note"><PharmacyIcon name="shield" size={18}/><span>Built around medicine safety, clear explanations and responsible clinical learning.</span></div>
            </div>
            <div className="cp-hero-art" aria-hidden="true">
              <span className="cp-art-orbit cp-art-orbit-one"/><span className="cp-art-orbit cp-art-orbit-two"/>
              <div className="cp-art-cross">✚</div>
              <div className="cp-art-pill"><span/><i/></div>
              <div className="cp-art-small-pill"/>
              <div className="cp-art-label">Rx <b>+</b></div>
            </div>
          </div>

          <div className="cp-section-heading">
            <div><span className="cp-eyebrow">YOUR PHARMACY WORKSPACE</span><h2>What would you like to do?</h2><p>Choose a tool to open its dedicated workspace.</p></div>
            <span className="cp-tool-count">04 TOOLS</span>
          </div>

          <div className="cp-tools-grid">
            {tools.map((tool, index) => (
              <button type="button" className={"cp-tool-card" + (index === 0 ? " cp-tool-card-featured" : "")} key={tool.id} onClick={() => openTool(tool.id)}>
                <span className="cp-tool-card-top"><span className="cp-tool-icon"><PharmacyIcon name={tool.icon} size={25}/></span><span className="cp-tool-number">{tool.number}</span></span>
                <span className="cp-tool-tag">{tool.tag}</span>
                <strong>{tool.title}</strong>
                <span className="cp-tool-description">{tool.description}</span>
                <span className="cp-tool-action">{tool.action}<PharmacyIcon name="arrow" size={17}/></span>
              </button>
            ))}
          </div>

          <section className="cp-safety-strip">
            <span className="cp-safety-icon"><PharmacyIcon name="shield" size={22}/></span>
            <div><strong>Clinical safety comes first</strong><p>ClerkMe is an educational aid. AI-generated medicine information must be checked against current formularies, official guidelines and a qualified pharmacist or prescriber before use with a patient.</p></div>
          </section>
        </>
      ) : null}

      {activeTool === "reference" && (
        <>
          <ToolHeader title="Drug & disease reference" description="Search by condition to explore treatment options, or search by medicine to open a structured drug monograph." onBack={() => setActiveTool("home")}/>
          <div className="cp-work-card">
            <div className="cp-segmented-control" role="tablist" aria-label="Reference search type">
              <button type="button" role="tab" aria-selected={referenceMode === "disease"} className={referenceMode === "disease" ? "active" : ""} onClick={() => {setReferenceMode("disease");setReferenceResult("");setReferenceError("");}}> <PharmacyIcon name="search" size={16}/> Search a disease</button>
              <button type="button" role="tab" aria-selected={referenceMode === "medicine"} className={referenceMode === "medicine" ? "active" : ""} onClick={() => {setReferenceMode("medicine");setReferenceResult("");setReferenceError("");}}> <PharmacyIcon name="capsule" size={16}/> Search a medicine</button>
            </div>
            <form className="cp-form" onSubmit={submitReference}>
              <label htmlFor="cp-reference-query">{referenceMode === "disease" ? "What condition are you studying?" : "Which medicine do you want to review?"}</label>
              <div className="cp-search-field"><PharmacyIcon name="search" size={19}/><input id="cp-reference-query" value={referenceQuery} onChange={event => setReferenceQuery(event.target.value)} placeholder={referenceMode === "disease" ? "e.g. community-acquired pneumonia" : "e.g. amoxicillin"} minLength={2} required/><button type="submit" disabled={referenceLoading || referenceQuery.trim().length < 2}>{referenceLoading ? "Preparing…" : "Search reference"}</button></div>
              <label htmlFor="cp-reference-population">Population focus</label>
              <select id="cp-reference-population" className="cp-select" value={referencePopulation} onChange={event => setReferencePopulation(event.target.value)}>
                <option value="adult">Adult reference</option><option value="paediatric">Paediatric reference</option><option value="pregnancy">Pregnancy & lactation</option><option value="older">Older adult reference</option>
              </select>
              <p className="cp-form-hint">The selected population guides the educational discussion. It does not replace patient-specific assessment of weight, renal function, pregnancy, allergies or other relevant factors.</p>
            </form>
          </div>
          <ResultPanel title={referenceMode === "disease" ? referenceQuery : referenceQuery + " · Drug monograph"} result={referenceResult} loading={referenceLoading} error={referenceError}/>
          {!referenceResult && !referenceLoading && <div className="cp-reference-guide"><strong>What the reference is designed to cover</strong><div><span>01 · Treatment options</span><span>02 · Reference dosage</span><span>03 · Adverse effects</span><span>04 · Contraindications</span><span>05 · Monitoring & counselling</span></div></div>}
        </>
      )}

      {activeTool === "authenticity" && (
        <>
          <ToolHeader title="Medicine authenticity checker" description="Scan a medicine QR code, GS1 DataMatrix or barcode. ClerkMe reads the encoded information and opens a manufacturer verification link when one is present, while checking registration through NAFDAC." onBack={() => {stopScanner();setActiveTool("home");}}/>
          <div className="cp-auth-grid">
            <section className="cp-work-card cp-scan-card">
              <div className="cp-card-title"><span className="cp-mini-icon"><PharmacyIcon name="scan" size={20}/></span><div><h3>Scan a medicine pack</h3><p>Scan QR codes, supported GS1 DataMatrix codes or standard product barcodes. ClerkMe will interpret the data and show any verification link found.</p></div></div>
              {!scannerOpen ? <button type="button" className="cp-camera-button" onClick={() => void startScanner()}><PharmacyIcon name="scan" size={20}/> Open camera scanner</button> : <div className="cp-scanner-frame"><video ref={videoRef} playsInline muted aria-label="Live medicine barcode scanner"/><div className="cp-scanner-overlay"><span/><i/></div><button type="button" onClick={stopScanner}><PharmacyIcon name="close" size={16}/> Stop scanning</button></div>}
              {scannerMessage && <p className="cp-inline-message" role="status">{scannerMessage}</p>}
              <label className="cp-field-label" htmlFor="cp-qr-contents">Or paste the QR/barcode contents</label>
              <textarea id="cp-qr-contents" value={scannedValue} onChange={event => setScannedValue(event.target.value)} placeholder="Scanned text, product URL or code…" rows={3}/>
              {scannedValue && <div className="cp-scanned-actions"><span>Code captured — review before using it</span><button type="button" onClick={() => {setScannedValue("");setCopyNotice("");}}>Clear</button><button type="button" onClick={() => void copyScannedValue()}>Copy contents</button></div>}
              {scannedValue && <div className="cp-qr-result">
                <div className="cp-auth-status cp-auth-status-pending"><span>AUTHENTICITY NOT YET CONFIRMED</span><small>ClerkMe has read the code. A pack-level verdict must come from the code issuer or manufacturer's verification service.</small></div>
                <strong>{parsedMedicineCode.isVerifyNg ? "VerifyNG pack-check route detected" : parsedMedicineCode.isGs1DigitalLink ? "GS1 medicine product link detected" : parsedMedicineCode.url ? "QR destination detected" : parsedMedicineCode.gtin ? "Medicine identifier detected" : "Scanned code"}</strong>
                <p>{scannedValue}</p>
                {parsedMedicineCode.url && <div className="cp-qr-link-review">
                  <span>Destination domain</span><b>{parsedMedicineCode.domain}</b>
                  <a className="cp-qr-open-link" href={parsedMedicineCode.url} target="_blank" rel="noopener noreferrer nofollow">{parsedMedicineCode.isVerifyNg ? "Open VerifyNG pack result" : "Open QR destination"} <PharmacyIcon name="arrow" size={15}/></a>
                  <small>{parsedMedicineCode.isVerifyNg ? "VerifyNG is a third-party pack-code service. Use the result shown on its site and match the product, batch and expiry against the physical pack. VerifyNG is not a NAFDAC endorsement and does not replace NAFDAC MAS." : parsedMedicineCode.isGs1Resolver ? "A GS1 Digital Link can identify a product and route to a brand-owner service. This link alone is not an authenticity response; ClerkMe has not received a verification result from the brand owner." : "Check that this domain belongs to the medicine manufacturer or its named verification provider before relying on the result. A familiar-looking web address is not proof that a pack is genuine."}</small>
                </div>}
                {(parsedMedicineCode.gtin || parsedMedicineCode.lot || parsedMedicineCode.expiry || parsedMedicineCode.serial) && <div className="cp-qr-identifiers">
                  <span>Pack data recognised</span>
                  {parsedMedicineCode.gtin && <div><b>GTIN</b><span>{parsedMedicineCode.gtin}</span></div>}
                  {parsedMedicineCode.lot && <div><b>Batch / lot</b><span>{parsedMedicineCode.lot}</span></div>}
                  {parsedMedicineCode.expiry && <div><b>Expiry (encoded)</b><span>{parsedMedicineCode.expiry}</span></div>}
                  {parsedMedicineCode.serial && <div><b>Serial</b><span>{parsedMedicineCode.serial}</span></div>}
                  <small>{parsedMedicineCode.serial && parsedMedicineCode.lot ? "A serialised code can identify an individual pack, but it still needs a brand-owner verification lookup. A copied serial can appear on a falsified pack." : "This identifies product data but not necessarily an individual pack. A product barcode or GTIN alone cannot authenticate the pack."}</small>
                </div>}
                {parsedMedicineCode.packCode12 && <div className="cp-qr-provider-action">
                  <strong>12-digit code candidate detected</strong>
                  <p>VerifyNG accepts a 12-digit pack code for products enrolled by their manufacturer. Confirm that the pack labels this as an authentication code; a 12-digit UPC-A barcode is only a product identifier.</p>
                  <button type="button" onClick={() => void copyPackCode12()}>Copy 12-digit code</button>
                  <a href="https://verifyng.org/" target="_blank" rel="noopener noreferrer">Open VerifyNG and enter this code <PharmacyIcon name="arrow" size={15}/></a>
                </div>}
                {extractedRegistration && <button type="button" onClick={() => setRegistrationNumber(extractedRegistration)}>Use detected NAFDAC number: {extractedRegistration}</button>}
                {!parsedMedicineCode.url && !parsedMedicineCode.gtin && !parsedMedicineCode.registrationNumber && !parsedMedicineCode.packCode12 && <small>ClerkMe read the code but could not identify a standard verification link or medicine identifier. Use the verification instructions printed on the pack, or check its NAFDAC registration details.</small>}
              </div>}
              {copyNotice && <p className="cp-inline-message" role="status">{copyNotice}</p>}
            </section>
            <section className="cp-work-card cp-registration-card">
              <div className="cp-card-title"><span className="cp-mini-icon"><PharmacyIcon name="shield" size={20}/></span><div><h3>Check NAFDAC registration</h3><p>Compare the official product record with the pack.</p></div></div>
              <form className="cp-form" onSubmit={event => {event.preventDefault();window.open("https://services.nafdac.gov.ng/","_blank","noopener,noreferrer");setCopyNotice("NAFDAC's official product-verification portal opened. Enter the registration number there and compare the product details carefully.");}}>
                <label htmlFor="cp-product-name">Product name (as printed)</label><input id="cp-product-name" value={productName} onChange={event => setProductName(event.target.value)} placeholder="e.g. brand or generic name"/>
                <label htmlFor="cp-reg-no">NAFDAC registration number</label><input id="cp-reg-no" value={registrationNumber} onChange={event => setRegistrationNumber(event.target.value)} placeholder="Enter the number on the pack or certificate" required/>
                <button className="cp-primary-button" type="submit" disabled={!registrationNumber.trim()}>Open official NAFDAC verification <PharmacyIcon name="arrow" size={17}/></button>
              </form>
              <p className="cp-form-hint">ClerkMe does not claim to verify the registration itself. The official NAFDAC portal is the source of record; compare the returned product name, ingredients, strength, dosage form, manufacturer/applicant and registration status.</p>
            </section>
          </div>
          <section className="cp-auth-warning"><span className="cp-safety-icon"><PharmacyIcon name="alert" size={21}/></span><div><strong>Registration is not the same as pack authentication</strong><p>A copied NAFDAC number or QR code can appear on a falsified pack. Registration lookup confirms a product record, not that the individual pack is genuine. Where the pack carries a NAFDAC-approved Mobile Authentication Service (MAS) scratch code, follow the provider and instructions printed on that pack and check the one-time response.</p></div></section>
          <section className="cp-mas-panel"><div><span className="cp-eyebrow">NAFDAC MOBILE AUTHENTICATION SERVICE</span><h3>Check the individual pack</h3><p>Use the scratch-off PIN and the service provider/short code printed on the medicine pack. Do not guess the provider or reuse a one-time code.</p><div className="cp-mas-providers"><span>PharmaSecure <b>38351</b></span><span>Sproxil <b>38353</b></span><span>Savanté <b>38120</b></span><span>UBQ-t / Kezzler <b>20966</b></span><span>M-Pedigree <b>1393</b></span></div>
              <div className="cp-mas-entry">
                <label htmlFor="cp-mas-provider">Provider printed on your medicine pack</label>
                <select id="cp-mas-provider" value={masProvider} onChange={event => setMasProvider(event.target.value)}>
                  <option value="">Select the provider printed on the pack</option>
                  <option value="38351">PharmaSecure · 38351</option><option value="38353">Sproxil · 38353</option><option value="38120">Savanté · 38120</option><option value="20966">UBQ-t / Kezzler · 20966</option><option value="1393">M-Pedigree · 1393</option>
                </select>
                <label htmlFor="cp-mas-pin">One-time scratch-off PIN</label>
                <input id="cp-mas-pin" value={masPin} onChange={event => setMasPin(event.target.value.replace(/[^a-zA-Z0-9]/g, "").slice(0, 24))} placeholder="Enter the PIN revealed on the pack" autoComplete="off"/>
                {masPin.trim() && masProvider && <a href={`sms:${masProvider}?body=${encodeURIComponent(masPin.trim())}`} className="cp-mas-sms-link">Open SMS app to send the PIN to {masProvider} <PharmacyIcon name="arrow" size={15}/></a>}
                <small>ClerkMe will not send the SMS. Check that the selected provider and short code exactly match the pack. Send a one-time PIN only once and wait for the provider's reply.</small>
              </div>
            </div><a href="https://nafdac.gov.ng/our-services/pharmacovigilance-post-market-surveillance/mobile-authentication-service-mas/" target="_blank" rel="noreferrer">Read NAFDAC MAS guidance <PharmacyIcon name="arrow" size={16}/></a></section>
          <section className="cp-verifyng-panel">
            <div><span className="cp-eyebrow">THIRD-PARTY PACK-CODE CHECK</span><h3>VerifyNG</h3>
              <p>VerifyNG supports unique 12-digit codes and QR codes for products enrolled by their manufacturers. For an enrolled medicine pack, its own code can return a GENUINE, WARNING or DO NOT USE result. Scan the pack's QR link or copy its 12-digit code above and enter it on the service.</p>
              <a href="https://verifyng.org/" target="_blank" rel="noopener noreferrer">Open VerifyNG <PharmacyIcon name="arrow" size={16}/></a>
              <small>VerifyNG is an independent commercial verification service, not a NAFDAC website or endorsement. It checks an issued code; a copied code, refilled pack or poor storage can still mislead. Follow NAFDAC MAS where required and compare the displayed product, batch and expiry with the pack.</small>
            </div>
          </section>
          <div className="cp-official-links"><a href="https://greenbook.nafdac.gov.ng/" target="_blank" rel="noreferrer">NAFDAC Greenbook <span>Registered product database ↗</span></a><a href="https://services.nafdac.gov.ng/" target="_blank" rel="noreferrer">NAFDAC product verification <span>Verify a product or certificate number ↗</span></a></div>
        </>
      )}

      {activeTool === "interactions" && (
        <>
          <ToolHeader title="Drug interaction checker" description="Enter two or more medicines to review potential interactions and the safety factors that may change their significance." onBack={() => setActiveTool("home")}/>
          <div className="cp-work-card">
            <form className="cp-form" onSubmit={submitInteractions}>
              <label htmlFor="cp-interaction-medicines">Medicines to check</label>
              <textarea id="cp-interaction-medicines" value={interactionMedicines} onChange={event => setInteractionMedicines(event.target.value)} placeholder={"Enter generic or brand names, separated by commas or on separate lines\ne.g. warfarin, metronidazole, fluconazole"} rows={4} required/>
              <span className="cp-form-hint">Include prescription medicines, over-the-counter products and relevant supplements. Use generic names where possible.</span>
              <label htmlFor="cp-interaction-context">Optional context (do not include patient identifiers)</label>
              <input id="cp-interaction-context" value={interactionContext} onChange={event => setInteractionContext(event.target.value)} placeholder="e.g. renal impairment, pregnancy, prolonged QT…"/>
              <button className="cp-primary-button" type="submit" disabled={interactionLoading || interactionMedicines.split(/[\n,;]+/).filter(item => item.trim()).length < 2}>{interactionLoading ? "Checking combination…" : "Review drug interactions"}<PharmacyIcon name="arrow" size={17}/></button>
            </form>
          </div>
          <ResultPanel title="Interaction review" result={interactionResult} loading={interactionLoading} error={interactionError}/>
          <div className="cp-interaction-caveat"><PharmacyIcon name="alert" size={19}/><p>This AI-assisted screen is not a validated interaction database and cannot rule out an interaction. Confirm important combinations with an up-to-date drug-interaction reference and a pharmacist.</p></div>
        </>
      )}

      {activeTool === "learning" && (
        <>
          <ToolHeader title="Clinical pharmacy learning" description="Use a focused learning session to strengthen pharmacology, therapeutics, prescription review and medicine-safety skills." onBack={() => setActiveTool("home")}/>
          <div className="cp-learning-topics">
            {["Antibiotic stewardship","Antihypertensive drug classes","Diabetes medicines","Analgesics and safe prescribing","Adverse drug reaction reporting","Dose calculations and units"].map((topic, index) => <button type="button" key={topic} onClick={() => setLearningTopic(topic)}><span>{String(index + 1).padStart(2,"0")}</span><strong>{topic}</strong><PharmacyIcon name="arrow" size={16}/></button>)}
          </div>
          <div className="cp-work-card">
            <form className="cp-form" onSubmit={submitLearning}>
              <label htmlFor="cp-learning-topic">What would you like to learn?</label>
              <input id="cp-learning-topic" value={learningTopic} onChange={event => setLearningTopic(event.target.value)} placeholder="e.g. aminoglycosides: mechanism, uses and monitoring" required/>
              <button className="cp-primary-button" type="submit" disabled={learningLoading || learningTopic.trim().length < 2}>{learningLoading ? "Building learning session…" : "Start learning session"}<PharmacyIcon name="arrow" size={17}/></button>
            </form>
          </div>
          <ResultPanel title={learningTopic || "Learning session"} result={learningResult} loading={learningLoading} error={learningError}/>
        </>
      )}
    </section>
  );
}
