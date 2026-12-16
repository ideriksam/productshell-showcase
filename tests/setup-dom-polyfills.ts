/** Runs before any test module (and so before React) loads. */
// jsdom has no AnimationEvent, so React falls back to the prefixed `webkitAnimationEnd` and
// `onAnimationEnd` never fires for a standard `animationend`. Browsers have it; mirror that.
if (typeof window !== "undefined" && !("AnimationEvent" in window)) {
  class AnimationEventPolyfill extends Event {
    animationName: string;
    elapsedTime: number;
    pseudoElement: string;
    constructor(type: string, init: AnimationEventInit = {}) {
      super(type, init);
      this.animationName = init.animationName ?? "";
      this.elapsedTime = init.elapsedTime ?? 0;
      this.pseudoElement = init.pseudoElement ?? "";
    }
  }
  Object.assign(window, { AnimationEvent: AnimationEventPolyfill });
}

export {};
