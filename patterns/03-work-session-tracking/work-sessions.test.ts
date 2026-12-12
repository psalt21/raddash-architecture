import { describe, expect, it } from "vitest";
import {
  abandonBotSession, botActiveMs, endBotSession, heartbeat, humanActiveMs, openBotSession, sumMergedIntervals, ticketTimeBreakdown,
} from "./active-time.js";
import { decideOpenSession, overlapsForSession } from "./session-rules.js";

const MIN = 60_000;
const t0 = Date.UTC(2026, 0, 12, 15, 0);
const at = (m: number) => t0 + m * MIN;

describe("interval math", () => {
  it("counts overlapping windows once", () => {
    expect(sumMergedIntervals([[0, 10], [5, 15], [20, 25]])).toBe(20);
    expect(sumMergedIntervals([[10, 0], [Number.NaN, 4]])).toBe(10);
  });

  it("unions human edit, review, and Prove-It viewing time", () => {
    // Review starts at 0 (10 min window), video viewed at 3 and 9 (2 min each), edit at 30 (5 min).
    expect(humanActiveMs({ reviewStartAt: [at(0)], proveItViewAt: [at(3), at(9)], editAt: [at(30)] })).toBe(16 * MIN);
  });
});

describe("bot sessions", () => {
  it("credits at most 5 minutes per heartbeat gap", () => {
    let s = openBotSession(at(0));
    s = heartbeat(s, at(4));   // +4
    s = heartbeat(s, at(30));  // +5, not +26: the agent was silent
    s = endBotSession(s, at(32)); // +2
    expect(botActiveMs(s, at(60))).toBe(11 * MIN);
  });

  it("counts the whole window for an explicit end with no heartbeats", () => {
    expect(botActiveMs(endBotSession(openBotSession(at(0)), at(18)), at(60))).toBe(18 * MIN);
  });

  it("closes an abandoned session without back-filling the silence", () => {
    let s = heartbeat(openBotSession(at(0)), at(3));
    s = abandonBotSession(s, at(120));
    expect(s.endedAtMs).toBe(at(8));
    expect(botActiveMs(s, at(200))).toBe(8 * MIN);
  });
});

describe("ticket breakdown", () => {
  it("splits lead time into bot, human, and queue/wait", () => {
    let bot = openBotSession(at(10));
    for (let m = 14; m <= 50; m += 4) bot = heartbeat(bot, at(m));
    bot = endBotSession(bot, at(52));
    const b = ticketTimeBreakdown({
      createdAtMs: at(0),
      doneAtMs: at(240),
      botSessions: [bot],
      human: { reviewStartAt: [at(120)], proveItViewAt: [at(121), at(124)], editAt: [] },
    });
    expect(b).toEqual({ botActiveMinutes: 42, humanActiveMinutes: 10, queueWaitMinutes: 188, leadTimeMinutes: 240 });
  });
});

describe("session rules", () => {
  const base = { requestedPeople: [], resolvedPeopleCount: 0, hasProduct: true, existingOpen: null };

  it("requires either people or bot_only", () => {
    expect(decideOpenSession(base)).toMatchObject({ ok: false, code: "PEOPLE_REQUIRED" });
    expect(decideOpenSession({ ...base, mode: "bot_only" })).toEqual({ ok: true, mode: "bot_only" });
    expect(decideOpenSession({ ...base, requestedPeople: ["Ana"], resolvedPeopleCount: 1 })).toEqual({ ok: true, mode: "human" });
  });

  it("rejects contradictory or duplicate sessions with an actionable sentence", () => {
    expect(decideOpenSession({ ...base, mode: "bot_only", requestedPeople: ["Ana"] })).toMatchObject({ code: "BOT_ONLY_HAS_NO_PEOPLE" });
    const dup = decideOpenSession({ ...base, mode: "bot_only", existingOpen: { id: "ws_9", ticketRef: "CORE-104" } });
    expect(dup).toMatchObject({ code: "OPEN_SESSION_EXISTS" });
    expect(dup.ok ? "" : dup.error).toContain("ws_9");
  });

  it("flags overlapping sessions of the same bot only", () => {
    const a = { id: "a", botUserId: "runner", ticketRef: "CORE-101", startedAtMs: at(0), stoppedAtMs: at(30) };
    const others = [
      { id: "b", botUserId: "runner", ticketRef: "CORE-102", startedAtMs: at(20), stoppedAtMs: at(40) },
      { id: "c", botUserId: "other", ticketRef: "CORE-103", startedAtMs: at(10), stoppedAtMs: at(20) },
      { id: "d", botUserId: "runner", ticketRef: "CORE-104", startedAtMs: at(30), stoppedAtMs: at(50) },
      { id: "e", botUserId: "runner", ticketRef: "CORE-105", startedAtMs: at(5), stoppedAtMs: at(6), voided: true },
    ];
    expect(overlapsForSession(a, others)).toEqual([{ sessionId: "b", ticketRef: "CORE-102" }]);
  });
});
