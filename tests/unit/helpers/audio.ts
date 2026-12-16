import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Synthetic audio for the server-side checks: no recordings of anyone. `webmOpus` writes a
 * MediaRecorder-shaped WebM (unknown-size Segment and Clusters, no Duration element) holding
 * silent 20 ms Opus packets; the fixtures in tests/fixtures/audio are generated sine tones plus
 * one Chromium MediaRecorder capture of its built-in fake microphone.
 */

const vint = (n: number, length: number) => {
  const out = new Uint8Array(length);
  let v = n;
  for (let i = length - 1; i >= 0; i--) {
    out[i] = v & 0xff;
    v = Math.floor(v / 256);
  }
  out[0]! |= 0x80 >> (length - 1);
  return out;
};
const UNKNOWN = new Uint8Array([0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
const id = (...bytes: number[]) => new Uint8Array(bytes);
const element = (head: Uint8Array, body: Uint8Array) => concat([head, vint(body.length, 4), body]);
const concat = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

export type WebmOptions = {
  /** Info/Duration in ms (MediaRecorder leaves it out). */
  declaredMs?: number;
  /** Write block timecodes as if the audio were this many times shorter. */
  timecodeDivisor?: number;
  /** Bytes per Opus packet (TOC byte included). */
  packetBytes?: number;
  codec?: string;
};

export function webmOpus(seconds: number, options: WebmOptions = {}): Uint8Array<ArrayBuffer> {
  const { declaredMs, timecodeDivisor = 1, packetBytes = 24, codec = "A_OPUS" } = options;
  const header = element(
    id(0x1a, 0x45, 0xdf, 0xa3),
    element(id(0x42, 0x82), new TextEncoder().encode("webm")),
  );
  const info = declaredMs
    ? element(
        id(0x15, 0x49, 0xa9, 0x66),
        element(id(0x44, 0x89), new Uint8Array(new Float64Array([declaredMs]).buffer).reverse()),
      )
    : new Uint8Array(0);
  const tracks = element(
    id(0x16, 0x54, 0xae, 0x6b),
    element(id(0xae), element(id(0x86), new TextEncoder().encode(codec))),
  );
  const packets = Math.round(seconds / 0.02);
  const clusters: Uint8Array[] = [];
  for (let first = 0; first < packets; first += 50) {
    const start = Math.floor((first * 20) / timecodeDivisor);
    const blocks: Uint8Array[] = [element(id(0xe7), new Uint8Array([start >> 8, start & 0xff]))];
    for (let p = first; p < Math.min(packets, first + 50); p++) {
      const relative = Math.floor((p * 20) / timecodeDivisor) - start;
      const packet = new Uint8Array(packetBytes);
      packet[0] = 0x08; // TOC: config 1 (SILK, 20 ms), one frame
      blocks.push(
        element(
          id(0xa3),
          concat([new Uint8Array([0x81, relative >> 8, relative & 0xff, 0x80]), packet]),
        ),
      );
    }
    clusters.push(concat([id(0x1f, 0x43, 0xb6, 0x75), UNKNOWN, ...blocks]));
  }
  const bytes = concat([header, id(0x18, 0x53, 0x80, 0x67), UNKNOWN, info, tracks, ...clusters]);
  return new Uint8Array(bytes.buffer as ArrayBuffer);
}

export function fixture(name: string): Uint8Array<ArrayBuffer> {
  const file = readFileSync(path.join(__dirname, "../../fixtures/audio", name));
  return new Uint8Array(
    file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer,
  );
}

export const audioBlob = (bytes: Uint8Array<ArrayBuffer>, type = "audio/webm;codecs=opus") =>
  new Blob([bytes], { type });
