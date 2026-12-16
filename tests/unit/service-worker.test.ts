// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";

import { describe, expect, it, vi } from "vitest";

/**
 * Runs public/sw.js in a VM with fake service-worker globals and checks the routing contract:
 * what is never handled, which strategy each request gets, and build-versioned caches.
 */
const SOURCE = readFileSync(path.resolve(__dirname, "../../public/sw.js"), "utf8");
const ORIGIN = "https://productshell.test";

type Handler = (event: Record<string, unknown>) => void;

function load(build = "abc123") {
  const handlers: Record<string, Handler> = {};
  const stores = new Map<string, Map<string, Response>>();
  const deleted: string[] = [];
  const caches = {
    open: async (name: string) => {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name)!;
      return {
        addAll: async (urls: string[]) => urls.forEach((u) => store.set(u, new Response(u))),
        put: async (req: Request, res: Response) => store.set(new URL(req.url).pathname, res),
      };
    },
    match: async (req: Request | string) => {
      const key = typeof req === "string" ? req : new URL(req.url).pathname;
      for (const store of stores.values()) if (store.has(key)) return store.get(key);
      return undefined;
    },
    keys: async () => [...stores.keys(), "productshell-old", "other-app"],
    delete: async (name: string) => {
      deleted.push(name);
      return stores.delete(name);
    },
  };
  const fetchMock = vi.fn(async (req: Request) => new Response(`net:${req.url}`, { status: 200 }));
  const self = {
    location: new URL(`${ORIGIN}/sw.js?v=${build}`),
    addEventListener: (type: string, fn: Handler) => (handlers[type] = fn),
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn(async () => undefined) },
  };
  vm.runInNewContext(SOURCE, {
    self,
    caches,
    fetch: fetchMock,
    URL,
    Response,
    Promise,
  });

  const dispatch = (url: string, init: { method?: string; mode?: string } = {}) => {
    const request = new Request(new URL(url, ORIGIN), { method: init.method ?? "GET" });
    Object.defineProperty(request, "mode", { value: init.mode ?? "cors" });
    let responded: Promise<Response> | undefined;
    handlers.fetch!({
      request,
      respondWith: (p: Promise<Response>) => (responded = p),
    });
    return responded;
  };
  const lifecycle = async (type: "install" | "activate") => {
    let wait: Promise<unknown> = Promise.resolve();
    handlers[type]!({ waitUntil: (p: Promise<unknown>) => (wait = p) });
    await wait;
  };
  return { dispatch, lifecycle, stores, deleted, fetchMock };
}

describe("service worker routing", () => {
  it("never handles API calls, mutations, cross-origin or transactional checkout routes", () => {
    const sw = load();
    expect(sw.dispatch("/api/orders")).toBeUndefined();
    expect(sw.dispatch("/api/anything", { mode: "navigate" })).toBeUndefined();
    expect(sw.dispatch("/checkout", { method: "POST" })).toBeUndefined();
    expect(sw.dispatch("/checkout", { mode: "navigate" })).toBeUndefined();
    expect(sw.dispatch("/checkout?step=1", { mode: "navigate" })).toBeUndefined();
    expect(sw.dispatch("/api", { mode: "navigate" })).toBeUndefined();
    expect(sw.dispatch("/dev/inspector", { mode: "navigate" })).toBeUndefined();
    expect(sw.dispatch("https://www.google.com/speech-api/v2")).toBeUndefined();
    expect(sw.dispatch("/checkout/success", { mode: "navigate" })).toBeUndefined();
    expect(sw.dispatch("/checkout/summary", { mode: "navigate" })).toBeUndefined();
  });

  it("serves navigations network-first and falls back to the cached shell offline", async () => {
    const sw = load();
    await sw.lifecycle("install");
    // Checkout is never part of the installed shell.
    expect(await sw.stores.get("productshell-abc123")!.has("/checkout")).toBe(false);
    const online = await sw.dispatch("/about", { mode: "navigate" })!;
    expect(await online.text()).toBe(`net:${ORIGIN}/about`);
    // Pages that are not transactional but share a prefix still work offline.
    expect(sw.dispatch("/checkouts-guide", { mode: "navigate" })).toBeDefined();

    sw.fetchMock.mockRejectedValueOnce(new TypeError("offline"));
    const offline = await sw.dispatch("/?view=conversation", { mode: "navigate" })!;
    expect(await offline.text()).toBe("/");
  });

  it("never stores a response marked no-store or private", async () => {
    const sw = load();
    sw.fetchMock.mockResolvedValueOnce(
      new Response("personal", { headers: { "Cache-Control": "private, no-store" } }),
    );
    await sw.dispatch("/about", { mode: "navigate" });
    sw.fetchMock.mockResolvedValueOnce(new Response("public"));
    await sw.dispatch("/images/a.webp");
    await new Promise((r) => setTimeout(r, 0));
    const cached = [...sw.stores.values()].flatMap((store) => [...store.keys()]);
    expect(cached).toContain("/images/a.webp");
    expect(cached).not.toContain("/about");
  });

  it("uses stale-while-revalidate for product imagery", async () => {
    const sw = load();
    const first = await sw.dispatch("/catalog/expansion/x.webp")!;
    expect(await first.text()).toContain("net:");
    await new Promise((r) => setTimeout(r, 0));
    sw.fetchMock.mockClear();
    const second = await sw.dispatch("/catalog/expansion/x.webp")!;
    expect(second).toBeDefined();
    // Served from cache, but revalidated in the background.
    expect(sw.fetchMock).toHaveBeenCalledTimes(1);
  });

  it("names the cache after the build and deletes older builds' caches only", async () => {
    const sw = load("build42");
    await sw.lifecycle("install");
    expect([...sw.stores.keys()]).toEqual(["productshell-build42"]);
    await sw.lifecycle("activate");
    expect(sw.deleted).toEqual(["productshell-old"]);
  });
});
