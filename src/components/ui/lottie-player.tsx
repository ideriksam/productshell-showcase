"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { devWarn } from "@/lib/dev-warn";
import { cn } from "@/lib/cn";

type AnimationItem = {
  play: () => void;
  stop: () => void;
  pause: () => void;
  goToAndPlay: (value: number, isFrame?: boolean) => void;
  goToAndStop: (value: number, isFrame?: boolean) => void;
  addEventListener: (name: string, cb: () => void) => void;
  destroy: () => void;
  totalFrames: number;
};

type LottiePlayerProps = {
  /** URL of a Lottie JSON in /public (same origin; no external requests). */
  src: string;
  className?: string;
  loop?: boolean;
  /** Start playing as soon as it's loaded (default). false = load, then wait for `playKey`. */
  autoplay?: boolean;
  /** Load only when scrolled into view (default) or immediately (visible-on-mount glyphs). */
  lazy?: boolean;
  /** Changing this number restarts playback from frame 0 (e.g. each cart count increase). */
  playKey?: number;
  /** Frame to start from when playback first begins (e.g. splash catching up to elapsed time). */
  startFrame?: () => number;
  /** Shown until the first frame is drawn (e.g. the original static glyph) so there is no gap. */
  placeholder?: ReactNode;
  /**
   * Reduced motion: shown instead, and the player is never loaded. Without it, the legacy
   * behaviour applies (load and hold `stillFrame`).
   */
  still?: ReactNode;
  stillFrame?: number;
  /** Rendered instead if the animation cannot load. */
  fallback?: ReactNode;
  label?: string;
  onReady?: () => void;
};

/**
 * Lottie player (lottie-web "light" SVG build, loaded on demand; one shared renderer chunk).
 * - `xMidYMid meet`: never crops the composition.
 * - Non-looping animations hold their final frame (lottie's out-point is exclusive).
 * - Reduced motion: renders `still` without loading anything (or holds `stillFrame`).
 * - Destroyed on unmount; load errors fall back to `fallback`.
 */
export function LottiePlayer({
  src,
  className,
  loop = true,
  autoplay = true,
  lazy = true,
  playKey,
  startFrame,
  placeholder = null,
  still,
  stillFrame = 45,
  fallback = null,
  label,
  onReady,
}: LottiePlayerProps) {
  const container = useRef<HTMLDivElement>(null);
  const animation = useRef<AnimationItem | null>(null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const reduced = useReducedMotion();
  const useStill = reduced && still !== undefined;
  // Latest callbacks without re-creating the animation.
  const latest = useRef({ startFrame, onReady, autoplay });
  useLayoutEffect(() => {
    latest.current = { startFrame, onReady, autoplay };
  });

  useEffect(() => {
    const el = container.current;
    if (!el || useStill) return;
    let destroyed = false;

    const load = async () => {
      try {
        const [{ default: lottie }, response] = await Promise.all([
          import("lottie-web/build/player/lottie_light"),
          fetch(src),
        ]);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const animationData: unknown = await response.json();
        if (destroyed) return;
        const stillOnly = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        const anim = lottie.loadAnimation({
          container: el,
          renderer: "svg",
          loop,
          autoplay: false,
          animationData,
          rendererSettings: { preserveAspectRatio: "xMidYMid meet" },
        }) as unknown as AnimationItem;
        animation.current = anim;
        const last = Math.max(0, anim.totalFrames - 1);
        if (!loop) anim.addEventListener("complete", () => anim.goToAndStop(last, true));
        if (stillOnly) anim.goToAndStop(Math.min(stillFrame, last), true);
        else if (latest.current.autoplay) {
          const from = Math.min(last, Math.max(0, latest.current.startFrame?.() ?? 0));
          if (from >= last && !loop) anim.goToAndStop(last, true);
          else anim.goToAndPlay(from, true);
        } else anim.goToAndStop(last, true);
        setReady(true);
        latest.current.onReady?.();
      } catch (error) {
        devWarn("animation", `Couldn't load ${src}; showing the fallback.`, error);
        if (!destroyed) setFailed(true);
      }
    };

    let observer: IntersectionObserver | undefined;
    if (lazy && typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          observer?.disconnect();
          void load();
        }
      });
      observer.observe(el);
    } else void load();

    return () => {
      destroyed = true;
      observer?.disconnect();
      animation.current?.destroy();
      animation.current = null;
      setReady(false);
    };
  }, [src, loop, lazy, useStill, stillFrame]);

  // Restart on demand (skipped for the initial value: only *changes* replay).
  const firstKey = useRef(playKey);
  useEffect(() => {
    if (playKey === undefined || playKey === firstKey.current) return;
    animation.current?.goToAndPlay(0, true);
  }, [playKey]);

  if (useStill) return <>{still}</>;
  if (failed) return <>{fallback}</>;
  return (
    <div
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-testid="lottie-player"
      data-ready={ready || undefined}
      className={cn("pointer-events-none relative", className)}
    >
      {!ready && placeholder}
      <div ref={container} className={cn("absolute inset-0", !ready && "invisible")} />
    </div>
  );
}
