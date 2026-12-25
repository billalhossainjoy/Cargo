import type { Db } from "../../lib/db";
import { findZoneAlertsWithCurrentPlan } from "./rescue-explanation.repository";
import { type ExplanationAiConfig, maybeGenerateExplanation } from "./rescue-explanation.service";

let running = false;

/**
 * Explains every open zone alert whose result needs it (decision 012):
 * `attemptedZoneAlertIds` from the plan sweep covers the no-plan outcome, and
 * alerts with a current plan cover full plans the plan sweep no longer visits.
 *
 * Only one run at a time: the model call outlasts the sweep interval, and an
 * overlapping run would restart a call that is still in flight. That also
 * makes any "pending" row found here abandoned, so it is safe to retry.
 */
export async function sweepExplanations(
  db: Db,
  attemptedZoneAlertIds: string[],
  aiConfig: ExplanationAiConfig,
): Promise<void> {
  if (running) {
    return;
  }
  running = true;
  try {
    const planned = await findZoneAlertsWithCurrentPlan(db);
    for (const zoneAlertId of new Set([...attemptedZoneAlertIds, ...planned])) {
      await maybeGenerateExplanation(db, zoneAlertId, aiConfig);
    }
  } finally {
    running = false;
  }
}
