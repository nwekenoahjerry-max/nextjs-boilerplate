import { json, requireUser, isResponse, validSameOrigin, type AppContext } from "../../_lib/auth";
import { writeLiveDiagnostic } from "../../_lib/live-diagnostics";

const MODEL = "@cf/openai/whisper-large-v3-turbo";
const MAX_AUDIO_BYTES = 8 * 1024 * 1024;
const AUDIO_TYPES = new Set(["audio/webm", "audio/mp4", "audio/ogg", "audio/wav", "audio/mpeg", "audio/mp3"]);

function clean(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function toBase64(bytes: Uint8Array) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(bytes.length, offset + 0x8000)));
  }
  return btoa(binary);
}

function pcm16WavRms(bytes: Uint8Array): number | null {
  if (bytes.byteLength < 46) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const readTag = (offset: number, expected: string) =>
    Array.from(bytes.subarray(offset, offset + expected.length))
      .map(value => String.fromCharCode(value)).join("") === expected;
  if (!readTag(0, "RIFF") || !readTag(8, "WAVE") ||
      view.getUint16(20, true) !== 1 || view.getUint16(34, true) !== 16) return null;
  const sampleBytes = Math.min(view.getUint32(40, true), bytes.byteLength - 44);
  const sampleCount = Math.floor(sampleBytes / 2);
  if (sampleCount < 1) return null;
  let energy = 0;
  for (let index = 0; index < sampleCount; index++) {
    const sample = view.getInt16(44 + index * 2, true) / 32768;
    energy += sample * sample;
  }
  return Math.sqrt(energy / sampleCount);
}

