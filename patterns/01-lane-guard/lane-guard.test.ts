import { describe, expect, it } from "vitest";
import { evaluateLaneMove, laneGuardHttpBody, mergeGuard, nextLane } from "./lane-guard.js";
import { defaultWorkflowRules, localOnlyWorkflowRules, parseWorkflowRules, proveItsRequiredToEnter, resolveWorkflowRules } from "./workflow-rules.js";

const rules = defaultWorkflowRules();
const move = (fromStatus: string, toStatus: string, opts: Partial<{ isBot: boolean; local: boolean; dev: boolean }> = {}) =>
  evaluateLaneMove({
    fromStatus,
    toStatus,
    isBot: opts.isBot ?? true,
    rules,
    hasLocalTestProveIt: opts.local ?? false,
    hasDevTestProveIt: opts.dev ?? false,
  });

describe("lane order", () => {
  it("lets a bot advance exactly one step", () => {
    expect(move("IN_PROGRESS", "PENDING_PROVEIT").allowed).toBe(true);
  });

  it("refuses a bot that skips a lane and names the next lane", () => {
    const d = move("IN_PROGRESS", "READY_FOR_CODE_REVIEW", { local: true });
    expect(d.allowed).toBe(false);
    expect(d.laneError).toBe("Bots cannot skip from In Progress to Ready for Code Review. The next lane is Pending Prove-It.");
    expect(d.nextStatus).toBe("PENDING_PROVEIT");
  });

  it("lets a human skip ahead, as long as the Prove-It gate is met", () => {
    expect(move("IN_PROGRESS", "READY_FOR_CODE_REVIEW", { isBot: false, local: true }).allowed).toBe(true);
  });

  it("allows side exits from any lane and only safe resume targets back", () => {
    expect(move("FOR_REVIEW", "REWORK_REQUIRED").allowed).toBe(true);
    expect(move("REWORK_REQUIRED", "REWORK_IN_PROGRESS").allowed).toBe(true);
    expect(move("REWORK_REQUIRED", "FOR_REVIEW", { local: true }).allowed).toBe(false);
  });

  it("lets a bot pick a Backlog ticket straight into In Progress", () => {
    expect(move("BACKLOG", "IN_PROGRESS").allowed).toBe(true);
  });
});

describe("Prove-It gates", () => {
  it("blocks Ready for Review without a Local Test Prove-It, for humans too", () => {
    const d = move("PROVEIT_IN_PROGRESS", "FOR_REVIEW", { isBot: false });
    expect(d.allowed).toBe(false);
    expect(d.missing).toEqual(["LOCAL_TEST"]);
    expect(laneGuardHttpBody(d, "PROVEIT_IN_PROGRESS", "FOR_REVIEW")).toMatchObject({
      code: "PROVE_IT_REQUIRED",
      error: "A Local Test Prove-It video must be attached before moving a ticket to Ready for Review.",
    });
  });

  it("opens Ready for Review once the video is attached", () => {
    expect(move("PROVEIT_IN_PROGRESS", "FOR_REVIEW", { local: true }).allowed).toBe(true);
  });

  it("requires a Dev Test Prove-It before dev review and prod lanes", () => {
    expect(move("DEV_PROVEIT_IN_PROGRESS", "READY_FOR_DEV_REVIEW").missing).toEqual(["DEV_TEST"]);
    expect(move("READY_FOR_DEV_REVIEW", "TO_BE_DEPLOYED", { dev: true }).allowed).toBe(true);
  });
});

describe("per-project rules", () => {
  it("skips dev-deploy lanes for a local-only project", () => {
    const local = localOnlyWorkflowRules();
    expect(nextLane("CODE_REVIEW_IN_PROGRESS", local)).toBe("READY_FOR_DEV_REVIEW");
    const d = evaluateLaneMove({ fromStatus: "READY_FOR_CODE_REVIEW", toStatus: "PENDING_DEV_DEPLOY", isBot: true, rules: local, hasLocalTestProveIt: true, hasDevTestProveIt: false });
    expect(d.laneError).toContain("This project does not use Pending Dev Deploy.");
  });

  it("inherits code-review and prod requirements when not listed", () => {
    const r = parseWorkflowRules({ requiredProveIts: { FOR_REVIEW: ["LOCAL_TEST"], READY_FOR_DEV_REVIEW: ["DEV_TEST"] }, lanes: { PENDING_DEV_DEPLOY: true, PENDING_DEV_PROVE_IT: true } })!;
    expect(proveItsRequiredToEnter(r, "CODE_REVIEW_IN_PROGRESS")).toEqual(["LOCAL_TEST"]);
    expect(proveItsRequiredToEnter(r, "READY_FOR_PROD")).toEqual(["DEV_TEST"]);
    expect(proveItsRequiredToEnter(r, "IN_PROGRESS")).toBeUndefined();
  });

  it("falls back to default gates when stored rules are malformed", () => {
    expect(parseWorkflowRules({ requiredProveIts: { FOR_REVIEW: ["SCREENSHOT"] }, lanes: {} })).toBeNull();
    expect(resolveWorkflowRules("not json")).toEqual(defaultWorkflowRules());
  });
});

describe("merge guard", () => {
  it("only lets a PR merge from code review with the Local Prove-It", () => {
    expect(mergeGuard({ status: "FOR_REVIEW", rules, hasLocalTestProveIt: true }).ready).toBe(false);
    expect(mergeGuard({ status: "READY_FOR_CODE_REVIEW", rules, hasLocalTestProveIt: false }).reason).toBe("Missing Local Test Prove-It.");
    expect(mergeGuard({ status: "CODE_REVIEW_IN_PROGRESS", rules, hasLocalTestProveIt: true }).ready).toBe(true);
  });
});
