import "server-only";

/**
 * Audio duration from the container itself, so the 30 s recording limit is enforced on the server
 * and billed audio is reserved before Groq is called. Only what browsers' MediaRecorder produces
 * (WebM/Opus, Ogg/Opus, MP4/AAC) plus PCM WAV.
 *
 * Every reader is bounded (input ≤ 4 MB, fixed iteration caps, every offset checked) and errs
 * high: where a file gives two answers (declared duration vs. the frames a decoder would actually
 * play), the longer one is used. Anything it cannot read with certainty returns null, which the
 * caller rejects. It never decodes audio.
 */

const MAX_ITEMS = 200_000;

export function audioDurationSeconds(bytes: Uint8Array, container: string): number | null {
  try {
    const seconds =
      container === "webm"
        ? webm(bytes)
        : container === "ogg"
          ? ogg(bytes)
          : container === "mp4"
            ? mp4(bytes)
            : container === "wav"
              ? wav(bytes)
              : null;
    return seconds !== null && Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
  } catch {
    return null;
  }
}

/* ---------------------------------------------------------------- Opus packets */

/** Samples (48 kHz) in one Opus packet, from its TOC byte (RFC 6716 §3.1); null if malformed. */
function opusPacketSamples(packet: Uint8Array): number | null {
  if (packet.length < 1) return null;
  const toc = packet[0]!;
  const config = toc >> 3;
  const frameMs =
    config < 12
      ? [10, 20, 40, 60][config % 4]!
      : config < 16
        ? [10, 20][config % 2]!
        : [2.5, 5, 10, 20][config % 4]!;
  const code = toc & 3;
  let frames = code === 0 ? 1 : code === 3 ? -1 : 2;
  if (code === 3) {
    if (packet.length < 2) return null;
    frames = packet[1]! & 0x3f;
    if (frames === 0) return null;
  }
  const samples = frames * frameMs * 48;
  return samples > 120 * 48 ? null : samples; // RFC 6716: at most 120 ms per packet
}

/* ---------------------------------------------------------------- WebM (Matroska/EBML) */

const EBML = {
  segment: 0x18538067,
  info: 0x1549a966,
  timecodeScale: 0x2ad7b1,
  duration: 0x4489,
  tracks: 0x1654ae6b,
  trackEntry: 0xae,
  codecId: 0x86,
  cluster: 0x1f43b675,
  timecode: 0xe7,
  simpleBlock: 0xa3,
  blockGroup: 0xa0,
  block: 0xa1,
};
/** Masters whose children are read in place (a flat walk copes with "unknown size" elements). */
const DESCEND = new Set([
  EBML.segment,
  EBML.info,
  EBML.tracks,
  EBML.trackEntry,
  EBML.cluster,
  EBML.blockGroup,
]);

function vint(b: Uint8Array, at: number, keepMarker: boolean) {
  const first = b[at];
  if (first === undefined || first === 0) return null;
  const length = Math.clz32(first) - 23; // 1..8
  if (length > 8 || at + length > b.length) return null;
  let value = keepMarker ? first : first & (0xff >> length);
  let allOnes = value === 0xff >> length;
  for (let i = 1; i < length; i++) {
    value = value * 256 + b[at + i]!;
    if (b[at + i] !== 0xff) allOnes = false;
  }
  return { value, length, unknown: !keepMarker && allOnes };
}

function uint(b: Uint8Array, at: number, size: number) {
  let v = 0;
  for (let i = 0; i < size; i++) v = v * 256 + b[at + i]!;
  return v;
}

