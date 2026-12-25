import type { CaseRescuePlan, RescuePlanExplanation } from "@cargo/shared";

type Variant = "default" | "destructive" | "secondary" | "outline";

/**
 * Three states per BR-28/BR-30/BR-32 (spec 005): a full plan covers every
 * stranded pallet (critical false); a partial plan covers some (critical
 * true, plan non-null); critical with no plan means no candidate qualifies
 * at all (critical true, plan null) — the most severe of the three.
 */
export function rescueCoverageVariant(entry: CaseRescuePlan): Variant {
  if (entry.remainingPalletCount === 0) return "outline";
  if (entry.critical && !entry.plan) return "destructive";
  if (entry.critical) return "secondary";
  return "outline";
}

export function rescueCoverageLabel(entry: CaseRescuePlan): string {
  if (entry.remainingPalletCount === 0) return "nothing left to rescue";
  if (entry.critical && !entry.plan) return "critical — no plan";
  if (entry.critical) return "critical — partial plan";
  return "full plan";
}

/**
 * explanation null (no sweep attempt yet) reads the same as "pending" (spec
 * 006, caseRescuePlanSchema doc comment) — both are "still generating".
 */
export function rescueExplanationStatusLabel(
  explanation: RescuePlanExplanation | null,
): string | null {
  if (explanation === null || explanation.status === "pending") return "Generating explanation…";
  if (explanation.status === "unavailable") return "Explanation unavailable.";
  return null;
}
