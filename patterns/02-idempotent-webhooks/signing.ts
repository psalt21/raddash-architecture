import { createHmac, timingSafeEqual } from "node:crypto";

export const SIGNATURE_HEADER = "X-RadDash-Signature";
export const TIMESTAMP_HEADER = "X-RadDash-Timestamp";
/** Receivers reject timestamps farther than this from now. */
export const MAX_SKEW_SECONDS = 300;
/** Shorter secrets are treated as unset, so a placeholder can never sign a webhook. */
export const SECRET_MIN_LENGTH = 16;

/**
 * HMAC-SHA256 over "<timestamp>.<rawBody>". Binding the timestamp into the MAC
 * means a captured body cannot be replayed later with a fresh timestamp.
 */
export function signBody(body: string, timestampSeconds: string, secret: string): string {
  return createHmac("sha256", secret).update(timestampSeconds + "." + body, "utf8").digest("hex");
}

export function signatureHeader(hex: string): string {
  return "sha256=" + hex;
}

export function verifySignature(args: {
  body: string;
  timestamp: string | null;
  signatureHeader: string | null;
  secret: string;
  nowMs?: number;
  maxSkewSeconds?: number;
}): boolean {
  const timestamp = args.timestamp?.trim() ?? "";
  if (!/^\d{10,11}$/.test(timestamp)) return false;
  const header = args.signatureHeader?.trim() ?? "";
  if (!header.startsWith("sha256=")) return false;
  const provided = Buffer.from(header.slice("sha256=".length), "hex");
  const expected = Buffer.from(signBody(args.body, timestamp, args.secret), "hex");
  // Constant-time compare; length check first because timingSafeEqual throws on mismatch.
  if (provided.length === 0 || provided.length !== expected.length) return false;
  if (!timingSafeEqual(provided, expected)) return false;
  const skew = Math.abs((args.nowMs ?? Date.now()) / 1000 - Number(timestamp));
  return skew <= (args.maxSkewSeconds ?? MAX_SKEW_SECONDS);
}

/** Only https (or loopback http outside production); no embedded credentials. */
export function normalizeWebhookUrl(raw: string, isProduction: boolean): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.username || url.password) return null;
  const loopback = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
  const ok = url.protocol === "https:" || (url.protocol === "http:" && loopback && !isProduction);
  if (!ok) return null;
  url.hash = "";
  return url.toString().replace(/\/$/, "");
}