function webm(b: Uint8Array): number | null {
  if (uint(b, 0, 4) !== 0x1a45dfa3) return null;
  let scale = 1_000_000; // ns per timecode unit
  let declared = 0; // Info/Duration, in timecode units
  let cluster = 0;
  let lastBlock = -1;
  let opusSamples = 0;
  let blocks = 0;
  const codecs: string[] = [];
  let at = 0;
  for (let items = 0; at < b.length; items++) {
    if (items > MAX_ITEMS) return null;
    const id = vint(b, at, true);
    if (!id) return null;
    const size = vint(b, at + id.length, false);
    if (!size) break; // truncated tail (a recording cut mid-element)
    const start = at + id.length + size.length;
    if (DESCEND.has(id.value)) {
      at = start;
      continue;
    }
    if (size.unknown) return null;
    const end = start + size.value;
    if (end > b.length) {
      // MediaRecorder may stop mid-block: a partial last frame is not played.
      if (id.value === EBML.simpleBlock || id.value === EBML.block) break;
      return null;
    }
    if (id.value === EBML.timecodeScale) {
      scale = uint(b, start, size.value);
      if (scale < 1_000 || scale > 1_000_000_000) return null;
    } else if (id.value === EBML.duration) {
      const view = new DataView(b.buffer, b.byteOffset + start, size.value);
      declared = size.value === 4 ? view.getFloat32(0) : size.value === 8 ? view.getFloat64(0) : 0;
      if (!Number.isFinite(declared) || declared < 0) return null;
    } else if (id.value === EBML.codecId) {
      codecs.push(new TextDecoder().decode(b.subarray(start, end)));
    } else if (id.value === EBML.timecode) {
      cluster = uint(b, start, Math.min(size.value, 8));
    } else if (id.value === EBML.simpleBlock || id.value === EBML.block) {
      const track = vint(b, start, false);
      if (!track || start + track.length + 3 > end) return null;
      const flags = b[start + track.length + 2]!;
      if (flags & 0x06) return null; // laced blocks: not produced by MediaRecorder
      const relative = new DataView(b.buffer, b.byteOffset + start + track.length, 2).getInt16(0);
      lastBlock = Math.max(lastBlock, cluster + relative);
      const samples = opusPacketSamples(b.subarray(start + track.length + 3, end));
      if (samples === null) return null;
      opusSamples += samples;
      blocks += 1;
    }
    at = end;
  }
  if (codecs.length !== 1 || codecs[0] !== "A_OPUS" || blocks === 0) return null;
  const units = Math.max(declared, lastBlock + 1);
  return Math.max((units * scale) / 1e9, opusSamples / 48_000);
}

/* ---------------------------------------------------------------- Ogg (Opus) */

function ogg(b: Uint8Array): number | null {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let at = 0;
  let serial: number | null = null;
  let preSkip = 0;
  let granule = 0;
  let packetSamples = 0;
  let packet: number[] = [];
  let packetIndex = 0;
  for (let pages = 0; at + 27 <= b.length; pages++) {
    if (pages > MAX_ITEMS) return null;
    if (uint(b, at, 4) !== 0x4f676753 || b[at + 4] !== 0) return null; // "OggS", version 0
    const pageSerial = view.getUint32(at + 14, true);
    if (serial === null) serial = pageSerial;
    else if (pageSerial !== serial) return null; // one logical stream only
    const segments = b[at + 26]!;
    const table = at + 27;
    if (table + segments > b.length) break;
    let body = table + segments;
    const pageGranule = view.getBigInt64(at + 6, true);
    for (let s = 0; s < segments; s++) {
      const lace = b[table + s]!;
      if (body + lace > b.length) return pages > 0 ? finish() : null; // truncated last page
      for (let i = 0; i < lace; i++) packet.push(b[body + i]!);
      body += lace;
      if (lace < 255) {
        const p = Uint8Array.from(packet);
        packet = [];
        if (packetIndex === 0) {
          if (p.length < 19 || new TextDecoder().decode(p.subarray(0, 8)) !== "OpusHead") {
            return null; // Opus only
          }
          preSkip = p[10]! | (p[11]! << 8);
        } else if (packetIndex > 1) {
          const samples = opusPacketSamples(p);
          if (samples === null) return null;
          packetSamples += samples;
        }
        packetIndex += 1;
      }
    }
    if (pageGranule > 0n && pageGranule < 2n ** 53n)
      granule = Math.max(granule, Number(pageGranule));
    at = body;
  }
  return finish();

  function finish() {
    if (packetIndex < 3) return null; // head, tags, at least one audio packet
    return Math.max(granule - preSkip, packetSamples) / 48_000;
  }
}

/* ---------------------------------------------------------------- MP4 (ISO BMFF) */

const MP4_DESCEND = new Set(["moov", "trak", "mdia", "minf", "stbl", "mvex", "moof", "traf"]);

