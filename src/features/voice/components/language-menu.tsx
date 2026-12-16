"use client";

import { useEffect, useId, useRef, useState } from "react";

import { cn } from "@/lib/cn";

import type { SpeechLanguage as VoiceLanguage } from "@/services/adapters/browser-speech";

const OPTIONS: { value: VoiceLanguage; label: string }[] = [
  // Default: the transcriber detects English, Tamil and Tamil-English mixed speech itself.
  { value: "auto", label: "Auto-detect" },
  { value: "en-IN", label: "English (India)" },
  { value: "ta-IN", label: "தமிழ் (Tamil)" },
  { value: "ml-IN", label: "മലയാളം (Malayalam)" },
];

/** Space the menu needs (4 options × 44px + padding). */
const MENU_HEIGHT = 192;

/**
 * Speech-language picker anchored to its trigger.
 *
 * Replaces a native <select>: its option list is drawn by the browser outside the page and, on
 * phones and device-emulated previews, can appear detached from the control (positioned by screen
 * coordinates, over the hero). This listbox is absolutely positioned inside the trigger's own
 * wrapper, so it moves with the trigger on scroll. It opens above or below depending on the room
 * in the *visual* viewport (browser chrome and keyboard), aligns to the edge with room, closes on
 * outside tap / Escape / selection, and supports arrow keys.
 */
export function LanguageMenu({
  value,
  onChange,
  disabled,
}: {
  value: VoiceLanguage;
  onChange: (value: VoiceLanguage) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<{ side: "top" | "bottom"; align: "start" | "end" }>({
    side: "top",
    align: "start",
  });
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const current = OPTIONS.find((o) => o.value === value) ?? OPTIONS[0]!;

  const openMenu = () => {
    const rect = trigger.current?.getBoundingClientRect();
    if (rect) {
      const vv = window.visualViewport;
      const top = vv?.offsetTop ?? 0;
      const bottom = top + (vv?.height ?? window.innerHeight);
      const width = vv?.width ?? window.innerWidth;
      const below = bottom - rect.bottom;
      const above = rect.top - top;
      setPlace({
        side: below >= MENU_HEIGHT || below > above ? "bottom" : "top",
        align: rect.left + 200 > width ? "end" : "start",
      });
    }
    setActive(
      Math.max(
        0,
        OPTIONS.findIndex((o) => o.value === value),
      ),
    );
    setOpen(true);
  };

  const choose = (next: VoiceLanguage) => {
    onChange(next);
    setOpen(false);
    trigger.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    list.current?.focus();
    const onDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  return (
    <div ref={root} className="relative" data-testid="language-menu">
      <button
        ref={trigger}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={`Voice language: ${current.label}`}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            openMenu();
          }
        }}
        className="flex min-h-(--control) items-center gap-1 rounded-lg px-1.5 font-medium text-text-disclaimer transition-colors hover:text-text disabled:opacity-50"
      >
        {current.label}
        <svg
          aria-hidden
          viewBox="0 0 16 16"
          className={cn("size-3.5 transition-transform duration-150", open && "rotate-180")}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M4 6l4 4 4-4" />
        </svg>
      </button>
      {open && !disabled && (
        <ul
          ref={list}
          id={id}
          role="listbox"
          aria-label="Voice language"
          tabIndex={-1}
          aria-activedescendant={`${id}-${active}`}
          data-side={place.side}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              setOpen(false);
              trigger.current?.focus();
            } else if (event.key === "ArrowDown") {
              event.preventDefault();
              setActive((i) => (i + 1) % OPTIONS.length);
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setActive((i) => (i - 1 + OPTIONS.length) % OPTIONS.length);
            } else if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              choose(OPTIONS[active]!.value);
            } else if (event.key === "Tab") {
              setOpen(false);
            }
          }}
          className={cn(
            "absolute z-(--layer-popover) w-max min-w-44 motion-pop rounded-2xl border border-neutral-200 bg-white p-1 text-sm text-text shadow-lg outline-none",
            place.side === "top" ? "bottom-full mb-1" : "top-full mt-1",
            place.align === "start" ? "left-0" : "right-0",
          )}
        >
          {OPTIONS.map((option, i) => (
            <li
              key={option.value}
              id={`${id}-${i}`}
              role="option"
              aria-selected={option.value === value}
              onClick={() => choose(option.value)}
              onPointerMove={() => setActive(i)}
              className={cn(
                "flex min-h-(--control) cursor-pointer items-center justify-between gap-3 rounded-xl px-3",
                i === active && "bg-neutral-100",
                option.value === value && "font-semibold",
              )}
            >
              {option.label}
              {option.value === value && (
                <svg
                  aria-hidden
                  viewBox="0 0 16 16"
                  className="size-4 text-brand"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M3.5 8.5l3 3 6-7" />
                </svg>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
