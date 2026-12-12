import { describe, expect, it, vi } from "vitest";
import { deliverEvent, sanitizeEvent, type AgentEvent } from "./dispatch.js";
import { memorySeenStore, receiveEvent } from "./receiver.js";
import { normalizeWebhookUrl, signBody, signatureHeader, verifySignature, SIGNATURE_HEADER, TIMESTAMP_HEADER } from "./signing.js";

const secret = "test-secret-0123456789abcdef";
const config = { url: "https://agents.example.test/hooks/delivery", secret };
const now = new Date("2026-01-15T17:00:00Z");
const nowSec = String(Math.floor(now.getTime() / 1000));
const event: AgentEvent = {
  eventType: "STATUS_CHANGED",
  idempotencyKey: "evt_01",
  ticketRef: "ACME-104",
  actor: { id: "user_ana", isBot: false },
  fromStatus: "FOR_REVIEW",
  toStatus: "REWORK_REQUIRED",
  ticketTitle: "Fix CSV export",
};
const noSleep = async () => {};

describe("signing", () => {
  it("verifies its own signature and rejects tampering", () => {
    const body = "{\"a\":1}";
    const sig = signatureHeader(signBody(body, nowSec, secret));
    expect(verifySignature({ body, timestamp: nowSec, signatureHeader: sig, secret, nowMs: now.getTime() })).toBe(true);
    expect(verifySignature({ body: "{\"a\":2}", timestamp: nowSec, signatureHeader: sig, secret, nowMs: now.getTime() })).toBe(false);
    expect(verifySignature({ body, timestamp: nowSec, signatureHeader: "sha256=abcd", secret, nowMs: now.getTime() })).toBe(false);
  });

  it("rejects a replayed body outside the skew window", () => {
    const body = "{}";
    const sig = signatureHeader(signBody(body, nowSec, secret));
    expect(verifySignature({ body, timestamp: nowSec, signatureHeader: sig, secret, nowMs: now.getTime() + 301_000 })).toBe(false);
  });

  it("only accepts https (or loopback http outside production)", () => {
    expect(normalizeWebhookUrl("https://agents.example.test/hook/", true)).toBe("https://agents.example.test/hook");
    expect(normalizeWebhookUrl("http://agents.example.test/hook", false)).toBeNull();
    expect(normalizeWebhookUrl("http://localhost:4000/hook", false)).toBe("http://localhost:4000/hook");
    expect(normalizeWebhookUrl("http://localhost:4000/hook", true)).toBeNull();
    expect(normalizeWebhookUrl("https://user:pw@agents.example.test", true)).toBeNull();
  });
});

describe("delivery", () => {
  it("does not touch the network without a usable secret", async () => {
    const fetchImpl = vi.fn();
    expect(await deliverEvent(event, { url: config.url, secret: "short" }, { fetchImpl })).toEqual({ routed: false });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("retries transient failures, then succeeds", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(new Response("", { status: 503 }))
      .mockRejectedValueOnce(new Error("socket hang up"))
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    const sleep = vi.fn(async (_ms: number) => {});
    const res = await deliverEvent(event, config, { fetchImpl, sleep, now: () => now });
    expect(res).toEqual({ routed: true, ok: true, attempts: 3 });
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([250, 1000]);
  });

  it("does not retry a non-retryable 4xx", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response("nope", { status: 400 }));
    const res = await deliverEvent(event, config, { fetchImpl, sleep: noSleep });
    expect(res).toEqual({ routed: true, ok: false, attempts: 1, error: "HTTP 400" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("treats redirects as failures and never leaks the secret", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(null, { status: 302 }));
    const res = await deliverEvent(event, config, { fetchImpl, sleep: noSleep });
    expect(res).toMatchObject({ ok: false, attempts: 3, error: "HTTP 302" });
    expect(JSON.stringify(res)).not.toContain(secret);
  });

  it("scrubs control characters and redacts the secret from untrusted text", () => {
    const dirty = sanitizeEvent({ ...event, ticketTitle: "Title\u0007 with " + secret }, secret);
    expect(dirty.ticketTitle).toBe("Title with [redacted]");
  });
});

describe("receiver", () => {
  const signed = (e: AgentEvent) => {
    const rawBody = JSON.stringify(e);
    return { rawBody, headers: { [TIMESTAMP_HEADER]: nowSec, [SIGNATURE_HEADER]: signatureHeader(signBody(rawBody, nowSec, secret)) } };
  };

  it("end to end: a delivered event is accepted once, then de-duplicated", async () => {
    const store = memorySeenStore();
    const outcomes: string[] = [];
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const h = init!.headers as Record<string, string>;
      const r = receiveEvent({ rawBody: String(init!.body), headers: h, secret, selfActorId: "bot_runner", store, nowMs: now.getTime() });
      outcomes.push(r.action);
      return new Response("", { status: r.status });
    });
    await deliverEvent(event, config, { fetchImpl, now: () => now });
    await deliverEvent(event, config, { fetchImpl, now: () => now });
    expect(outcomes).toEqual(["accepted", "duplicate"]);
  });

  it("ignores events the runner itself caused", () => {
    const self = { ...event, idempotencyKey: "evt_02", actor: { id: "bot_runner", isBot: true } };
    const r = receiveEvent({ ...signed(self), secret, selfActorId: "bot_runner", store: memorySeenStore(), nowMs: now.getTime() });
    expect(r.action).toBe("ignored_self");
  });

  it("rejects unsigned requests", () => {
    const r = receiveEvent({ rawBody: JSON.stringify(event), headers: {}, secret, selfActorId: "bot_runner", store: memorySeenStore(), nowMs: now.getTime() });
    expect(r.status).toBe(401);
  });
});
