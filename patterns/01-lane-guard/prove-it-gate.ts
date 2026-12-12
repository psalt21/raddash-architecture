import { proveItsRequiredToEnter, type ProjectWorkflowRules, type WorkflowProveItKind } from "./workflow-rules.js";

export interface ProveItGateResult {
  error: string;
  missing: WorkflowProveItKind[];
}

const LABELS: Record<string, string> = {
  FOR_REVIEW: "Ready for Review",
  READY_FOR_CODE_REVIEW: "Ready for Code Review",
  CODE_REVIEW_IN_PROGRESS: "Code Review in Progress",
  READY_FOR_DEV_REVIEW: "Ready for Dev Review",
  TO_BE_DEPLOYED: "To Be Deployed",
  READY_FOR_PROD: "Ready for Prod",
};

const phrase = (kind: WorkflowProveItKind) =>
  kind === "LOCAL_TEST" ? "Local Test Prove-It video" : "Dev Test Prove-It video";

/**
 * Applies to every caller: humans, scripts, and bot tokens alike.
 * Returns null when the destination lane's required artifacts are present.
 */
export function proveItGateError(args: {
  toStatus: string;
  hasLocalTestProveIt: boolean;
  hasDevTestProveIt: boolean;
  rules: ProjectWorkflowRules;
}): ProveItGateResult | null {
  const required = proveItsRequiredToEnter(args.rules, args.toStatus) ?? [];
  const missing = required.filter((kind) =>
    kind === "LOCAL_TEST" ? !args.hasLocalTestProveIt : !args.hasDevTestProveIt
  );
  if (missing.length === 0) return null;
  const names = missing.map((k) => "a " + phrase(k)).join(" and ");
  const lane = LABELS[args.toStatus] ?? args.toStatus;
  return {
    error: names.charAt(0).toUpperCase() + names.slice(1) + " must be attached before moving a ticket to " + lane + ".",
    missing,
  };
}
