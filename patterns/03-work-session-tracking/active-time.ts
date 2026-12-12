/**
 * Recorded active time per ticket, split into bot, human, and queue/wait.
 *
 * Idle timeouts (a gap longer than the window is not active time):
 * - Human ticket edits, comments, checklist changes: 5 minutes from each event.
 * - Prove-It video viewing pulses: 2 minutes from each play or heartbeat.
 * - Review session start: 10 minutes, unless a later event extends it.
 * - Bot work session: stops 5 minutes after the last heartbeat. An explicit
 *   end with no heartbeats counts the whole window; heartbeats punch gaps
 *   longer than 5 minutes out of the total.
 *
 * Overlapping human sources are unioned, so a reviewer watching the video
 * while editing the ticket is counted once, not twice.
 */

export const IDLE = {
  editMs: 5 * 60_000,
  proveItViewMs: 2 * 60_000,
  reviewSessionMs: 10 * 60_000,
  botSessionMs: 5 * 60_000,
} as const;

export type Interval = readonly [number, number];

/** Total length of the union of intervals (overlaps counted once). */
export function sumMergedIntervals(intervals: readonly Interval[]): number {
  return mergeIntervals(intervals).reduce((total, [s, e]) => total + (e - s), 0);
}

export function mergeIntervals(intervals: readonly Interval[]): [number, number][] {
  const sorted = intervals
    .map(([a, b]) => [Math.min(a, b), Math.max(a, b)] as [number, number])
    .filter(([s, e]) => Number.isFinite(s) && Number.isFinite(e) && e > s)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out: [number, number][] = [];
  for (const next of sorted) {
    const last = out[out.length - 1];
    if (last && next[0] <= last[1]) last[1] = Math.max(last[1], next[1]);
    else out.push([next[0], next[1]]);
  }
  return out;
}

export interface HumanActivity {
  editAt: readonly number[];
  proveItViewAt: readonly number[];
  reviewStartAt: readonly number[];
}

export function humanActiveIntervals(input: HumanActivity, idle = IDLE): Interval[] {
  return [
    ...input.editAt.map((at) => [at, at + idle.editMs] as const),
    ...input.proveItViewAt.map((at) => [at, at + idle.proveItViewMs] as const),
    ...input.reviewStartAt.map((at) => [at, at + idle.reviewSessionMs] as const),
  ];
}

export function humanActiveMs(input: HumanActivity, idle = IDLE): number {
  return sumMergedIntervals(humanActiveIntervals(input, idle));
}

export interface BotSession {
  startedAtMs: number;
  endedAtMs: number | null;
  lastHeartbeatAtMs: number;
  accruedMs: number;
  heartbeatCount: number;
  state: "OPEN" | "CLOSED";
}

export function openBotSession(startedAtMs: number): BotSession {
  return { startedAtMs, endedAtMs: null, lastHeartbeatAtMs: startedAtMs, accruedMs: 0, heartbeatCount: 0, state: "OPEN" };
}

/** Each heartbeat credits at most idleMs since the previous one: silence is not work. */
export function heartbeat(s: BotSession, nowMs: number, idleMs: number = IDLE.botSessionMs): BotSession {
  if (s.state === "CLOSED") return s;
  const gap = Math.max(0, nowMs - s.lastHeartbeatAtMs);
  return { ...s, accruedMs: s.accruedMs + Math.min(gap, idleMs), lastHeartbeatAtMs: nowMs, heartbeatCount: s.heartbeatCount + 1 };
}

/** Explicit end. With no heartbeats the whole window counts; otherwise the tail is capped. */
export function endBotSession(s: BotSession, endedAtMs: number, idleMs: number = IDLE.botSessionMs): BotSession {
  if (s.state === "CLOSED") return s;
  const end = Math.max(s.startedAtMs, endedAtMs);
  if (s.heartbeatCount === 0) {
    return { ...s, accruedMs: end - s.startedAtMs, endedAtMs: end, lastHeartbeatAtMs: end, state: "CLOSED" };
  }
  const gap = Math.max(0, end - s.lastHeartbeatAtMs);
  return { ...s, accruedMs: s.accruedMs + Math.min(gap, idleMs), endedAtMs: end, state: "CLOSED" };
}

/** Close an abandoned session at last heartbeat + idle. Never back-fills the silent gap. */
export function abandonBotSession(s: BotSession, nowMs: number, idleMs: number = IDLE.botSessionMs): BotSession {
  if (s.state === "CLOSED") return s;
  const end = Math.min(nowMs, s.lastHeartbeatAtMs + idleMs);
  return { ...s, accruedMs: s.accruedMs + Math.max(0, end - s.lastHeartbeatAtMs), endedAtMs: end, lastHeartbeatAtMs: end, state: "CLOSED" };
}

export function botActiveMs(s: BotSession, nowMs: number, idleMs: number = IDLE.botSessionMs): number {
  if (s.state === "CLOSED") return Math.max(0, s.accruedMs);
  return Math.max(0, s.accruedMs + Math.min(Math.max(0, nowMs - s.lastHeartbeatAtMs), idleMs));
}

/** Wall-clock envelope of a session (start to end, or to last heartbeat + idle while open). */
export function botSessionWindow(s: BotSession, nowMs: number, idleMs: number = IDLE.botSessionMs): Interval | null {
  const end = s.state === "CLOSED" ? (s.endedAtMs ?? s.lastHeartbeatAtMs) : Math.min(nowMs, s.lastHeartbeatAtMs + idleMs);
  return end > s.startedAtMs ? [s.startedAtMs, end] : null;
}

export interface TicketTimeBreakdown {
  botActiveMinutes: number;
  humanActiveMinutes: number;
  /** Lead time not covered by any bot or human activity: waiting in a queue. */
  queueWaitMinutes: number;
  leadTimeMinutes: number;
}

const minutes = (ms: number) => Math.max(0, Math.round(ms / 60_000));

/**
 * Bot and human minutes are reported separately (they can overlap when a
 * person pairs with an agent). Queue/wait is lead time minus the union of
 * all active windows, so it never goes negative and never double-counts.
 */
export function ticketTimeBreakdown(args: {
  createdAtMs: number;
  doneAtMs: number;
  botSessions: readonly BotSession[];
  human: HumanActivity;
}): TicketTimeBreakdown {
  const lead = Math.max(0, args.doneAtMs - args.createdAtMs);
  const clip = ([s, e]: Interval): Interval => [Math.max(s, args.createdAtMs), Math.min(e, args.doneAtMs)];
  const botWindows = args.botSessions
    .map((s) => botSessionWindow(s, args.doneAtMs))
    .filter((w): w is Interval => w !== null)
    .map(clip);
  const humanWindows = humanActiveIntervals(args.human).map(clip);
  const covered = sumMergedIntervals([...botWindows, ...humanWindows]);
  const bot = args.botSessions.reduce((t, s) => t + botActiveMs(s, args.doneAtMs), 0);
  return {
    botActiveMinutes: minutes(bot),
    humanActiveMinutes: minutes(sumMergedIntervals(humanWindows)),
    queueWaitMinutes: minutes(lead - covered),
    leadTimeMinutes: minutes(lead),
  };
}
