/**
 * Embedded feedback (Tally Free, the only feedback store). Configured at build time:
 *   NEXT_PUBLIC_FEEDBACK_ENABLED=true
 *   NEXT_PUBLIC_TALLY_FORM_ID=<the published form's id>
 * Without both, no feedback entry is shown and nothing is loaded from Tally.
 */

export const TALLY_ORIGIN = "https://tally.so";

export function tallyFormId(): string | null {
  if (process.env.NEXT_PUBLIC_FEEDBACK_ENABLED !== "true") return null;
  const id = process.env.NEXT_PUBLIC_TALLY_FORM_ID?.trim() ?? "";
  return /^[A-Za-z0-9]{3,16}$/.test(id) ? id : null;
}

export const feedbackEnabled = () => tallyFormId() !== null;

/**
 * The only facts sent with feedback, as Tally hidden fields (URL query parameters). Coarse
 * categories only: no conversation text, transcript, address, location, order id, analytics id
 * or key. The form must define hidden fields with these names to store them.
 */
export type FeedbackContext = {
  entry_point: "header" | "order-success" | "no-match" | "transcript-review";
  device: "mobile" | "tablet" | "desktop";
  app_version: string;
  environment: string;
  input_method: "voice" | "text" | "unknown";
  ui_language: string;
  last_outcome: "none" | "success" | "clarification" | "no-match" | "review" | "order-completed";
};

/**
 * Tally's documented embed options: left aligned, no duplicate title, transparent, form events
 * posted to this page. No dynamicHeight: that needs Tally's script in this page.
 */
export function embedUrl(formId: string, context: FeedbackContext): string {
  const params = new URLSearchParams({
    alignLeft: "1",
    hideTitle: "1",
    transparentBackground: "1",
    formEventsForwarding: "1",
  });
  for (const [key, value] of Object.entries(context)) params.set(key, value);
  return `${TALLY_ORIGIN}/embed/${encodeURIComponent(formId)}?${params.toString()}`;
}

/** The published form, for opening outside the app when the embed can't load. */
export const publicFormUrl = (formId: string) => `${TALLY_ORIGIN}/r/${encodeURIComponent(formId)}`;

type TallyMessage = { event: string; formId: string | null };

/**
 * Reads a postMessage from the embedded form. Accepted only when it comes from tally.so, from our
 * own iframe, names a Tally event and carries the expected form id. Answers in the payload
 * (`fields`) are never read.
 */
export function readTallyMessage(
  event: Pick<MessageEvent, "origin" | "data" | "source">,
  frame: Window | null | undefined,
  formId: string,
): TallyMessage | null {
  if (event.origin !== TALLY_ORIGIN) return null;
  if (!frame || event.source !== frame) return null;
  if (typeof event.data !== "string" || !event.data.includes("Tally.")) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(event.data);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const { event: name, payload } = parsed as { event?: unknown; payload?: unknown };
  if (typeof name !== "string" || !name.startsWith("Tally.")) return null;
  const payloadFormId =
    payload &&
    typeof payload === "object" &&
    typeof (payload as { formId?: unknown }).formId === "string"
      ? (payload as { formId: string }).formId
      : null;
  if (payloadFormId !== formId) return null;
  return { event: name, formId: payloadFormId };
}
