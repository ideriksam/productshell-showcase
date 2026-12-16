import { describe, expect, it } from "vitest";

import { RECOMMENDATION_SLIDES } from "@/features/recommendations/data";
import { interpret } from "@/services/adapters/assistant-engine";

describe("promo card utterances", () => {
  it("Sunday Sambar's utterance opens the Sunday Sambar recipe kit", () => {
    const card = RECOMMENDATION_SLIDES.flat().find((c) => c.id === "sambar")!;
    const reply = interpret(card.utterance);
    expect(JSON.stringify(reply)).toMatch(/Sunday Sambar/);
    expect(reply.kind).toBe("recipe");
  });

  it("every promo utterance produces a non-empty reply", () => {
    for (const card of RECOMMENDATION_SLIDES.flat()) {
      expect(interpret(card.utterance).kind, card.id).not.toBe("no-match");
    }
  });
});
