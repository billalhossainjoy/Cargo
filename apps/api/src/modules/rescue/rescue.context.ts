import { sql } from "drizzle-orm";
import type { DbLike } from "../../lib/db";
import { TRANSFER_MINUTES } from "./rescue.config";
import {
  type CandidatePosition,
  elapsedFraction,
  type RawRescueCandidate,
  type RescueContext,
} from "./rescue.engine";
import {
  findStrandedCargo,
  findStrandedTrip,
  findTripOwnBookingDeadlines,
  findTypeACandidates,
  findTypeBCandidates,
  findUnhealthy,
  findZoneAlertContext,
  loadDriveTimeMap,
} from "./rescue.repository";

/** Serializes plan generation and decisions for one zone alert until the transaction ends. */
export async function lockRescue(tx: DbLike, zoneAlertId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`rescue:${zoneAlertId}`}))`);
}

/**
 * The failed zone, its trip and the cargo still to rescue. Null when there is
 * nothing to plan against (no open cooling failure or no active trip).
 */
export async function findStranded(tx: DbLike, zoneAlertId: string) {
  const alert = await findZoneAlertContext(tx, zoneAlertId);
  if (alert?.type !== "cooling_failure" || alert.status !== "open") {
    return null;
  }
  const strandedTrip = await findStrandedTrip(tx, alert.truckId);
  // BR-51: planning never runs without the spoilage clock, so a missing limit
  // is a data problem and nothing is planned against it.
  if (!strandedTrip || alert.spoilageLimitMinutes === null) {
    return null;
  }
  const cargo = await findStrandedCargo(tx, alert.zoneId, strandedTrip.id);
  return { alert, spoilageLimitMinutes: alert.spoilageLimitMinutes, strandedTrip, cargo };
}

/** {@link findStranded} with the timing context. Null when no cargo is left to rescue. */
export async function loadRescueSituation(tx: DbLike, zoneAlertId: string) {
  const stranded = await findStranded(tx, zoneAlertId);
  if (!stranded || stranded.cargo.length === 0) {
    return null;
  }
  const { alert, strandedTrip, cargo, spoilageLimitMinutes } = stranded;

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
  const context: RescueContext = {
    now,
    transferMinutes: TRANSFER_MINUTES,
    driveTime,
    strandedOriginHubId: strandedTrip.originHubId,
    strandedElapsed,
    strandedLegMinutes,
    remainingLegMinutes: (1 - strandedElapsed) * strandedLegMinutes,
    remainingSpoilageMinutes:
      (alert.openedAt.getTime() + spoilageLimitMinutes * 60_000 - now.getTime()) / 60_000,
    earliestStrandedLatestArrivalAt: new Date(
      Math.min(...cargo.map((row) => row.latestArrivalAt.getTime())),
    ),
  };

  return {
    alert,
    strandedTrip,
    cargo,
    palletCount: cargo.reduce((sum, row) => sum + row.palletCount, 0),
    context,
  };
}

export type RescueSituation = NonNullable<Awaited<ReturnType<typeof loadRescueSituation>>>;

/**
 * Every truck a rescue of this cargo may use, before time limits: right
 * class, free slots, heading to the destination or empty standby (BR-25), and
 * healthy (BR-78). Plans and overrides share this list.
 */
export async function findEligibleCandidates(
  tx: DbLike,
  situation: RescueSituation,
): Promise<RawRescueCandidate[]> {
  const { alert, strandedTrip } = situation;
  const [typeA, typeB, unhealthy] = await Promise.all([
    findTypeACandidates(tx, {
      temperatureClassId: alert.temperatureClassId,
      destinationHubId: strandedTrip.destinationHubId,
      excludeTruckId: alert.truckId,
      excludeTripId: strandedTrip.id,
    }),
    findTypeBCandidates(tx, alert.temperatureClassId),
    findUnhealthy(tx),
  ]);
  const healthy = (row: { truckId: string; zoneId: string }) =>
    !unhealthy.truckIds.has(row.truckId) && !unhealthy.zoneIds.has(row.zoneId);

  const candidates: RawRescueCandidate[] = [];
  for (const row of typeA.filter(healthy)) {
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
    candidates.push({
      truckId: row.truckId,
      tripId: row.tripId,
      zoneId: row.zoneId,
      freeSlots: row.freeSlots,
      position,
      ownBookingDeadlines: await findTripOwnBookingDeadlines(tx, row.tripId),
    });
  }
  for (const row of typeB.filter(healthy)) {
    candidates.push({
      truckId: row.truckId,
      tripId: null,
      zoneId: row.zoneId,
      freeSlots: row.freeSlots,
      position: { kind: "hub", hubId: row.standbyHubId },
      ownBookingDeadlines: [],
    });
  }
  return candidates;
}
