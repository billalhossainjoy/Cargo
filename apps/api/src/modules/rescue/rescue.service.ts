import type { Db } from "../../lib/db";
import { recordAuditEntry } from "../audit";
import { publishEvent } from "../events";
import {
  findEligibleCandidates,
  findStranded,
  loadRescueSituation,
  lockRescue,
} from "./rescue.context";
import { evaluateCandidate, type RescuePlanResult, selectRescuePlan } from "./rescue.engine";
import {
  findCurrentRescuePlan,
  insertRescuePlan,
  insertRescuePlanLegs,
  replaceRescuePlanFigures,
  supersedeCurrentRescuePlan,
} from "./rescue.repository";
import { bumpRescueVersion, findRescueState } from "./rescue.state";

/** What makes a result meaningfully different (BR-59, BR-66, BR-71). */
function resultKeyOf(selection: RescuePlanResult | null): string {
  if (!selection) {
    return "none";
  }
  const legs = selection.legs
    .map((leg) => `${leg.truckId}:${leg.tripId}:${leg.zoneId}=${leg.palletCount}`)
    .sort()
    .join(",");
  return `${selection.fullyCovered}:${selection.truckCount}:${selection.late}:${legs}`;
}

/**
 * Generates (or refreshes) the current rescue plan for one zone alert
 * (BR-23 to BR-32, BR-51 to BR-55, BR-78). An unchanged result keeps its row
 * and version and only refreshes the times; a changed one supersedes it
 * (BR-38), bumps the version and writes an audit entry and event. Does
 * nothing when the zone alert no longer qualifies under BR-51.
 */
export async function generateRescuePlan(db: Db, zoneAlertId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await lockRescue(tx, zoneAlertId);
    const stranded = await findStranded(tx, zoneAlertId);
    if (!stranded) {
      return;
    }
    const current = await findCurrentRescuePlan(tx, zoneAlertId);

    // Nothing left to rescue (moved, cancelled or lost): retire any plan.
    const situation = await loadRescueSituation(tx, zoneAlertId);
    if (!situation) {
      if (current) {
        await supersedeCurrentRescuePlan(tx, zoneAlertId);
        await bumpRescueVersion(tx, zoneAlertId, null);
        await publishEvent(tx, { entityType: "rescue-plan", entityId: zoneAlertId, payload: {} });
      }
      return;
    }

    const candidates = await findEligibleCandidates(tx, situation);
    const selection = selectRescuePlan(
      candidates.flatMap((candidate) => evaluateCandidate(candidate, situation.context) ?? []),
      situation.palletCount,
    );
    const resultKey = resultKeyOf(selection);
    const figures = selection && {
      fullyCovered: selection.fullyCovered,
      reachMinutes: Math.round(selection.reachMinutes),
      truckCount: selection.truckCount,
      late: selection.late,
    };
    const legs = (selection?.legs ?? []).map((leg) => ({
      truckId: leg.truckId,
      tripId: leg.tripId,
      zoneId: leg.zoneId,
      palletCount: leg.palletCount,
      driveTimeMinutes: Math.round(leg.driveTimeMinutes),
      deliversAt: leg.deliversAt,
      late: leg.late,
    }));

    const state = await findRescueState(tx, zoneAlertId);
    if (state.resultKey === resultKey && Boolean(current) === Boolean(selection)) {
      if (current && figures) {
        await replaceRescuePlanFigures(tx, current.id, figures, legs);
      }
      return;
    }

    await supersedeCurrentRescuePlan(tx, zoneAlertId);
    await bumpRescueVersion(tx, zoneAlertId, resultKey);
    const caseId = situation.alert.caseId;

    if (!figures) {
      await recordAuditEntry(tx, {
        category: "rescue_plan",
        entityType: "zone_alert",
        entityId: zoneAlertId,
        caseId,
        summary: `Zone alert ${zoneAlertId} is critical: no candidate truck qualifies for a rescue`,
        payload: { strandedPalletCount: situation.palletCount },
      });
      await publishEvent(tx, {
        entityType: "rescue-plan",
        entityId: zoneAlertId,
        payload: { fullyCovered: false, critical: true },
      });
      return;
    }

    const plan = await insertRescuePlan(tx, { zoneAlertId, ...figures });
    await insertRescuePlanLegs(
      tx,
      legs.map((leg) => ({ rescuePlanId: plan.id, ...leg })),
    );
    await recordAuditEntry(tx, {
      category: "rescue_plan",
      entityType: "zone_alert",
      entityId: zoneAlertId,
      caseId,
      summary: figures.fullyCovered
        ? `Zone alert ${zoneAlertId} rescue plan generated: full coverage across ${figures.truckCount} truck(s)`
        : `Zone alert ${zoneAlertId} rescue plan generated: partial coverage across ${figures.truckCount} truck(s), zone remains critical`,
      payload: { ...figures, legs },
    });
    await publishEvent(tx, {
      entityType: "rescue-plan",
      entityId: zoneAlertId,
      payload: { fullyCovered: figures.fullyCovered, critical: !figures.fullyCovered },
    });
  });
}
