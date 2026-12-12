/**
 * Lane guard: the single function every ticket move goes through.
 *
 * - Prove-It gates apply to every caller.
 * - Only bot tokens must follow the lane order one step at a time.
 *   Humans may skip ahead (but still cannot skip a Prove-It gate).
 * - Rework, Parked, Blocked, and Archived are side exits from any lane.
 * - Lanes a project does not use are skipped, not required.
 *
 * Pure logic: no database, no HTTP. The API route turns a refusal into a
 * structured 422 body so a bot knows exactly what to do next.
 */
import type { ProjectWorkflowRules, WorkflowProveItKind } from "./workflow-rules.js";
import { proveItGateError, type ProveItGateResult } from "./prove-it-gate.js";

/** Main pipeline. Statuses in the same inner list are one step. */
export const MAIN_LANE_STEPS: readonly (readonly string[])[] = [
  ["BACKLOG"],
  ["READY"],
  ["IN_PROGRESS", "REWORK_IN_PROGRESS"],
  ["PENDING_PROVEIT", "PROVEIT_IN_PROGRESS"],
  ["FOR_REVIEW"],
  ["READY_FOR_CODE_REVIEW", "CODE_REVIEW_IN_PROGRESS"],
  ["PENDING_DEV_DEPLOY"],
  ["PENDING_DEV_PROVE_IT", "DEV_PROVEIT_IN_PROGRESS"],
  ["READY_FOR_DEV_REVIEW"],
  ["TO_BE_DEPLOYED", "READY_FOR_PROD"],
  ["DONE"],
];

export const SIDE_EXITS = ["REWORK_REQUIRED", "PARKED", "BLOCKED", "ARCHIVED"] as const;
const SIDE = new Set<string>(SIDE_EXITS);

/** From a side lane a bot may only resume into planning or active work, never straight into review. */
const RESUME_LANES = new Set(["BACKLOG", "READY", "IN_PROGRESS", "REWORK_IN_PROGRESS"]);

const LABELS: Record<string, string> = {
  BACKLOG: "Backlog", READY: "Ready", IN_PROGRESS: "In Progress", REWORK_IN_PROGRESS: "Rework in Progress",
  PENDING_PROVEIT: "Pending Prove-It", PROVEIT_IN_PROGRESS: "Prove-It in Progress", FOR_REVIEW: "Ready for Review",
  READY_FOR_CODE_REVIEW: "Ready for Code Review", CODE_REVIEW_IN_PROGRESS: "Code Review in Progress",
  PENDING_DEV_DEPLOY: "Pending Dev Deploy", PENDING_DEV_PROVE_IT: "Pending Dev Prove-It",
  DEV_PROVEIT_IN_PROGRESS: "Dev Prove-It in Progress", READY_FOR_DEV_REVIEW: "Ready for Dev Review",
  TO_BE_DEPLOYED: "To Be Deployed", READY_FOR_PROD: "Ready for Prod", DONE: "Done",
  REWORK_REQUIRED: "Rework Required", PARKED: "Parked", BLOCKED: "Blocked", ARCHIVED: "Archived",
};

export function laneLabel(status: string): string {
  return LABELS[status] ?? status;
}

export function isSideLane(status: string): boolean {
  return SIDE.has(status);
}

/** The project's active steps: optional dev-deploy lanes drop out when the project turns them off. */
export function activeLaneSteps(rules: ProjectWorkflowRules): string[][] {
  return MAIN_LANE_STEPS.filter((step) => {
    if (step[0] === "PENDING_DEV_DEPLOY") return rules.lanes.PENDING_DEV_DEPLOY;
    if (step[0] === "PENDING_DEV_PROVE_IT") return rules.lanes.PENDING_DEV_PROVE_IT;
    return true;
  }).map((step) => [...step]);
}

/**
 * Index of the step a ticket is on. A ticket left in a lane the project no
 * longer uses sits on the previous open step, so its next move is forward.
 */
function anchorIndex(steps: readonly string[][], status: string): number {
  const direct = steps.findIndex((step) => step.includes(status));
  if (direct >= 0) return direct;
  const full = MAIN_LANE_STEPS.findIndex((step) => step.includes(status));
  if (full < 0) return -1;
  let anchor = -1;
  for (let i = 0; i < full; i++) {
    const idx = steps.findIndex((step) => step.some((key) => MAIN_LANE_STEPS[i]!.includes(key)));
    if (idx >= 0) anchor = idx;
  }
  return anchor;
}

