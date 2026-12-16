// SHOWCASE SUBSTITUTION (see SNAPSHOT.md): the production Tally form id is replaced by "demo01".
import { afterEach, describe, expect, it, vi } from "vitest";

import { embedUrl, readTallyMessage, tallyFormId } from "@/features/feedback/feedback-config";
import { analytics } from "@/services/analytics";
import { ALLOWED_PROPERTIES, sanitize, stripUrl } from "@/services/analytics/events";
import { intentCategory, resultCount } from "@/services/analytics/shopping";
import { services } from "@/services";

const frame = {} as Window;
const msg = (data: unknown, origin = "https://tally.so", source: unknown = frame) =>
  ({ data, origin, source }) as Pick<MessageEvent, "origin" | "data" | "source">;
const tally = (event: string, payload: object) => JSON.stringify({ event, payload });

describe("Tally form events", () => {
  it("accepts the documented submission event from tally.so, our iframe, our form", () => {
    expect(
      readTallyMessage(
        msg(tally("Tally.FormSubmitted", { formId: "demo01", fields: [{ answer: "x" }] })),
        frame,
        "demo01",
      ),
    ).toEqual({ event: "Tally.FormSubmitted", formId: "demo01" }); // answers are not returned
  });

  it.each([
    [
      "another origin",
      msg(tally("Tally.FormSubmitted", { formId: "demo01" }), "https://evil.example"),
    ],
    ["another window", msg(tally("Tally.FormSubmitted", { formId: "demo01" }), undefined, {})],
    ["another form", msg(tally("Tally.FormSubmitted", { formId: "zzzzzz" }))],
    [
      "an object, not Tally's string",
      msg({ event: "Tally.FormSubmitted", payload: { formId: "demo01" } }),
    ],
    ["malformed JSON", msg("Tally.FormSubmitted{")],
    ["a non-Tally event", msg(JSON.stringify({ event: "submit", payload: { formId: "demo01" } }))],
  ])("rejects %s", (_label, event) => {
    expect(readTallyMessage(event, frame, "demo01")).toBeNull();
  });

  it("embed URL uses the documented options and only the approved hidden fields", () => {
    const url = new URL(
      embedUrl("demo01", {
        entry_point: "header",
        device: "mobile",
        app_version: "0.1.0",
        environment: "development",
        input_method: "voice",
        ui_language: "ta",
        last_outcome: "no-match",
      }),
    );
    expect(url.origin + url.pathname).toBe("https://tally.so/embed/demo01");
    expect([...url.searchParams.keys()].sort()).toEqual(
      [
        "alignLeft",
        "hideTitle",
        "transparentBackground",
        "formEventsForwarding",
        "entry_point",
        "device",
        "app_version",
        "environment",
        "input_method",
        "ui_language",
        "last_outcome",
      ].sort(),
    );
  });

  describe("configuration", () => {
    afterEach(() => vi.unstubAllEnvs());
    it("is off unless enabled with a valid form id", () => {
      vi.stubEnv("NEXT_PUBLIC_FEEDBACK_ENABLED", "false");
      vi.stubEnv("NEXT_PUBLIC_TALLY_FORM_ID", "demo01");
      expect(tallyFormId()).toBeNull();
      vi.stubEnv("NEXT_PUBLIC_FEEDBACK_ENABLED", "true");
      expect(tallyFormId()).toBe("demo01");
      vi.stubEnv("NEXT_PUBLIC_TALLY_FORM_ID", "../evil?x=1");
      expect(tallyFormId()).toBeNull();
    });
  });
});

describe("analytics privacy", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("is unavailable in tests even when configured (no capture in automated runs)", () => {
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_ENABLED", "true");
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN", "phc_test");
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_HOST", "https://us.i.posthog.com");
    expect(analytics.available()).toBe(false);
  });

  it("is off by default (no env)", () => {
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_ENABLED", "");
    expect(analytics.available()).toBe(false);
    expect(analytics.getConsent()).toBe("unset");
  });

  it("drops unknown keys, free text and number sequences", () => {
    expect(
      sanitize({
        intent_category: "breakfast",
        transcript: "naalaiku breakfast ku enna venum",
        query: "breakfast",
        address: "Demo flat 4B",
        result_count: 8,
        model: "whisper-large-v3",
        surface: "call me on 9876543210",
        product_id: "prd-rff-seer-steaks",
      }),
    ).toEqual({
      intent_category: "breakfast",
      result_count: 8,
      model: "whisper-large-v3",
      product_id: "prd-rff-seer-steaks",
    });
  });

  it("never allows a property that could hold text, prompts or personal data", () => {
    for (const key of ALLOWED_PROPERTIES)
      expect(key).not.toMatch(
        /(^|_)(text|transcript|prompt|completion|query|address|phone|email|answer)(_|$)|(customer|full|user|first|last)_name|coord|latitude|longitude|order_id|^\$ai_input$|^\$ai_output_choices$/,
      );
  });

  it("strips query strings and fragments from URLs", () => {
    expect(stripUrl("http://192.168.1.5:4370/checkout?phone=1#x")).toBe(
      "http://192.168.1.5:4370/checkout",
    );
  });

  it("classifies replies without reading what was said", () => {
    const reply = services.assistant.interpret("breakfast", {});
    expect(intentCategory({ reply, intentAction: undefined })).toBe("meal-planning");
    expect(resultCount(reply)).toBeGreaterThan(1);
    const budget = services.assistant.interpret("I only have 300 rupees", {});
    expect(intentCategory({ reply: budget, intentAction: "discover" })).toBe("clarification");
    const fix = services.assistant.interpret("remove milk", {});
    expect(intentCategory({ reply: fix, intentAction: "remove" })).toBe("correction");
  });
});
