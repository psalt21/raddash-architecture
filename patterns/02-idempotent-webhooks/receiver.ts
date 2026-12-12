/**
 * The agent-runner side of the contract: verify, de-duplicate, and refuse
 * self-triggered loops before any work starts.
 */
import { verifySignature, SIGNATURE_HEADER, TIMESTAMP_HEADER } from "./signing.js";
import type { AgentEvent } from "./dispatch.js";

export interface SeenStore {
  /** Atomically records the key. Returns false when it was already present. */
  add(key: string): boolean;
}

/** In-memory store with a TTL; production uses a unique index on the key. */
export function memorySeenStore(ttlMs = 24 * 60 * 60 * 1000, now: () => number = Date.now): SeenStore {
  const seen = new Map<string, number>();
  return {
    add(key) {
      const t = now();
      for (const [k, at] of seen) if (t - at > ttlMs) seen.delete(k);
      if (seen.has(key)) return false;
      seen.set(key, t);
      return true;
    },
  };
}

export type ReceiveOutcome =
  | { status: 401; action: "rejected"; reason: "bad signature" }
  | { status: 400; action: "rejected"; reason: "malformed body" }
  | { status: 200; action: "duplicate" | "ignored_self" | "accepted"; event?: AgentEvent };

export function receiveEvent(args: {
  rawBody: string;
  headers: Record<string, string | undefined>;
  secret: string;
  selfActorId: string;
  store: SeenStore;
  nowMs?: number;
}): ReceiveOutcome {
  const ok = verifySignature({
    body: args.rawBody,
    timestamp: args.headers[TIMESTAMP_HEADER] ?? null,
    signatureHeader: args.headers[SIGNATURE_HEADER] ?? null,
    secret: args.secret,
    nowMs: args.nowMs,
  });
  if (!ok) return { status: 401, action: "rejected", reason: "bad signature" };
  let event: AgentEvent;
  try {
    event = JSON.parse(args.rawBody) as AgentEvent;
  } catch {
    return { status: 400, action: "rejected", reason: "malformed body" };
  }
  if (typeof event?.idempotencyKey !== "string" || event.idempotencyKey === "") {
    return { status: 400, action: "rejected", reason: "malformed body" };
  }
  // 200 for duplicates so the sender stops retrying; the work already ran once.
  if (!args.store.add(event.idempotencyKey)) return { status: 200, action: "duplicate" };
  // An agent never reacts to its own lane move, which would loop forever.
  if (event.actor?.id === args.selfActorId) return { status: 200, action: "ignored_self" };
  return { status: 200, action: "accepted", event };
}
