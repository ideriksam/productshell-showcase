"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";

type Metrics = { scrollable: boolean; thumb: number; offset: number; atEnd: boolean };

const NONE: Metrics = { scrollable: false, thumb: 0, offset: 0, atEnd: true };

function measure(
  scrollTop: number,
  scrollHeight: number,
  clientHeight: number,
  track: number,
): Metrics {
  const overflow = scrollHeight - clientHeight;
  if (overflow <= 1 || track <= 0) return NONE;
  const thumb = Math.max(24, (clientHeight / scrollHeight) * track);
  const progress = Math.min(1, Math.max(0, scrollTop / overflow));
  return { scrollable: true, thumb, offset: progress * (track - thumb), atEnd: progress > 0.995 };
}

/** Slim right-side track; the thumb's size and position are the real scroll ratio. */
function Track({ metrics, className }: { metrics: Metrics; className?: string }) {
  return (
    <span
      aria-hidden
      data-testid="scroll-cue"
      data-progress-end={metrics.atEnd || undefined}
      className={cn("pointer-events-none absolute w-[3px] rounded-full bg-black/[0.06]", className)}
    >
      <span
        className="absolute inset-x-0 top-0 rounded-full bg-text/35"
        style={{ height: metrics.thumb, transform: `translateY(${metrics.offset}px)` }}
      />
    </span>
  );
}

/**
 * A vertical scroll region that looks scrollable (Figma's right-side scroll cue): a slim track
 * whose thumb reflects the actual position, and a soft fade at the bottom while more content is
 * below. Native scrollbars are hidden; wheel, touch and keyboard scrolling are untouched. Both
 * cues disappear when everything fits, and re-measure when the content or size changes.
 */
export function ScrollArea({
  children,
  className,
  viewportClassName,
  fade = "white",
}: {
  children: ReactNode;
  className?: string;
  viewportClassName?: string;
  fade?: "white" | "none";
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const [metrics, setMetrics] = useState<Metrics>(NONE);

  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const update = () =>
      setMetrics(measure(el.scrollTop, el.scrollHeight, el.clientHeight, el.clientHeight - 16));
    update();
    el.addEventListener("scroll", update, { passive: true });
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    ro?.observe(el);
    if (el.firstElementChild) ro?.observe(el.firstElementChild);
    const mo = typeof MutationObserver !== "undefined" ? new MutationObserver(update) : null;
    mo?.observe(el, { childList: true, subtree: true });
    return () => {
      el.removeEventListener("scroll", update);
      ro?.disconnect();
      mo?.disconnect();
    };
  }, []);

  return (
    <div className={cn("relative min-h-0", className)}>
      <div
        ref={viewport}
        tabIndex={metrics.scrollable ? 0 : undefined}
        className={cn(
          "h-full scrollbar-none overflow-y-auto overscroll-contain",
          viewportClassName,
        )}
      >
        <div>{children}</div>
      </div>
      {metrics.scrollable && (
        <>
          <Track metrics={metrics} className="top-2 right-1 bottom-2" />
          {fade === "white" && !metrics.atEnd && (
            <span
              aria-hidden
              className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-linear-to-t from-white to-transparent"
            />
          )}
        </>
      )}
    </div>
  );
}

/**
 * Page-level cue for the document scroll (results on phones, where overlay scrollbars only appear
 * mid-scroll): a slim fixed track at the right edge between the header and the bottom dock.
 * Shown only when the page is actually longer than the viewport.
 */
export function PageScrollCue({ className }: { className?: string }) {
  const [metrics, setMetrics] = useState<Metrics>(NONE);
  const [track, setTrack] = useState(0);
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const doc = document.documentElement;
    const update = () => {
      const height = ref.current?.offsetHeight ?? 0;
      setTrack(height);
      setMetrics(measure(window.scrollY, doc.scrollHeight, window.innerHeight, height));
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    ro?.observe(document.body);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      ro?.disconnect();
    };
  }, []);

  return (
    <span
      ref={ref}
      aria-hidden
      className={cn(
        "pointer-events-none fixed right-1 z-(--layer-raised) w-[3px]",
        "top-[calc(var(--header-h)+8px)] bottom-[calc(var(--dock-h,0px)+8px)]",
        className,
      )}
    >
      {metrics.scrollable && track > 0 && <Track metrics={metrics} className="inset-0" />}
    </span>
  );
}