function mp4(b: Uint8Array): number | null {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let movieScale = 0;
  let movieDuration = 0;
  let trackScale = 0;
  let trackDuration = 0;
  let tracks = 0;
  let sttsUnits = 0;
  let defaultDuration = 0; // trex
  let fragmentDefault = 0; // tfhd
  let fragmentUnits = 0;
  let fragmentStart = 0; // tfdt of the current fragment
  let fragmentEnd = 0; // latest tfdt + that fragment's samples
  let codec = "";
  let sampleRate = 0;
  let frames = 0; // AAC access units: 1024 samples each, played whatever the timestamps say
  const walk = (from: number, to: number, depth: number): boolean => {
    let at = from;
    for (let items = 0; at + 8 <= to; items++) {
      if (items > MAX_ITEMS || depth > 8) return false;
      let size = view.getUint32(at);
      const type = String.fromCharCode(b[at + 4]!, b[at + 5]!, b[at + 6]!, b[at + 7]!);
      let header = 8;
      if (size === 1) {
        if (at + 16 > to) return false;
        const big = view.getBigUint64(at + 8);
        if (big > BigInt(to - at)) return false;
        size = Number(big);
        header = 16;
      } else if (size === 0) size = to - at;
      if (size < header) return false;
      const end = at + size;
      if (end > to) {
        // A recording cut mid-box: only an unfinished media payload is acceptable.
        return type === "mdat";
      }
      const body = at + header;
      if (MP4_DESCEND.has(type)) {
        if (type === "trak") tracks += 1;
        if (type === "traf") [fragmentDefault, fragmentStart] = [0, 0];
        if (!walk(body, end, depth + 1)) return false;
      } else if (type === "mvhd" || type === "mdhd") {
        const v1 = b[body] === 1;
        const scale = view.getUint32(body + (v1 ? 20 : 12));
        const duration = v1
          ? Number(view.getBigUint64(body + 24))
          : view.getUint32(body + 16) === 0xffffffff
            ? 0
            : view.getUint32(body + 16);
        if (type === "mvhd") [movieScale, movieDuration] = [scale, duration];
        else [trackScale, trackDuration] = [scale, duration];
      } else if (type === "stsd") {
        if (view.getUint32(body + 4) !== 1 || body + 8 + 34 > end) return false;
        const entry = body + 8;
        codec = String.fromCharCode(b[entry + 4]!, b[entry + 5]!, b[entry + 6]!, b[entry + 7]!);
        const entryEnd = Math.min(end, entry + view.getUint32(entry));
        // The decoder plays at the AudioSpecificConfig rate; take the lower of the two claims.
        const configured = aacConfigRate(b, entry + 36, entryEnd);
        sampleRate = Math.min(view.getUint16(entry + 32), configured ?? 0);
      } else if (type === "stsz") {
        frames += view.getUint32(body + 8);
      } else if (type === "stts") {
        const entries = view.getUint32(body + 4);
        if (body + 8 + entries * 8 > end) return false;
        for (let i = 0; i < entries; i++) {
          sttsUnits += view.getUint32(body + 8 + i * 8) * view.getUint32(body + 12 + i * 8);
        }
      } else if (type === "trex") {
        defaultDuration = view.getUint32(body + 12);
      } else if (type === "tfhd") {
        const flags = view.getUint32(body) & 0xffffff;
        let o = body + 8;
        if (flags & 0x01) o += 8;
        if (flags & 0x02) o += 4;
        if (flags & 0x08) fragmentDefault = view.getUint32(o);
      } else if (type === "tfdt") {
        fragmentStart =
          b[body] === 1 ? Number(view.getBigUint64(body + 4)) : view.getUint32(body + 4);
      } else if (type === "trun") {
        const flags = view.getUint32(body) & 0xffffff;
        const count = view.getUint32(body + 4);
        let o = body + 8;
        if (flags & 0x01) o += 4;
        if (flags & 0x04) o += 4;
        const per =
          (flags & 0x100 ? 4 : 0) +
          (flags & 0x200 ? 4 : 0) +
          (flags & 0x400 ? 4 : 0) +
          (flags & 0x800 ? 4 : 0);
        if (count > MAX_ITEMS || o + count * per > end) return false;
        frames += count;
        let run = 0;
        for (let i = 0; i < count; i++) {
          run += flags & 0x100 ? view.getUint32(o + i * per) : fragmentDefault || defaultDuration;
        }
        fragmentUnits += run;
        fragmentEnd = Math.max(fragmentEnd, fragmentStart + run);
        fragmentStart += run;
      }
      at = end;
    }
    return true;
  };
  if (!walk(0, b.length, 0) || tracks !== 1 || trackScale <= 0) return null;
  // AAC only (Safari's MediaRecorder): each frame decodes to 1024 samples at the core rate,
  // whatever the sample timestamps claim.
  if (codec !== "mp4a" || sampleRate < 8_000 || frames === 0) return null;
  const units = Math.max(trackDuration, sttsUnits, fragmentUnits, fragmentEnd);
  const movie = movieScale > 0 ? movieDuration / movieScale : 0;
  return Math.max(units / trackScale, movie, (frames * 1024) / sampleRate);
}

