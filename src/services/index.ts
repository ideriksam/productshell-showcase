/**
 * Service boundary. UI code imports services from here only, so each adapter can be replaced by a
 * real one (FastAPI + PostgreSQL catalog, AI assistant, auth, payments) without touching components.
 *
 * - catalog, assistant, checkout: SIMULATED, deterministic, in-memory, no network requests.
 * - intelligence: optional LLM understanding via the server route POST /api/intent (Groq, key on
 *   the server only), feeding the deterministic assistant; off unless LLM_INTENT_ENABLED=true.
 * - transcription: MediaRecorder → POST /api/transcribe → Groq Whisper (whisper-large-v3-turbo),
 *   key on the server only. Used when the server has GROQ_API_KEY, after the user agrees; audio
 *   is held in memory for one request and never stored.
 * - speech: the browser's own Web Speech API (SpeechRecognition). Where the browser implements it
 *   with a cloud service (Chrome → Google), audio is processed by that provider. ProductShell itself
 *   never records, stores or uploads audio or transcripts.
 */
import * as assistant from "./adapters/assistant-engine";
import * as speech from "./adapters/browser-speech";
import * as transcription from "./adapters/groq-speech";
import * as catalog from "./adapters/catalog";
import * as intelligence from "./adapters/intelligence";
import * as checkout from "./adapters/mock-checkout";

export const services = {
  assistant,
  catalog,
  checkout,
  intelligence,
  speech,
  transcription,
} as const;

export const SERVICE_MODE = {
  speech: "groq-whisper (server, with consent) or browser-web-speech",
  assistant: "simulated",
  intent: "llm-optional (groq, server-side) with deterministic fallback",
  inventory: "simulated",
  checkout: "simulated",
  auth: "not-connected",
  payments: "not-connected",
} as const;
