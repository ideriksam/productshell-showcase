"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import { ICONS } from "@/config/figma-assets";
import { cn } from "@/lib/cn";

import { Button } from "./button";
import { Icon } from "./icon";
import { Modal } from "./modal";

const PHONE = "(max-width: 639.98px)";
/** Space kept between the popover and the trigger, and between the popover and the viewport. */
const GAP = 4;
const EDGE = 8;
/** Opening one InfoTip closes any other (only one explanation open at a time). */
const OPEN_EVENT = "productshell:infotip-open";

type Align = "start" | "center" | "end";

/**
 * Fixed-position coordinates for the popover: above the trigger when it fits, otherwise below
 * (or whichever side has more room), aligned per `align` and shifted to stay inside the viewport.
 */
export function placePopover(
  trigger: Pick<DOMRect, "top" | "bottom" | "left" | "right" | "width">,
  popover: { width: number; height: number },
  viewport: { width: number; height: number },
  align: Align,
): { top: number; left: number; side: "top" | "bottom" } {
  const roomAbove = trigger.top - GAP - EDGE;
  const roomBelow = viewport.height - trigger.bottom - GAP - EDGE;
  const side =
    popover.height <= roomAbove || (popover.height > roomBelow && roomAbove >= roomBelow)
      ? "top"
      : "bottom";
  const top = side === "top" ? trigger.top - GAP - popover.height : trigger.bottom + GAP;
  const preferred =
    align === "start"
      ? trigger.left
      : align === "end"
        ? trigger.right - popover.width
        : trigger.left + trigger.width / 2 - popover.width / 2;
  const maxLeft = Math.max(EDGE, viewport.width - EDGE - popover.width);
  return {
    top: Math.round(top),
    left: Math.round(Math.min(Math.max(preferred, EDGE), maxLeft)),
    side,
  };
}

/**
 * Click/tap information (fee explanations, voice & privacy). Never shifts the layout:
 *   • from `sm`: a small popover anchored to the trigger. It is portalled to <body> with fixed
 *     positioning, so no ancestor's overflow clip (e.g. the checkout summary card) can cut it,
 *     and it sits on --layer-popover. It flips below / shifts sideways to stay in the viewport,
 *     follows scroll and resize, and closes on outside click, Escape, a second tap, or when
 *     another InfoTip opens
 *   • phones: the shared bottom sheet (Modal), so long text is readable and nothing clips
 * The trigger is a real button with `aria-expanded`; `title`-only hover hints are not used
 * because they do nothing on touch.
 */
export function InfoTip({
  label,
  title,
  children,
  trigger,
  align = "center",
  historyKey,
  className,
  testId,
}: {
  /** Accessible name of the trigger, e.g. "About the delivery fee". */
  label: string;
  title: string;
  children: ReactNode;
  /** Visible trigger content; defaults to the info icon. */
  trigger?: ReactNode;
  align?: Align;
  historyKey: string;
  className?: string;
  testId?: string | undefined;
}) {
  const [open, setOpen] = useState<"none" | "popover" | "sheet">("none");
  const root = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLSpanElement>(null);
  /** The visible icon/label inside the 44px hit area: the popover is placed against this. */
  const anchor = useRef<HTMLSpanElement>(null);
  const [position, setPosition] = useState<CSSProperties>({ visibility: "hidden" });
  const id = useId();

  const reposition = useCallback(() => {
    const visible = anchor.current ?? button.current;
    const pop = popover.current;
    if (!visible || !pop) return;
    const { top, left, side } = placePopover(
      visible.getBoundingClientRect(),
      { width: pop.offsetWidth, height: pop.offsetHeight },
      { width: document.documentElement.clientWidth, height: window.innerHeight },
      align,
    );
    pop.dataset.side = side;
    setPosition({ top, left });
  }, [align]);

  // Measured before paint, so the popover never shows at a wrong spot or shifts the layout.
  useLayoutEffect(() => {
    if (open !== "popover") return;
    reposition();
  }, [open, reposition]);

  useEffect(() => {
    if (open !== "popover") return;
    window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: id }));
    const onOther = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== id) setOpen("none");
    };
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!root.current?.contains(target) && !popover.current?.contains(target)) setOpen("none");
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen("none");
      button.current?.focus();
    };
    let frame = 0;
    const follow = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(reposition);
    };
    window.addEventListener(OPEN_EVENT, onOther);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", follow, { capture: true, passive: true });
    window.addEventListener("resize", follow);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener(OPEN_EVENT, onOther);
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", follow, { capture: true });
      window.removeEventListener("resize", follow);
    };
  }, [open, id, reposition]);

  return (
    <span ref={root} className={cn("relative inline-flex", className)}>
      <button
        ref={button}
        type="button"
        aria-label={trigger ? undefined : label}
        aria-expanded={open !== "none"}
        aria-controls={open === "popover" ? id : undefined}
        data-testid={testId}
        onClick={() => {
          if (open !== "none") return setOpen("none");
          const phone = typeof window.matchMedia === "function" && window.matchMedia(PHONE).matches;
          if (!phone) setPosition({ visibility: "hidden" });
          setOpen(phone ? "sheet" : "popover");
        }}
        // Keyboard focus ring drawn around the visible icon/label (inner span), not the 44px hit
        // area; mouse and touch never show it (:focus-visible only).
        className="group inline-flex min-h-(--control) min-w-(--control) items-center justify-center rounded-full font-medium transition-colors outline-none hover:text-text focus-visible:outline-none"
      >
        <span
          ref={anchor}
          className="inline-flex items-center gap-1 rounded-full outline-offset-2 group-focus-visible:outline-2 group-focus-visible:outline-voice group-focus-visible:outline-solid"
        >
          {trigger ?? <Icon asset={ICONS.info} size={18} />}
        </span>
      </button>
      {open === "popover" &&
        createPortal(
          <span
            ref={popover}
            id={id}
            role="tooltip"
            style={position}
            className="fixed top-0 left-0 z-(--layer-popover) w-max max-w-[min(300px,calc(100vw-2*var(--gutter)))] motion-pop rounded-2xl border border-neutral-200 bg-white p-3.5 text-left text-sm leading-snug font-normal text-text shadow-lg"
          >
            <span className="mb-1 block font-semibold">{title}</span>
            <span className="block text-text-muted">{children}</span>
          </span>,
          document.body,
        )}
      <Modal
        open={open === "sheet"}
        onClose={() => setOpen("none")}
        historyKey={historyKey}
        title={title}
        description={children}
        actions={
          <Button variant="secondary" size="block" onClick={() => setOpen("none")}>
            Got it
          </Button>
        }
      />
    </span>
  );
}
