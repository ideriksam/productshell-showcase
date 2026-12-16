# Voice input

> **In this snapshot.** Included: the speech adapters (`groq-speech.ts`, `browser-speech.ts`,
> `groq-transcribe.ts`), the transcription route and its guards, `voice-store.ts`, the voice
> composer and the language menu. Not included: the session hook `use-voice-session.ts`, the
> voice status UI and `scripts/compare-stt.mjs`. The audio fixtures in `tests/fixtures/audio/` are
> synthetic tones, not speech.

## What runs

Two speech engines, chosen per session by `src/features/voice/use-voice-session.ts`:

1. **Groq transcription (preferred)** — `src/services/adapters/groq-speech.ts`: the browser records
   with `MediaRecorder` (Opus WebM/Ogg or MP4, mono, 64 kbps, echo cancellation and noise
   suppression off, auto gain on) and sends the recording once to `POST /api/transcribe`, which
   calls Groq's `/openai/v1/audio/transcriptions` (`verbose_json`) with the server-side
   `GROQ_API_KEY`. Used when `GET /api/transcribe` reports `available` and the browser can record.
2. **Browser speech** — `src/services/adapters/browser-speech.ts` (Web Speech API), only when
   Groq transcription is not configured. A Groq failure never silently switches provider.

### Recording interaction (manual is primary)

| State      | Voice button       | Status line                                                                   |
| ---------- | ------------------ | ----------------------------------------------------------------------------- |
| idle       | microphone         | — (placeholder: "Speak or type your grocery list")                            |
| listening  | **stop**           | listening animation · "Listening… Tap stop when you're done." · m:ss · Cancel |
| processing | spinner (disabled) | "Understanding what you said…" · Cancel                                       |
| review     | microphone         | "I may have misheard that…" (transcript editable)                             |

- Recording ends only when the shopper taps Stop (or Send), at the 30 s limit, or on Cancel /
  Escape. **Ending on silence is off** (`ListenOptions.autoStop`): it cut real requests at the
  first pause between items. No-speech protection remains: if the level meter never hears sound
  for 10 s, nothing is uploaded.
- A tap during a session can only stop it; it never starts a second recording.
- Cancel while "Understanding…" aborts the upload or abandons the intent request; a late result
  is discarded.

### Models and languages

- Model: `GROQ_STT_MODEL`, one of `whisper-large-v3` (**default**, accuracy) and
  `whisper-large-v3-turbo` (faster). Anything else falls back to the default.
- Languages (composer menu): **Auto-detect** (default) omits `language`; **English (India)** sends
  `en`; **Tamil** sends `ta`; **Malayalam** sends `ml`. Browser speech maps Auto-detect to `en-IN`.
- Prompts: none for Auto-detect (a prompt biases detection). English, Tamil and Malayalam get a
  one-line prompt in that language with units and pack words only — no product or brand names.
- **Tamil re-decode:** short Tamil clips are often auto-detected as a neighbouring Indic language
  and returned in that script (measured on a synthetic clip: "Malayalam" in Telugu script,
  "Hindi" in Devanagari). When Auto-detect lands on one of those, the server decodes the clip
  once more as `ta` within the same time budget and keeps the result with the better Whisper
  signals. A clip auto-detected as Malayalam, written in Malayalam script with reliable signals,
  is kept as Malayalam and not re-decoded.

### Transcription recovery

Whisper's `verbose_json` segment statistics are used as quality signals, not confidence scores
(`assessQuality` in `src/services/adapters/groq-transcribe.ts`): `avg_logprob < -0.8`, `compression_ratio > 2.4`,
`no_speech_prob > 0.5`, or an unexpected auto-detected language mark a transcript unreliable.
Voice transcripts are then held for review (placed, unchanged and editable, in the composer;
nothing is sent) when:

1. the quality signals are unreliable, or
2. the LLM intent reads the words as `not_grocery` / `unclear` (or, with no LLM, the reply would be
   a no-match or a generic message).

A clear grocery request the catalogue lacks still gets the normal no-match reply. Typed text is
never held. Product additions still need the shopper's explicit confirmation.

### Development diagnostics (no audio, transcript or key)

- Browser console: `[productshell:voice] recording diagnostics` — engine, selected language,
  language sent, model, MIME type, recording duration, first-sound time, peak/mean RMS, whether
  the level meter ran, stop reason, input device label and sample rate, upload bytes, round trip,
  detected language, Whisper quality signals, and review decisions.
