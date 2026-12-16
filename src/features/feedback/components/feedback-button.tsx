"use client";

import { useSyncExternalStore } from "react";

import { cn } from "@/lib/cn";

import { feedbackEnabled, type FeedbackContext } from "../feedback-config";
import { useFeedbackStore } from "../feedback-store";

const subscribe = () => () => {};

/** A quiet "Give feedback" link that opens the shared feedback sheet; absent when not configured. */
export function FeedbackButton({
  entry,
  label = "Give feedback",
  disabled = false,
  className,
}: {
  entry: FeedbackContext["entry_point"];
  label?: string;
  disabled?: boolean;
  className?: string;
}) {
  const show = useFeedbackStore((s) => s.show);
  // Rendered after hydration only, so server and client markup match.
  const enabled = useSyncExternalStore(subscribe, feedbackEnabled, () => false);
  if (!enabled) return null;
  return (
    <button
      type="button"
      data-testid={`feedback-entry-${entry}`}
      disabled={disabled}
      onClick={() => show(entry)}
      className={cn(
        "inline-flex min-h-6 items-center underline-offset-2 hover:underline disabled:opacity-50",
        className,
      )}
    >
      {label}
    </button>
  );
}
