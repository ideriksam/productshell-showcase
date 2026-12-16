// @vitest-environment node
import { describe, expect, it } from "vitest";

import { inspectAudio } from "@/services/adapters/groq-transcribe";
import { MAX_AUDIO_SECONDS } from "@/services/contracts/transcription";
import { audioDurationSeconds } from "@/services/server/audio-duration";

import { audioBlob, fixture, webmOpus } from "./helpers/audio";

describe("server-side audio duration", () => {
  it("reads MediaRecorder WebM without a Duration element (Chromium capture)", () => {
    const seconds = audioDurationSeconds(fixture("chromium-mediarecorder-3s.webm"), "webm");
    expect(seconds).toBeGreaterThan(3.1);
    expect(seconds).toBeLessThan(3.3);
  });

  it("reads Ogg Opus and MP4 AAC, plain and fragmented (Safari), close to the real length", () => {
    const near = (value: number | null, expected: number) => {
      expect(value).not.toBeNull();
      expect(value!).toBeGreaterThanOrEqual(expected);
      expect(value!).toBeLessThan(expected + 0.2);
    };
    near(audioDurationSeconds(fixture("tone-7s.ogg"), "ogg"), 7.3);
    near(audioDurationSeconds(fixture("tone-45s.ogg"), "ogg"), 45);
    near(audioDurationSeconds(fixture("tone-7s.m4a"), "mp4"), 7.3);
    near(audioDurationSeconds(fixture("tone-45s.m4a"), "mp4"), 45);
    near(audioDurationSeconds(fixture("tone-7s-fragmented.mp4"), "mp4"), 7.3);
  });

  it("counts the packets a decoder would play, not the timestamps a file claims", () => {
    // 40 s of audio whose block timecodes and declared duration both say 10 s.
    const lying = webmOpus(40, { declaredMs: 10_000, timecodeDivisor: 4 });
    expect(audioDurationSeconds(lying, "webm")).toBeCloseTo(40, 0);
    // A claimed sample rate in the MP4 entry cannot shrink the AAC bound either.
    const m4a = fixture("tone-7s.m4a");
    const entry = Buffer.from(m4a).indexOf("mp4a") - 4;
    m4a[entry + 32] = 0xff;
    m4a[entry + 33] = 0xff;
    expect(audioDurationSeconds(m4a, "mp4")).toBeGreaterThan(7.3);
  });

  it("refuses what it cannot read with certainty", () => {
    expect(audioDurationSeconds(webmOpus(5, { codec: "A_VORBIS" }), "webm")).toBeNull();
    const junk = new Uint8Array(64 * 1024);
    junk.set([0x1a, 0x45, 0xdf, 0xa3]);
    expect(audioDurationSeconds(junk, "webm")).toBeNull();
    expect(audioDurationSeconds(fixture("tone-7s.ogg").subarray(0, 60), "ogg")).toBeNull();
    expect(audioDurationSeconds(fixture("tone-7s.m4a"), "webm")).toBeNull();
  });

  it("stays bounded on corrupted input (no throw, no long loop)", () => {
    let seed = 7;
    const random = () => (seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31;
    const sources = [
      ["chromium-mediarecorder-3s.webm", "webm"],
      ["tone-7s.ogg", "ogg"],
      ["tone-7s.m4a", "mp4"],
      ["tone-7s-fragmented.mp4", "mp4"],
    ] as const;
    const started = performance.now();
    for (const [name, container] of sources) {
      const original = fixture(name);
      for (let i = 0; i < 150; i++) {
        const copy = original.slice(
          0,
          Math.max(16, Math.floor(original.length * (0.2 + random() * 0.8))),
        );
        for (let j = 0; j < 12; j++)
          copy[Math.floor(random() * Math.min(copy.length, 2048))] = random() * 256;
        expect(() => audioDurationSeconds(copy, container)).not.toThrow();
      }
    }
    expect(performance.now() - started).toBeLessThan(2_000);
  });

  it("inspectAudio: the duration limit and type checks come from the bytes, not the client", async () => {
    expect(await inspectAudio(audioBlob(webmOpus(8)))).toEqual({
      ok: true,
      seconds: expect.closeTo(8, 1),
    });
    expect(await inspectAudio(audioBlob(webmOpus(MAX_AUDIO_SECONDS + 5)))).toEqual({
      ok: false,
      reason: "too-large",
    });
    expect(await inspectAudio(audioBlob(fixture("tone-45s.ogg"), "audio/ogg"))).toEqual({
      ok: false,
      reason: "too-large",
    });
    // Safari's type for its MP4 recordings.
    expect(
      await inspectAudio(audioBlob(fixture("tone-7s-fragmented.mp4"), "audio/mp4")),
    ).toMatchObject({
      ok: true,
    });
    // Valid WebM header, nothing playable after it.
    const empty = new Uint8Array(4096);
    empty.set(webmOpus(0.02).subarray(0, 60));
    expect(await inspectAudio(audioBlob(empty))).toEqual({
      ok: false,
      reason: "unsupported-format",
    });
    // MP3 is not a MediaRecorder format and is no longer accepted.
    const mp3 = new Uint8Array(4096);
    mp3.set([0x49, 0x44, 0x33]);
    expect(await inspectAudio(audioBlob(mp3, "audio/mpeg"))).toEqual({
      ok: false,
      reason: "unsupported-format",
    });
  });
});