- Dev server terminal: `[productshell:transcribe]` — model, language sent, detected language,
  latency, bytes, MIME type and quality signals.

### Model comparison on real recordings

`node scripts/compare-stt.mjs <samples-dir>` runs the owner's own recordings (kept outside the
repository; see the script header for `manifest.json`) through both models via the running dev
server, and reports transcription accuracy (WER/CER), grocery-intent accuracy and latency
separately. Nothing is written. Real-microphone checks are manual and are not part of the automated
tests; see [testing.md](testing.md).

### Root causes of the first human test failures

Found in the pipeline, not assumed to be the model:

1. **Forced English.** "English (India)" was the default and sent `language=en`, so Tamil and
   Tamil-English speech was decoded as English words ("Can you see the baby?"-style output).
2. **Premature auto-stop.** Recording ended after 1.5 s of quiet following the first sound, so a
   request was cut at the first pause ("Sampaya." — one word of a longer request).
3. **Unclear controls.** The voice button showed the same waveform when idle and while
   recording, so it did not read as "stop"; there was no elapsed time and no "tap stop" cue.
4. **Every transcript acted on.** Misheard text went straight to the shopping pipeline, which
   answered with catalogue clarifications instead of asking the shopper to check the words.
5. Contributing: call-style noise suppression on the microphone, and a mixed-script prompt.

### Browser speech: "Speech recognition needs a connection"

That banner is the Web Speech API's `error: "network"` event: Chrome's
`webkitSpeechRecognition` could not reach Google's speech service (Chromium builds without Google
API keys, Brave, VPN/firewall, offline). In development the raw event is logged as
`[productshell:speech] SpeechRecognition error event: …`.

## Privacy

- **Consent first:** before the first Groq recording, the composer status line says the recording
  is sent to Groq; the user taps the voice button again to agree (or types instead). The choice is
  a flag in this browser's localStorage (`productshell.voice-consent.groq.v1`); clear site data to
  be asked again.
- Audio is held in memory for one upload, never written to disk, logged or kept by ProductShell.
  The server validates type, real container bytes (WebM/Ogg/MP4/WAV/MP3), size (1 KB – 4 MB) and
  language before forwarding. Groq processes the audio under its own terms.
- The microphone track and audio graph are released as soon as recording stops, before upload.
- Browser speech (fallback engine): Chrome and Edge process audio on the vendor's servers; Safari
  on the device or Apple's servers. Disclosed in the "Voice & privacy" tip and the permission line.
- `Permissions-Policy: microphone=(self)` limits the microphone to this origin.

## States

| State                              | Trigger                                                | UI                                         |
| ---------------------------------- | ------------------------------------------------------ | ------------------------------------------ |
| idle / focused / typing            | —                                                      | Composer (Figma 1:406)                     |
| requesting                         | Mic pressed, permission prompt open                    | "Waiting for microphone permission…"       |
| listening                          | Recogniser started                                     | Live interim transcript, Stop and Cancel   |
| low volume                         | No speech for 2.5 s / 5 s                              | Figma 1:488 / 1:572 hints                  |
| processing                         | Final transcript submitted                             | Composer busy, reply pending               |
| consent                            | First Groq use                                         | Disclosure; next voice tap agrees          |
| denied                             | `not-allowed` / `NotAllowedError`                      | Banner + "Type your list instead"          |
| unsupported                        | No `SpeechRecognition` (e.g. Firefox)                  | Banner; text input stays fully usable      |
| no microphone / network / language | `audio-capture` / `network` / `language-not-supported` | Specific banner, Retry                     |
| transcription errors               | Groq timeout / 429 / not configured / bad format       | Specific banner, Retry or Type instead     |
| cancelled                          | Cancel or Escape (also aborts an upload in flight)     | Partial transcript discarded, nothing sent |

## Known limits (not verified on devices)

- **Tamil–English code-mixed speech** ("Rendu packet Aavin milk") is not reliable with either
  language setting. `en-IN` usually transcribes romanised Tamil words phonetically; `ta-IN`
  returns Tamil script. The parser understands both romanised Tamil and common Tamil-script
  numbers, units and grocery words, but recognition quality depends on the browser.
- Transcription accuracy has **not been measured on real devices** for any language in this
  project. English and Tamil have been exercised with live transcription; Malayalam voice input
  has not been validated. The text field is always the fallback and the transcript is always
  editable.
