import { create } from "zustand";

import type { FeedbackContext } from "./feedback-config";

type Outcome = FeedbackContext["last_outcome"];

type FeedbackState = {
  open: boolean;
  /** Increases on every opening: each opening is a fresh form session. */
  session: number;
  entry: FeedbackContext["entry_point"];
  /** Coarse category of the last thing that happened (sent as a hidden field). */
  lastOutcome: Outcome;
  lastInput: FeedbackContext["input_method"];
  show: (entry: FeedbackContext["entry_point"]) => void;
  hide: () => void;
  note: (outcome: Outcome, input?: FeedbackContext["input_method"]) => void;
};

export const useFeedbackStore = create<FeedbackState>()((set) => ({
  open: false,
  session: 0,
  entry: "header",
  lastOutcome: "none",
  lastInput: "unknown",
  show: (entry) => set((s) => ({ open: true, entry, session: s.session + 1 })),
  hide: () => set({ open: false }),
  note: (lastOutcome, input) => set((s) => ({ lastOutcome, lastInput: input ?? s.lastInput })),
}));
