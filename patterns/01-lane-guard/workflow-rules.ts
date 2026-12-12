/**
 * Per-project workflow rules.
 *
 * A project declares which Prove-It artifacts are required to ENTER a lane,
 * and whether it uses the optional dev-deploy lanes. Rules are stored as a
 * JSON blob per project, so they are parsed defensively: anything malformed
 * falls back to the defaults instead of silently opening a gate.
 */

export const WORKFLOW_PROVE_IT_KINDS = ["LOCAL_TEST", "DEV_TEST"] as const;
export type WorkflowProveItKind = (typeof WORKFLOW_PROVE_IT_KINDS)[number];

export const WORKFLOW_LANE_KEYS = ["PENDING_DEV_DEPLOY", "PENDING_DEV_PROVE_IT"] as const;
export type WorkflowLaneKey = (typeof WORKFLOW_LANE_KEYS)[number];

export interface ProjectWorkflowRules {
  /** Status key -> Prove-It kinds required to enter it. An empty list is an explicit opt-out. */
  requiredProveIts: Record<string, WorkflowProveItKind[]>;
  lanes: Record<WorkflowLaneKey, boolean>;
}

const STATUS_KEY = /^[A-Z0-9_]{1,64}$/;

/** Full pipeline: Local Test through code review, Dev Test before dev review and prod. */
export function defaultWorkflowRules(requireDevProveIt = true): ProjectWorkflowRules {
  const dev: WorkflowProveItKind[] = requireDevProveIt ? ["DEV_TEST"] : [];
  return {
    requiredProveIts: {
      FOR_REVIEW: ["LOCAL_TEST"],
      READY_FOR_CODE_REVIEW: ["LOCAL_TEST"],
      CODE_REVIEW_IN_PROGRESS: ["LOCAL_TEST"],
      READY_FOR_DEV_REVIEW: dev,
      TO_BE_DEPLOYED: dev,
      READY_FOR_PROD: dev,
    },
    lanes: { PENDING_DEV_DEPLOY: true, PENDING_DEV_PROVE_IT: true },
  };
}

/** Lightweight projects: Local Prove-It only, no dev-deploy lanes. */
export function localOnlyWorkflowRules(): ProjectWorkflowRules {
  return {
    requiredProveIts: {
      FOR_REVIEW: ["LOCAL_TEST"],
      READY_FOR_CODE_REVIEW: ["LOCAL_TEST"],
      CODE_REVIEW_IN_PROGRESS: ["LOCAL_TEST"],
      READY_FOR_DEV_REVIEW: [],
      TO_BE_DEPLOYED: [],
      READY_FOR_PROD: [],
    },
    lanes: { PENDING_DEV_DEPLOY: false, PENDING_DEV_PROVE_IT: false },
  };
}

/** Returns null for anything that is not a complete, well-formed rules document. */
export function parseWorkflowRules(value: unknown): ProjectWorkflowRules | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const lanes = raw.lanes as Record<string, unknown> | undefined;
  if (!lanes || typeof lanes !== "object" || Array.isArray(lanes)) return null;
  if (typeof lanes.PENDING_DEV_DEPLOY !== "boolean") return null;
  if (typeof lanes.PENDING_DEV_PROVE_IT !== "boolean") return null;

  const req = raw.requiredProveIts;
  if (!req || typeof req !== "object" || Array.isArray(req)) return null;
  const requiredProveIts: Record<string, WorkflowProveItKind[]> = {};
  for (const [status, kinds] of Object.entries(req as Record<string, unknown>)) {
    if (!STATUS_KEY.test(status) || !Array.isArray(kinds)) return null;
    const parsed: WorkflowProveItKind[] = [];
    for (const kind of kinds) {
      if (kind !== "LOCAL_TEST" && kind !== "DEV_TEST") return null;
      if (!parsed.includes(kind)) parsed.push(kind);
    }
    requiredProveIts[status] = parsed;
  }
  return {
    requiredProveIts,
    lanes: { PENDING_DEV_DEPLOY: lanes.PENDING_DEV_DEPLOY, PENDING_DEV_PROVE_IT: lanes.PENDING_DEV_PROVE_IT },
  };
}

/** Stored rules win; null or unreadable blobs fall back to the defaults (never to "no gates"). */
export function resolveWorkflowRules(stored: unknown, requireDevProveIt = true): ProjectWorkflowRules {
  return parseWorkflowRules(stored) ?? defaultWorkflowRules(requireDevProveIt);
}

const CODE_REVIEW = new Set(["READY_FOR_CODE_REVIEW", "CODE_REVIEW_IN_PROGRESS"]);
const PROD = new Set(["TO_BE_DEPLOYED", "READY_FOR_PROD"]);
const has = (rules: ProjectWorkflowRules, key: string) =>
  Object.prototype.hasOwnProperty.call(rules.requiredProveIts, key);

/**
 * Prove-Its required to enter statusKey.
 * - An explicit list wins, including an empty opt-out.
 * - Code-review lanes inherit Ready for Review's Local Test when not listed.
 * - Prod lanes inherit Dev Test from Ready for Dev Review when not listed.
 * - undefined means the workflow has no opinion about that lane.
 */
export function proveItsRequiredToEnter(
  rules: ProjectWorkflowRules,
  statusKey: string
): WorkflowProveItKind[] | undefined {
  if (has(rules, statusKey)) return rules.requiredProveIts[statusKey] ?? [];
  if (statusKey === "CODE_REVIEW_IN_PROGRESS" && has(rules, "READY_FOR_CODE_REVIEW")) {
    return rules.requiredProveIts.READY_FOR_CODE_REVIEW ?? [];
  }
  if (CODE_REVIEW.has(statusKey) && has(rules, "FOR_REVIEW")) {
    return (rules.requiredProveIts.FOR_REVIEW ?? []).filter((k) => k === "LOCAL_TEST");
  }
  if (PROD.has(statusKey) && has(rules, "TO_BE_DEPLOYED")) {
    return rules.requiredProveIts.TO_BE_DEPLOYED ?? [];
  }
  if (PROD.has(statusKey) && has(rules, "READY_FOR_DEV_REVIEW")) {
    return (rules.requiredProveIts.READY_FOR_DEV_REVIEW ?? []).filter((k) => k === "DEV_TEST");
  }
  return undefined;
}