export const onRequestPost = async (context: AppContext) => {
  if (!validSameOrigin(context.request)) return json({ error: "Invalid request origin." }, 403);
  const user = await requireUser(context);
  if (isResponse(user)) return user;

  let form: FormData;
  try {
    form = await context.request.formData();
  } catch {
    return json({ error: "The audio upload could not be read. Please record again." }, 400);
  }

  const audioFile = form.get("audio");
  if (!(audioFile instanceof File)) return json({ error: "Record a voice question before requesting transcription." }, 400);
  if (!audioFile.size) return json({ error: "The recording was empty. Check your microphone and try again." }, 400);
  if (audioFile.size > MAX_AUDIO_BYTES) return json({ error: "The recording is too large. Record a shorter question and try again." }, 413);

  const mimeType = (audioFile.type || "").split(";")[0].trim().toLowerCase();
  if (!AUDIO_TYPES.has(mimeType)) {
    return json({ error: "This browser returned an audio format ClerkMe cannot transcribe. Try another microphone or browser." }, 415);
  }

  const submittedRequestId = clean(form.get("liveRequestId"), 32);
  const requestId = /^[a-f0-9-]{8,32}$/i.test(submittedRequestId)
    ? submittedRequestId
    : crypto.randomUUID().slice(0, 12);
  const sourceValue = clean(form.get("source"), 24);
  const source = ["voice-note", "live-auto", "live-manual"].includes(sourceValue) ? sourceValue : "voice-note";
  const durationValue = Number(form.get("durationSeconds"));
  const durationSeconds = Number.isFinite(durationValue) && durationValue >= 0 ? Math.min(60, durationValue) : null;
  const levelValue = Number(form.get("inputLevel"));
  const inputLevel = Number.isFinite(levelValue) && levelValue >= 0 ? Math.min(1, levelValue) : null;

  if (!context.env.AI) {
    await writeLiveDiagnostic(context, {
      requestId, route: "ask-clerkme", stage: "transcription_unavailable",
      statusCode: 503, model: MODEL,
      detail: `source=${source}; bytes=${audioFile.size}; mime=${mimeType}; AI binding unavailable`
    });
    return json({ error: "Voice transcription is temporarily unavailable. You can type your question instead." }, 503);
  }

  const startedAt = Date.now();
  const audioBytes = new Uint8Array(await audioFile.arrayBuffer());
  const wavRms = mimeType === "audio/wav" ? pcm16WavRms(audioBytes) : null;
  // Never ask Whisper to interpret an effectively silent recording: it can
  // hallucinate short phrases from silence or low-level background noise.
  // For ClerkME's PCM WAV turns, measure the samples on the server. For
  // browser MediaRecorder voice notes, use the independently measured client
  // microphone level because the file is compressed (WebM/MP4).
  const lowSignal = wavRms !== null
    ? wavRms < 0.00033
    : inputLevel !== null && inputLevel < 0.015;
  if (lowSignal) {
    await writeLiveDiagnostic(context, {
      requestId, route: "ask-clerkme", stage: "transcription_rejected_low_signal",
      statusCode: 422, model: MODEL,
      detail: `source=${source}; bytes=${audioBytes.byteLength}; mime=${mimeType}; inputLevel=${inputLevel === null ? "unknown" : inputLevel.toFixed(3)}; wavRms=${wavRms === null ? "not-applicable" : wavRms.toFixed(6)}`
    });
    return json({
      error: "ClerkME received almost no microphone audio. Select the microphone you are speaking into, make sure it is unmuted, and record again."
    }, 422);
  }
  await writeLiveDiagnostic(context, {
    requestId, route: "ask-clerkme", stage: "transcription_received",
    model: MODEL,
    detail: [
      "source=" + source,
      "bytes=" + audioBytes.byteLength,
      "mime=" + mimeType,
      durationSeconds === null ? "" : "duration=" + durationSeconds.toFixed(2) + "s",
      inputLevel === null ? "" : "inputLevel=" + inputLevel.toFixed(3)
    ].filter(Boolean).join("; ")
  });

  try {
    const result = await context.env.AI.run(MODEL, {
      audio: toBase64(audioBytes),
      task: "transcribe",
      language: "en",
      // Audio is already captured as a bounded utterance by the browser.
      // Do not run a second VAD pass that could remove quiet first/last words.
      vad_filter: false,
      beam_size: 5,
      condition_on_previous_text: false,
      // Avoid a domain vocabulary prompt: it can bias recognition toward
      // medical words that were not actually spoken.
    }) as Record<string, unknown>;

    if (result.error) {
      const error = result.error as Record<string, unknown>;
      const detail = clean(error.message || error.code, 180) || "Workers AI returned a transcription error.";
      await writeLiveDiagnostic(context, {
        requestId, route: "ask-clerkme", stage: "transcription_failed",
        statusCode: 502, model: MODEL,
        detail: `source=${source}; bytes=${audioBytes.byteLength}; mime=${mimeType}; latencyMs=${Date.now() - startedAt}; ${detail}`
      });
      console.error("[ClerkME] Whisper transcription returned an error.", { requestId, source, mimeType, bytes: audioBytes.byteLength, latencyMs: Date.now() - startedAt, detail });
      return json({ error: "The speech-recognition service could not process that recording. Please try again." }, 502);
    }

    const nested = result.result && typeof result.result === "object"
      ? result.result as Record<string, unknown>
      : {};
    const transcript = typeof result.text === "string" ? result.text.trim()
      : typeof nested.text === "string" ? nested.text.trim()
      : typeof result.response === "string" ? result.response.trim()
      : "";

    if (!transcript) {
      await writeLiveDiagnostic(context, {
        requestId, route: "ask-clerkme", stage: "transcription_empty",
        statusCode: 422, model: MODEL,
        detail: `source=${source}; bytes=${audioBytes.byteLength}; mime=${mimeType}; latencyMs=${Date.now() - startedAt}; no text returned`
      });
      return json({ error: "No clear speech was recognised. Speak a little closer to the microphone and try again." }, 422);
    }

    const latencyMs = Date.now() - startedAt;
    await writeLiveDiagnostic(context, {
      requestId, route: "ask-clerkme", stage: "transcription_succeeded",
      statusCode: 200, model: MODEL,
      detail: [
        "source=" + source,
        "bytes=" + audioBytes.byteLength,
        "mime=" + mimeType,
        durationSeconds === null ? "" : "duration=" + durationSeconds.toFixed(2) + "s",
        inputLevel === null ? "" : "inputLevel=" + inputLevel.toFixed(3),
        "latencyMs=" + latencyMs,
        "transcriptChars=" + transcript.length
      ].filter(Boolean).join("; ")
    });
    console.info("[ClerkME] Whisper transcription succeeded.", {
      requestId, source, mimeType, bytes: audioBytes.byteLength,
      durationSeconds, inputLevel, latencyMs, transcriptChars: transcript.length
    });
    return json({ transcript, transcriptionModel: "whisper-large-v3-turbo", latencyMs });
  } catch (error) {
    const detail = error instanceof Error ? clean(error.message, 180) : "Workers AI request failed.";
    const latencyMs = Date.now() - startedAt;
    await writeLiveDiagnostic(context, {
      requestId, route: "ask-clerkme", stage: "transcription_failed",
      statusCode: 502, model: MODEL,
      detail: `source=${source}; bytes=${audioBytes.byteLength}; mime=${mimeType}; latencyMs=${latencyMs}; ${detail}`
    });
    console.error("[ClerkME] Whisper transcription failed.", {
      requestId, source, mimeType, bytes: audioBytes.byteLength, latencyMs, detail
    });
    return json({ error: "Voice transcription failed. Please try again or type your question." }, 502);
  }
};
