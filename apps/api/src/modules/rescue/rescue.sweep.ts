import type { Db } from "../../lib/db";
import { findZoneAlertsNeedingRescuePlan } from "./rescue.repository";
import { generateRescuePlan } from "./rescue.service";

/**
 * Generates or regenerates a rescue plan for every open `cooling_failure`
 * zone alert that doesn't yet have a fully-covered current plan (BR-51's
 * trigger and BR-55's recompute, both satisfied by this one sweep — see
 * decision 010). Called on a timer in `index.ts`, same as
 * `sweepNoSignalWarnings` (decision 008); tests call it directly instead of
 * waiting on that timer.
 *
 * Returns the zone alerts it attempted, for `sweepExplanations`. Explanations
 * are never awaited here (BR-40).
 */
export async function sweepRescuePlans(db: Db): Promise<string[]> {
  const zoneAlertIds = await findZoneAlertsNeedingRescuePlan(db);
  for (const zoneAlertId of zoneAlertIds) {
    await generateRescuePlan(db, zoneAlertId);
  }
  return zoneAlertIds;
}