const AAC_RATES = [
  96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350,
];

/**
 * The lowest sampling rate named in an mp4a entry's esds AudioSpecificConfig (ISO 14496-1 §7.2.6,
 * 14496-3 §1.6.2.1), or null when there is none. SBR configs name two rates: both are read.
 */
function aacConfigRate(b: Uint8Array, from: number, to: number): number | null {
  let at = from;
  while (
    at + 8 <= to &&
    String.fromCharCode(b[at + 4]!, b[at + 5]!, b[at + 6]!, b[at + 7]!) !== "esds"
  ) {
    const size = uint(b, at, 4);
    if (size < 8) return null;
    at += size;
  }
  if (at + 12 > to) return null;
  const esdsEnd = Math.min(to, at + uint(b, at, 4));
  let p = at + 12; // box header + version/flags
  const descriptor = (tag: number) => {
    if (b[p] !== tag) return false;
    p += 1;
    for (let i = 0; i < 4 && p < esdsEnd; i++) if (!(b[p++]! & 0x80)) break;
    return true;
  };
  if (!descriptor(0x03)) return null;
  const flags = b[p + 2]!;
  p += 3;
  if (flags & 0x80) p += 2;
  if (flags & 0x40) p += 1 + (b[p] ?? 0);
  if (flags & 0x20) p += 2;
  if (!descriptor(0x04)) return null;
  p += 13;
  if (!descriptor(0x05) || p + 2 > esdsEnd) return null;
  // 5-bit object type (31 = escape), 4-bit frequency index (15 = explicit 24-bit rate).
  let bit = p * 8;
  const read = (n: number) => {
    let v = 0;
    for (let i = 0; i < n; i++, bit++) {
      if (bit >> 3 >= esdsEnd) throw new Error("short config");
      v = (v << 1) | ((b[bit >> 3]! >> (7 - (bit & 7))) & 1);
    }
    return v;
  };
  const rate = () => {
    const index = read(4);
    return index === 15 ? read(24) : (AAC_RATES[index] ?? 0);
  };
  let objectType = read(5);
  if (objectType === 31) objectType = 32 + read(6);
  const rates = [rate()];
  if (objectType === 5 || objectType === 29) {
    read(4); // channel configuration
    rates.push(rate());
  }
  const lowest = Math.min(...rates);
  return lowest > 0 ? lowest : null;
}

/* ---------------------------------------------------------------- WAV (PCM) */

function wav(b: Uint8Array): number | null {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let byteRate = 0;
  let at = 12;
  for (let items = 0; at + 8 <= b.length; items++) {
    if (items > 64) return null;
    const id = String.fromCharCode(b[at]!, b[at + 1]!, b[at + 2]!, b[at + 3]!);
    const size = view.getUint32(at + 4, true);
    const body = at + 8;
    if (id === "fmt ") {
      if (body + 16 > b.length) return null;
      const format = view.getUint16(body, true);
      const channels = view.getUint16(body + 2, true);
      const rate = view.getUint32(body + 4, true);
      const align = view.getUint16(body + 12, true);
      if ((format !== 1 && format !== 3) || !channels || !rate || !align) return null;
      byteRate = rate * align; // derived, not the declared byte rate
    } else if (id === "data") {
      // Everything to the end of the file can be played, whatever the chunk claims.
      return byteRate ? (b.length - body) / byteRate : null;
    }
    at = body + size + (size & 1);
  }
  return null;
}
