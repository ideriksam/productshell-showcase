import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  listen,
  mapError,
  MAX_SESSION_MS,
  SILENCE_TIMEOUT_MS,
} from "@/services/adapters/browser-speech";

type Handler = ((event?: unknown) => void) | null;

class FakeRecognition {
  static last: FakeRecognition | undefined;
  lang = "";
  continuous = true;
  interimResults = false;
  maxAlternatives = 0;
  onstart: Handler = null;
  onsoundstart: Handler = null;
  onspeechstart: Handler = null;
  onaudiostart: Handler = null;
  onresult: Handler = null;
  onerror: Handler = null;
  onend: Handler = null;
  started = 0;
  constructor() {
    FakeRecognition.last = this;
  }
  start() {
    this.started += 1;
    this.onstart?.();
  }
  stop() {
    this.onend?.();
  }
  abort() {
    this.onerror?.({ error: "aborted" });
    this.onend?.();
  }
  say(parts: [string, boolean][]) {
    const results = parts.map(([transcript, isFinal]) =>
      Object.assign([{ transcript }], { isFinal }),
    );
    this.onresult?.({ results });
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("webkitSpeechRecognition", FakeRecognition);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const events = () => ({
  onStart: vi.fn(),
  onInterim: vi.fn(),
  onFinal: vi.fn(),
  onError: vi.fn(),
  onEnd: vi.fn(),
});

describe("browser speech adapter", () => {
  it("maps browser error codes", () => {
    expect(mapError("not-allowed")).toBe("denied");
    expect(mapError("service-not-allowed")).toBe("denied");
    expect(mapError("audio-capture")).toBe("no-microphone");
    expect(mapError("language-not-supported")).toBe("language");
    expect(mapError("weird")).toBe("unknown");
  });

  it("streams interim text and submits exactly one final transcript", () => {
    const e = events();
    listen("en-IN", e);
    const r = FakeRecognition.last!;
    expect(r.lang).toBe("en-IN");
    r.say([["rendu packet", false]]);
    r.say([["rendu packet aavin milk", true]]);
    r.stop();
    r.stop();
    expect(e.onInterim).toHaveBeenCalledWith("rendu packet");
    expect(e.onFinal).toHaveBeenCalledTimes(1);
    expect(e.onFinal).toHaveBeenCalledWith("rendu packet aavin milk");
    expect(e.onEnd).toHaveBeenCalledTimes(1);
  });

  it("cancel discards what was heard", () => {
    const e = events();
    const session = listen("ta-IN", e)!;
    FakeRecognition.last!.say([["milk", false]]);
    session.cancel();
    expect(e.onFinal).not.toHaveBeenCalled();
    expect(e.onError).not.toHaveBeenCalled();
    expect(e.onEnd).toHaveBeenCalledTimes(1);
  });

  it("an error never submits a partial transcript", () => {
    const e = events();
    listen("en-IN", e);
    const r = FakeRecognition.last!;
    r.say([["aavin", false]]);
    r.onerror?.({ error: "network" });
    r.onend?.();
    expect(e.onError).toHaveBeenCalledWith("network");
    expect(e.onFinal).not.toHaveBeenCalled();
  });

  it("stops after silence and after the maximum session length", () => {
    const e = events();
    listen("en-IN", e);
    vi.advanceTimersByTime(SILENCE_TIMEOUT_MS);
    expect(e.onEnd).toHaveBeenCalledTimes(1);
    const e2 = events();
    listen("en-IN", e2);
    for (let t = 0; t < MAX_SESSION_MS; t += SILENCE_TIMEOUT_MS / 2) {
      FakeRecognition.last!.say([["still talking", false]]);
      vi.advanceTimersByTime(SILENCE_TIMEOUT_MS / 2);
    }
    expect(e2.onEnd).toHaveBeenCalledTimes(1);
    expect(e2.onFinal).toHaveBeenCalledWith("still talking");
  });

  it("returns null when the browser has no speech recognition", () => {
    vi.unstubAllGlobals();
    expect(listen("en-IN", events())).toBeNull();
  });
});
