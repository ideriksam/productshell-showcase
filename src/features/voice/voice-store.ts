"use client";

import { create } from "zustand";

import type { SpeechErrorCode, SpeechLanguage } from "@/services/adapters/browser-speech";

/**
 * Voice lifecycle:
 *   idle → requesting (permission / recogniser starting) → listening ⇄ low-volume → low-volume-alt
 *        → processing (final transcript sent) → idle
 *   requesting | listening → denied | unsupported | error (with a code) → idle on retry / typing
 *   idle → consent (first use of server transcription: disclosure; the next voice tap agrees)
 *   processing → review (voice transcript looked unreliable or not like a grocery request: it is
 *                put in the composer to edit and send, or the shopper records again)
 */
export type VoiceStatus =
  | "idle"
  | "consent"
  | "requesting"
  | "listening"
  | "low-volume"
  | "low-volume-alt"
  | "processing"
  | "review"
  | "denied"
  | "unsupported"
  | "error";

type VoiceState = {
  status: VoiceStatus;
  errorCode: SpeechErrorCode | null;
  language: SpeechLanguage;
  /** When the current recording started (ms epoch), for the elapsed-time display. */
  listeningSince: number | null;
  /** Which speech engine the current or last session used (decides the disclosure copy). */
  engine: VoiceEngine;
  /** Text in the composer: typed by the user, or the live transcript. */
  draft: string;
  /** True when `draft` came from speech rather than the keyboard. */
  draftFromVoice: boolean;
  setStatus: (status: VoiceStatus, errorCode?: SpeechErrorCode | null) => void;
  setDraft: (draft: string, fromVoice?: boolean) => void;
  setLanguage: (language: SpeechLanguage) => void;
  setEngine: (engine: VoiceEngine) => void;
};

/** "groq": MediaRecorder → /api/transcribe (Groq Whisper). "browser": Web Speech API. */
export type VoiceEngine = "groq" | "browser";

export const useVoiceStore = create<VoiceState>()((set) => ({
  status: "idle",
  errorCode: null,
  language: "auto",
  listeningSince: null,
  engine: "browser",
  draft: "",
  draftFromVoice: false,
  setStatus: (status, errorCode = null) =>
    set((s) => ({
      status,
      errorCode,
      listeningSince: isListening(status) ? (s.listeningSince ?? Date.now()) : null,
    })),
  setDraft: (draft, fromVoice = false) => set({ draft, draftFromVoice: fromVoice }),
  setLanguage: (language) => set({ language }),
  setEngine: (engine) => set({ engine }),
}));

/** Consent to send recordings to Groq, kept in this browser only (a flag, no personal data). */
const CONSENT_KEY = "productshell.voice-consent.groq.v1";

export function hasTranscriptionConsent(): boolean {
  try {
    return window.localStorage.getItem(CONSENT_KEY) === "1";
  } catch {
    return false;
  }
}

export function grantTranscriptionConsent() {
  try {
    window.localStorage.setItem(CONSENT_KEY, "1");
  } catch {
    // Storage blocked: consent then lasts for this page only (asked again next visit).
  }
}

export const isListening = (s: VoiceStatus) =>
  s === "listening" || s === "low-volume" || s === "low-volume-alt";

export const isVoiceActive = (s: VoiceStatus) => isListening(s) || s === "requesting";
