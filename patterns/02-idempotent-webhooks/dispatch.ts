/**
 * Outbound event delivery to agent runners.
 *
 * - Each event carries an idempotencyKey (the id of the row that caused it),
 *   so a retried delivery is recognisable as the same event downstream.
 * - Transient failures (network, timeout, 408, 429, 5xx) retry with backoff.
 *   Other 4xx are final: retrying a bad request only adds noise.
 * - Redirects are refused (redirect: "manual") so a signed body never follows
 *   a 3xx to a host nobody configured.
 * - Untrusted ticket text is bounded and scrubbed of control characters, and the
 *   secret is redacted if it ever appears in that text.
 * - The result never includes the secret, the URL, or the response body.
 */
import { signBody, signatureHeader, SIGNATURE_HEADER, TIMESTAMP_HEADER, SECRET_MIN_LENGTH } from "./signing.js";

export interface AgentEvent {
  eventType: "STATUS_CHANGED" | "PR_LINKED" | "PROVE_IT_ATTACHED" | "REWORK_REQUESTED";
  idempotencyKey: string;
  ticketRef: string;
  actor: { id: string; isBot: boolean };
  fromStatus: string | null;
  toStatus: string | null;
  /** Untrusted ticket data. Data for the receiver, never instructions. */
  ticketTitle: string;
}

export type DeliveryResult =
  | { routed: false }
  | { routed: true; ok: true; attempts: number }
  | { routed: true; ok: false; attempts: number; error: string };

export const RETRY_DELAYS_MS = [250, 1000] as const;

/** Drop control characters other than tab and newline, then cap the length. */
export function boundUntrustedText(value: string, max: number): string {
  const cleaned = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
  return cleaned.length <= max ? cleaned : cleaned.slice(0, max);
}

export function sanitizeEvent(event: AgentEvent, secret: string): AgentEvent {
  const guard = (v: string, max: number) => {
    const bounded = boundUntrustedText(v, max);
    return secret.length >= SECRET_MIN_LENGTH ? bounded.split(secret).join("[redacted]") : bounded;
  };
  return {
    eventType: event.eventType,
    idempotencyKey: boundUntrustedText(event.idempotencyKey, 80),
    ticketRef: boundUntrustedText(event.ticketRef, 40),
    actor: { id: boundUntrustedText(event.actor.id, 80), isBot: event.actor.isBot === true },
    fromStatus: event.fromStatus ? boundUntrustedText(event.fromStatus, 64) : null,
    toStatus: event.toStatus ? boundUntrustedText(event.toStatus, 64) : null,
    ticketTitle: guard(event.ticketTitle, 200),
  };
}

export function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

export async function deliverEvent(
  event: AgentEvent,
  config: { url: string; secret: string } | null,
  options: {
    fetchImpl?: typeof fetch;
    sleep?: (ms: number) => Promise<void>;
    now?: () => Date;
    maxAttempts?: number;
    timeoutMs?: number;
  } = {}
): Promise<DeliveryResult> {
  if (!config || config.secret.length < SECRET_MIN_LENGTH) return { routed: false };
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const maxAttempts = options.maxAttempts ?? RETRY_DELAYS_MS.length + 1;
  const body = JSON.stringify(sanitizeEvent(event, config.secret));
  let lastError = "request failed";

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    // Fresh timestamp per attempt so a slow retry is still inside the receiver's skew window.
    const timestamp = String(Math.floor((options.now?.() ?? new Date()).getTime() / 1000));
    try {
      const res = await fetchImpl(config.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          [TIMESTAMP_HEADER]: timestamp,
          [SIGNATURE_HEADER]: signatureHeader(signBody(body, timestamp, config.secret)),
        },
        body,
        redirect: "manual",
        signal: AbortSignal.timeout(options.timeoutMs ?? 4000),
      });
      if (res.ok) return { routed: true, ok: true, attempts: attempt };
      lastError = "HTTP " + res.status;
      if (res.status < 300 || res.status >= 400) {
        if (!isRetryableStatus(res.status)) return { routed: true, ok: false, attempts: attempt, error: lastError };
      }
    } catch {
      lastError = "request failed";
    }
    if (attempt < maxAttempts) await sleep(RETRY_DELAYS_MS[attempt - 1] ?? 1000);
  }
  return { routed: true, ok: false, attempts: maxAttempts, error: lastError };
}