export function nextLane(fromStatus: string, rules: ProjectWorkflowRules): string | null {
  const steps = activeLaneSteps(rules);
  const index = anchorIndex(steps, fromStatus);
  if (index < 0) return null;
  return steps[index + 1]?.[0] ?? null;
}

export function botMoveAllowed(fromStatus: string, toStatus: string, rules: ProjectWorkflowRules): boolean {
  if (fromStatus === toStatus) return true;
  if (isSideLane(toStatus)) return true;
  // Picking a Backlog ticket straight into active work is one deliberate move.
  if (fromStatus === "BACKLOG" && toStatus === "IN_PROGRESS") return true;
  const steps = activeLaneSteps(rules);
  const from = anchorIndex(steps, fromStatus);
  const to = steps.findIndex((step) => step.includes(toStatus));
  if (from >= 0 && (to === from || to === from + 1)) return true;
  if (from < 0 && isSideLane(fromStatus) && RESUME_LANES.has(toStatus)) return true;
  return false;
}

function projectOmitsLane(status: string, rules: ProjectWorkflowRules): boolean {
  if (status === "PENDING_DEV_DEPLOY") return !rules.lanes.PENDING_DEV_DEPLOY;
  if (status === "PENDING_DEV_PROVE_IT" || status === "DEV_PROVEIT_IN_PROGRESS") return !rules.lanes.PENDING_DEV_PROVE_IT;
  return false;
}

export interface LaneMoveDecision {
  allowed: boolean;
  proveIt: ProveItGateResult | null;
  laneError: string | null;
  nextStatus: string | null;
  sideExits: string[];
  missing: WorkflowProveItKind[];
}

export function evaluateLaneMove(args: {
  fromStatus: string;
  toStatus: string;
  isBot: boolean;
  rules: ProjectWorkflowRules;
  hasLocalTestProveIt: boolean;
  hasDevTestProveIt: boolean;
}): LaneMoveDecision {
  const same = args.fromStatus === args.toStatus;
  const proveIt = same
    ? null
    : proveItGateError({
        toStatus: args.toStatus,
        hasLocalTestProveIt: args.hasLocalTestProveIt,
        hasDevTestProveIt: args.hasDevTestProveIt,
        rules: args.rules,
      });
  const nextStatus = nextLane(args.fromStatus, args.rules);
  let laneError: string | null = null;
  if (args.isBot && !botMoveAllowed(args.fromStatus, args.toStatus, args.rules)) {
    const nextText = nextStatus ? " The next lane is " + laneLabel(nextStatus) + "." : "";
    laneError = projectOmitsLane(args.toStatus, args.rules)
      ? "This project does not use " + laneLabel(args.toStatus) + "." + nextText
      : "Bots cannot skip from " + laneLabel(args.fromStatus) + " to " + laneLabel(args.toStatus) + "." + nextText;
  }
  return {
    allowed: proveIt == null && laneError == null,
    proveIt,
    laneError,
    nextStatus,
    sideExits: [...SIDE_EXITS],
    missing: proveIt?.missing ?? [],
  };
}

/** Structured 422 body: one plain sentence plus machine-readable next steps. */
export function laneGuardHttpBody(decision: LaneMoveDecision, fromStatus: string, toStatus: string) {
  const error = [decision.proveIt?.error, decision.laneError].filter(Boolean).join(" ");
  return {
    error,
    code: decision.proveIt ? "PROVE_IT_REQUIRED" : "LANE_ORDER",
    missing: decision.missing,
    fromStatus,
    toStatus,
    nextStatus: decision.nextStatus,
    sideExits: decision.sideExits,
  };
}

/** A PR may merge only from a code-review lane with the required Local Prove-It attached. */
export function mergeGuard(args: {
  status: string;
  rules: ProjectWorkflowRules;
  hasLocalTestProveIt: boolean;
}): { ready: boolean; reason: string } {
  if (args.status !== "READY_FOR_CODE_REVIEW" && args.status !== "CODE_REVIEW_IN_PROGRESS") {
    return { ready: false, reason: "Ticket is in " + laneLabel(args.status) + ", not a code-review lane." };
  }
  const gate = proveItGateError({ toStatus: args.status, hasLocalTestProveIt: args.hasLocalTestProveIt, hasDevTestProveIt: false, rules: args.rules });
  if (gate?.missing.includes("LOCAL_TEST")) return { ready: false, reason: "Missing Local Test Prove-It." };
  return { ready: true, reason: "Ready for code review with the required Prove-It." };
}
