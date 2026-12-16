// SHOWCASE SUBSTITUTION (see SNAPSHOT.md): the production "empty-cart asset" block, which checks
// a production image with sharp, is removed together with its imports. Everything else is unchanged.
import { POST } from "@/app/api/intent/route";
import { interpret } from "@/services/adapters/assistant-engine";
import * as catalog from "@/services/adapters/catalog";
import { extractIntent, GROQ_URL } from "@/services/adapters/groq-intent";
import { interpretUtterance } from "@/services/adapters/intelligence";
import type { AssistantReply } from "@/services/contracts/assistant";
import { toCanonicalUtterance, type LlmIntent } from "@/services/contracts/intent";
import { itWithPackages, splitByPackages } from "./helpers/catalog-packages";

const ENV = { LLM_INTENT_ENABLED: "true", GROQ_API_KEY: "test-key-not-real" };
const REQ = { text: "rendu packet thayir", context: { cart: [], lastReplyKind: null } };

const intent = (over: Partial<LlmIntent> = {}): LlmIntent => ({
  action: "add",
  items: [{ name: "curd", count: 2, amount: null, unit: null }],
  dish: null,
  servings: null,
  quantity: null,
  target: null,
  objective: null,
  preferences: [],
  budget_rupees: null,
  budget_includes_fees: false,
  ...over,
});

const groqOk = (content: unknown) =>
  vi.fn(async () =>
    Response.json({ choices: [{ message: { content: JSON.stringify(content) } }] }),
  ) as unknown as typeof fetch;

/** A fetch that only settles when aborted, like a hung upstream. */
const hanging = vi.fn(
  (_url: unknown, init?: RequestInit) =>
    new Promise<Response>((_, reject) => {
      init?.signal?.addEventListener("abort", () =>
        reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
      );
    }),
) as unknown as typeof fetch;

const productIds = (reply: AssistantReply) =>
  reply.kind === "search" ? reply.offers.map((o) => o.productId) : [];

