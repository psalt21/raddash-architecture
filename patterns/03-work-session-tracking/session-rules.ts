/**
 * Rules for opening a work session, written so the API can return each
 * refusal as one plain sentence an agent can act on.
 */

export type SessionMode = "human" | "bot_only";

export interface OpenSessionCheck {
  mode?: SessionMode;
  requestedPeople: readonly string[];
  resolvedPeopleCount: number;
  hasProduct: boolean;
  existingOpen: { id: string; ticketRef: string } | null;
}

export type OpenSessionDecision =
  | { ok: true; mode: SessionMode }
  | { ok: false; code: string; error: string };

export const PEOPLE_OR_BOT_ONLY = 'Include people: ["Ana"] or set mode: "bot_only".';

export function decideOpenSession(check: OpenSessionCheck): OpenSessionDecision {
  const wantsPeople = check.requestedPeople.length > 0;
  const mode = check.mode ?? (wantsPeople ? "human" : undefined);
  if (!mode) return { ok: false, code: "PEOPLE_REQUIRED", error: PEOPLE_OR_BOT_ONLY };
  if (mode === "bot_only" && wantsPeople) {
    return { ok: false, code: "BOT_ONLY_HAS_NO_PEOPLE", error: 'A bot_only session has no people. Remove people, or set mode: "human".' };
  }
  if (mode === "human" && check.resolvedPeopleCount < 1) {
    return { ok: false, code: "PEOPLE_REQUIRED", error: PEOPLE_OR_BOT_ONLY };
  }
  if (!check.hasProduct) {
    return { ok: false, code: "PRODUCT_REQUIRED", error: "This ticket has no product. Set one before opening a session." };
  }
  if (check.existingOpen) {
    return {
      ok: false,
      code: "OPEN_SESSION_EXISTS",
      error: "This bot already has an open session (" + check.existingOpen.id + ") on " + check.existingOpen.ticketRef + ". Close it before opening another.",
    };
  }
  return { ok: true, mode };
}

export interface SessionSpan {
  id: string;
  botUserId: string;
  ticketRef: string;
  startedAtMs: number;
  stoppedAtMs: number;
  voided?: boolean;
}

/** Other sessions of the same bot whose times cross this one (flagged for review, never auto-split). */
export function overlapsForSession(target: SessionSpan, others: readonly SessionSpan[]): { sessionId: string; ticketRef: string }[] {
  if (target.voided) return [];
  return others
    .filter((o) => o.id !== target.id && !o.voided && o.botUserId === target.botUserId)
    .filter((o) => target.startedAtMs < o.stoppedAtMs && o.startedAtMs < target.stoppedAtMs)
    .map((o) => ({ sessionId: o.id, ticketRef: o.ticketRef }));
}
