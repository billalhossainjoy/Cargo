import type { Db } from "../../lib/db";
import { recordAuditEntry } from "../audit";
import { publishEvent } from "../events";
import { TRANSFER_MINUTES } from "./rescue.config";
import {
  type CandidatePosition,
  type EvaluatedRescueCandidate,
  elapsedFraction,
  evaluateCandidate,
  type RescueContext,
  selectRescuePlan,
} from "./rescue.engine";
import {
  findStrandedCargo,
  findStrandedTrip,
  findTripOwnBookingDeadlines,
  findTypeACandidates,
  findTypeBCandidates,
  findZoneAlertContext,
  insertRescuePlan,
  insertRescuePlanLegs,
  loadDriveTimeMap,
  supersedeCurrentRescuePlan,
} from "./rescue.repository";

/**
 * Generates (or regenerates) the current rescue plan for one zone alert
 * (BR-23 to BR-32, BR-51 to BR-55), in one transaction: supersedes any
 * existing `current` row for this zone alert (BR-31, BR-38 — kept, never
 * deleted), inserts the new plan and its legs (or none, when no candidate
 * qualifies at all — BR-32), and writes one audit entry and event. Does
 * nothing (no supersede either) when the zone alert no longer qualifies
 * under BR-51's trigger, or has no active trip or cargo left to rescue —
 * these are not failures, just nothing to (re)plan.
 */
export async function generateRescuePlan(db: Db, zoneAlertId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const alertContext = await findZoneAlertContext(tx, zoneAlertId);
    if (alertContext?.type !== "cooling_failure" || alertContext.status !== "open") {
      return;
    }

    const strandedTrip = await findStrandedTrip(tx, alertContext.truckId);
    if (!strandedTrip) {
      return;
    }

    const strandedCargo = await findStrandedCargo(tx, alertContext.zoneId, strandedTrip.id);
    if (strandedCargo.length === 0) {
      return;
    }
    const strandedPalletCount = strandedCargo.reduce((sum, row) => sum + row.palletCount, 0);
    const earliestStrandedLatestArrivalAt = new Date(
      Math.min(...strandedCargo.map((row) => row.latestArrivalAt.getTime())),
    );

    // BR-51: planning never runs without the spoilage clock active, so a
    // missing limit here is a data problem, not a case this phase handles —
    // treated defensively as "nothing to plan against" rather than invented.
    if (alertContext.spoilageLimitMinutes === null) {
      return;
    }

    const now = new Date();
    const driveTimeMap = await loadDriveTimeMap(tx);
    const driveTime = (fromHubId: string, toHubId: string): number => {
      if (fromHubId === toHubId) {
        return 0;
      }
      const minutes = driveTimeMap.get(`${fromHubId}:${toHubId}`);
      if (minutes === undefined) {
        throw new Error(`No hub drive time from ${fromHubId} to ${toHubId}`);
      }
      return minutes;
    };

    const strandedElapsed = elapsedFraction(now, strandedTrip.departsAt, strandedTrip.arrivesAt);
    const strandedLegMinutes = driveTime(strandedTrip.originHubId, strandedTrip.destinationHubId);
    const remainingLegMinutes = (1 - strandedElapsed) * strandedLegMinutes;
    const remainingSpoilageMinutes =
      (alertContext.openedAt.getTime() +
        alertContext.spoilageLimitMinutes * 60_000 -
        now.getTime()) /
      60_000;

    const context: RescueContext = {
      now,
      transferMinutes: TRANSFER_MINUTES,
      driveTime,
      strandedOriginHubId: strandedTrip.originHubId,
      strandedElapsed,
      strandedLegMinutes,
      remainingLegMinutes,
      remainingSpoilageMinutes,
      earliestStrandedLatestArrivalAt,
    };

    const [typeARows, typeBRows] = await Promise.all([
      findTypeACandidates(tx, {
        temperatureClassId: alertContext.temperatureClassId,
        destinationHubId: strandedTrip.destinationHubId,
        excludeTruckId: alertContext.truckId,
        excludeTripId: strandedTrip.id,
      }),
      findTypeBCandidates(tx, alertContext.temperatureClassId),
    ]);

    const evaluated: EvaluatedRescueCandidate[] = [];
    for (const row of typeARows) {
      const ownBookingDeadlines = await findTripOwnBookingDeadlines(tx, row.tripId);
      const position: CandidatePosition =
        row.status === "in_transit"
          ? {
              kind: "in_transit",
              originHubId: row.originHubId,
              destinationHubId: row.destinationHubId,
              departsAt: row.departsAt,
              arrivesAt: row.arrivesAt,
            }
          : { kind: "hub", hubId: row.originHubId };
      const result = evaluateCandidate(
        {
          truckId: row.truckId,
          tripId: row.tripId,
          zoneId: row.zoneId,
          freeSlots: row.freeSlots,
          position,
          ownBookingDeadlines,
        },
        context,
      );
      if (result) {
        evaluated.push(result);
      }
    }
    for (const row of typeBRows) {
      const result = evaluateCandidate(
        {
          truckId: row.truckId,
          tripId: null,
          zoneId: row.zoneId,
          freeSlots: row.freeSlots,
          position: { kind: "hub", hubId: row.standbyHubId },
          ownBookingDeadlines: [],
        },
        context,
      );
      if (result) {
        evaluated.push(result);
      }
    }

    const selection = selectRescuePlan(evaluated, strandedPalletCount);

    await supersedeCurrentRescuePlan(tx, zoneAlertId);

    if (!selection) {
      await recordAuditEntry(tx, {
        category: "rescue_plan",
        entityType: "zone_alert",
        entityId: zoneAlertId,
        summary: `Zone alert ${zoneAlertId} is critical: no candidate truck qualifies for a rescue`,
        payload: { strandedPalletCount },
      });
      await publishEvent(tx, {
        entityType: "rescue-plan",
        entityId: zoneAlertId,
        payload: { fullyCovered: false, critical: true },
      });
      return;
    }

    const plan = await insertRescuePlan(tx, {
      zoneAlertId,
      fullyCovered: selection.fullyCovered,
      reachMinutes: Math.round(selection.reachMinutes),
      truckCount: selection.truckCount,
      late: selection.late,
    });

    await insertRescuePlanLegs(
      tx,
      selection.legs.map((leg) => ({
        rescuePlanId: plan.id,
        truckId: leg.truckId,
        tripId: leg.tripId,
        zoneId: leg.zoneId,
        palletCount: leg.palletCount,
        driveTimeMinutes: Math.round(leg.driveTimeMinutes),
        deliversAt: leg.deliversAt,
        late: leg.late,
      })),
    );

    const summary = selection.fullyCovered
      ? `Zone alert ${zoneAlertId} rescue plan generated: full coverage across ${selection.truckCount} truck(s)`
      : `Zone alert ${zoneAlertId} rescue plan generated: partial coverage across ${selection.truckCount} truck(s), zone remains critical`;

    await recordAuditEntry(tx, {
      category: "rescue_plan",
      entityType: "zone_alert",
      entityId: zoneAlertId,
      summary,
      payload: {
        fullyCovered: selection.fullyCovered,
        reachMinutes: selection.reachMinutes,
        truckCount: selection.truckCount,
        late: selection.late,
        legs: selection.legs,
      },
    });
    await publishEvent(tx, {
      entityType: "rescue-plan",
      entityId: zoneAlertId,
      payload: { fullyCovered: selection.fullyCovered, critical: !selection.fullyCovered },
    });
  });
}