describe("Groq intent extraction (server adapter)", () => {
  it("extracts a structured intent and sends a strict JSON-schema request", async () => {
    const fetchImpl = groqOk(intent());
    const result = await extractIntent(REQ, ENV, fetchImpl);
    expect(result).toMatchObject({
      ok: true,
      intent: intent(),
      canonical: "2 curd",
      model: "openai/gpt-oss-20b",
    });
    // Observability facts only: model, timing, status, reported token counts; no text.
    expect(Object.keys((result as { meta: object }).meta).sort()).toEqual(
      ["httpStatus", "inputTokens", "latencyMs", "model", "outputTokens"].sort(),
    );
    const [url, init] = vi.mocked(fetchImpl).mock.calls[0]!;
    expect(url).toBe(GROQ_URL);
    expect((init!.headers as Record<string, string>).Authorization).toBe(
      "Bearer test-key-not-real",
    );
    const body = JSON.parse(init!.body as string);
    expect(body.model).toBe("openai/gpt-oss-20b");
    expect(body.response_format.type).toBe("json_schema");
    expect(body.response_format.json_schema.strict).toBe(true);
    expect(vi.mocked(fetchImpl)).toHaveBeenCalledTimes(1); // no retries
  });

  it("does not call Groq when the API key is missing or the feature is off", async () => {
    const fetchImpl = groqOk(intent());
    expect(await extractIntent(REQ, { LLM_INTENT_ENABLED: "true" }, fetchImpl)).toMatchObject({
      ok: false,
      reason: "missing-key",
    });
    expect(
      await extractIntent(REQ, { LLM_INTENT_ENABLED: "true", GROQ_API_KEY: "  " }, fetchImpl),
    ).toMatchObject({ ok: false, reason: "missing-key" });
    expect(await extractIntent(REQ, { GROQ_API_KEY: "k" }, fetchImpl)).toMatchObject({
      ok: false,
      reason: "disabled",
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("times out once, without retrying", async () => {
    vi.mocked(hanging).mockClear();
    const result = await extractIntent(REQ, ENV, hanging, 30);
    expect(result).toMatchObject({ ok: false, reason: "timeout" });
    expect(hanging).toHaveBeenCalledTimes(1);
  });

  it("maps rate limiting, upstream errors, network errors and invalid output", async () => {
    const status = (s: number) => vi.fn(async () => new Response("{}", { status: s }));
    expect(await extractIntent(REQ, ENV, status(429) as never)).toMatchObject({
      ok: false,
      reason: "rate-limited",
    });
    expect(await extractIntent(REQ, ENV, status(500) as never)).toMatchObject({
      ok: false,
      reason: "upstream-error",
    });
    const offline = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    expect(await extractIntent(REQ, ENV, offline as never)).toMatchObject({
      ok: false,
      reason: "network-error",
    });
    // Schema violations (unknown action, wrong types) and prose instead of JSON.
    for (const bad of [
      { ...intent(), action: "buy" },
      { ...intent(), items: "curd" },
    ]) {
      expect(await extractIntent(REQ, ENV, groqOk(bad))).toMatchObject({
        ok: false,
        reason: "invalid-output",
      });
    }
    const prose = vi.fn(async () =>
      Response.json({ choices: [{ message: { content: "Sure! Here is curd." } }] }),
    );
    expect(await extractIntent(REQ, ENV, prose as never)).toMatchObject({
      ok: false,
      reason: "invalid-output",
    });
  });
});

describe("POST /api/intent", () => {
  it("rejects malformed bodies and falls back (missing key) without exposing config", async () => {
    vi.stubEnv("LLM_INTENT_ENABLED", "true");
    vi.stubEnv("GROQ_API_KEY", "");
    const headers = { origin: "http://x", "content-type": "application/json" };
    const bad = await POST(
      new Request("http://x/api/intent", { method: "POST", headers, body: "{" }),
    );
    expect(bad.status).toBe(400);
    const res = await POST(
      new Request("http://x/api/intent", { method: "POST", headers, body: JSON.stringify(REQ) }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: false, reason: "missing-key" });
    vi.unstubAllEnvs();
  });
});

describe("intelligence pipeline (voice + text)", () => {
  const routeReturning = (body: unknown) =>
    vi.fn(async () => Response.json(body)) as unknown as typeof fetch;

  it("uses the LLM reading, resolved against the catalogue", async () => {
    const fetchImpl = routeReturning({
      ok: true,
      intent: intent(),
      canonical: "2 curd",
      model: "m",
    });
    const result = await interpretUtterance("rendu packet thayir", {}, interpret, {
      enabled: true,
      fetchImpl,
    });
    expect(result.source).toBe("llm");
    expect(result.reply.kind).toBe("search");
    const ids = productIds(result.reply);
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) expect(catalog.findProduct(id)).toBeDefined();
  });

  it.each([
    ["missing key", { ok: false, reason: "missing-key" }],
    ["rate limit", { ok: false, reason: "rate-limited" }],
    [
      "no canonical",
      { ok: true, intent: intent({ action: "unclear", items: [] }), canonical: null, model: "m" },
    ],
  ])("falls back to the deterministic engine on %s", async (_label, body) => {
    const det = vi.fn(interpret);
    const result = await interpretUtterance("2 packets of milk", {}, det, {
      enabled: true,
      fetchImpl: routeReturning(body),
    });
    expect(result.source).toBe("deterministic");
    expect(det).toHaveBeenCalledWith("2 packets of milk", {});
    expect(result.reply).toEqual(interpret("2 packets of milk", {}));
  });

  it("falls back on a client timeout and when the route is unreachable", async () => {
    const t = await interpretUtterance("2 packets of milk", {}, interpret, {
      enabled: true,
      fetchImpl: hanging,
      timeoutMs: 30,
    });
    expect(t).toMatchObject({ source: "deterministic", reason: "timeout" });
    const offline = vi.fn(async () => {
      throw new TypeError("offline");
    }) as unknown as typeof fetch;
    const n = await interpretUtterance("2 packets of milk", {}, interpret, {
      enabled: true,
      fetchImpl: offline,
    });
    expect(n).toMatchObject({ source: "deterministic", reason: "network-error" });
  });

  it("skips the network entirely when disabled", async () => {
    const fetchImpl = routeReturning({});
    const r = await interpretUtterance("milk", {}, interpret, { enabled: false, fetchImpl });
    expect(r.source).toBe("deterministic");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("never invents products: an unknown LLM item stays unmatched, and the original words win", async () => {
    const fake = intent({
      items: [{ name: "zorblax caviar", count: 1, amount: null, unit: null }],
    });
    const fetchImpl = routeReturning({
      ok: true,
      intent: fake,
      canonical: toCanonicalUtterance(fake),
      model: "m",
    });
    const result = await interpretUtterance("2 packets of milk", {}, interpret, {
      enabled: true,
      fetchImpl,
    });
    expect(result).toMatchObject({ source: "deterministic", reason: "weaker-match" });
    for (const id of productIds(result.reply)) expect(catalog.findProduct(id)).toBeDefined();
    expect(interpret("zorblax caviar", {}).kind).toBe("no-match");
  });

  // Regressions seen with live Groq output: a rewrite that drops the brand, and a rewrite that
  // names a different product, must not replace a confident lookup of the shopper's own words.
  const [REWRITES, REWRITES_WITH_PACKAGES] = splitByPackages(
    [
      ["add one litre amul milk", "1 litre milk", "drops a brand (widens the match)"],
      ["godhumai maavu", "besan", "names a different product (contradicts the match)"],
    ] as const,
    ["godhumai maavu"],
  );
  const ownWordsWin = async (said: string, rewrite: string) => {
    const fetchImpl = routeReturning({
      ok: true,
      intent: intent(),
      canonical: rewrite,
      model: "m",
    });
    const result = await interpretUtterance(said, {}, interpret, { enabled: true, fetchImpl });
    expect(result).toMatchObject({ source: "deterministic", reason: "weaker-match" });
    expect(result.reply).toEqual(interpret(said, {}));
  };
  it.each(REWRITES)("%s: the rewrite %s → the shopper's own words win", ownWordsWin);
  itWithPackages.each(REWRITES_WITH_PACKAGES)(
    "%s: the rewrite %s → the shopper's own words win",
    ownWordsWin,
  );

  it("a rewrite that agrees with or narrows the shopper's match is still used", async () => {
    // "milk" alone lists every milk; the LLM's "amul milk" narrows it, so the LLM reply stands.
    const fetchImpl = routeReturning({
      ok: true,
      intent: intent(),
      canonical: "amul milk",
      model: "m",
    });
    const result = await interpretUtterance("paal", {}, interpret, { enabled: true, fetchImpl });
    expect(result.source).toBe("llm");
  });
});

describe("canonical utterances", () => {
  it.each<[Partial<LlmIntent>, string | null]>([
    [{ items: [{ name: "ghee", count: 2, amount: 500, unit: "g" }] }, "2 packets 500g ghee"],
    [{ items: [{ name: "toor dal", count: null, amount: 1, unit: "kg" }] }, "1kg toor dal"],
    [{ action: "recipe", items: [], dish: "sambar", servings: 4 }, "make sambar for 4 people"],
    [{ action: "remove", items: [], target: "milk" }, "remove milk"],
    [{ action: "set_quantity", items: [], quantity: 3 }, "make it 3"],
    [{ action: "not_grocery", items: [] }, null],
    // Markup or instructions in a name are reduced to plain words.
    [{ items: [{ name: "<b>rice</b>;", count: 1, amount: null, unit: null }] }, "1 b rice b"],
  ])("%j → %s", (over, expected) => {
    expect(toCanonicalUtterance(intent(over))).toBe(expected);
  });

  itWithPackages("canonical recipe and follow-up forms resolve in the deterministic engine", () => {
    expect(interpret("make sambar for 4 people", {}).kind).toBe("recipe");
    expect(productIds(interpret("2 packets 500g ghee", {}))).toContain("prd-ghee");
  });
});
