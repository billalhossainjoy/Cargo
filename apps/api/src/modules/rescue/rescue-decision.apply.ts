import { and, asc, eq, inArray, or, sql } from "drizzle-orm";
import { AppError } from "../../errors/app-error";
import type { DbLike } from "../../lib/db";
import { bookingAllocations, tripZoneCapacity } from "../booking/booking.schema";
import { publishEvent } from "../events";
import { trips, trucks, zones } from "../trucks/trucks.schema";
import { findEligibleCandidates, type RescueSituation } from "./rescue.context";
import { assessCandidate, type CandidateAssessment } from "./rescue.engine";
import { rescueLegs } from "./rescue-decision.schema";

export interface RequestedLeg {
  /** Null for a standby truck, which has no trip yet. */
  tripId: string | null;
  zoneId: string;
  palletCount: number;
}

/** A mandatory rule stopped the rescue; nothing was moved. */
export class RescueRuleError extends AppError {
  constructor(message: string) {
    super(409, message);
  }
}

type CheckedLeg = CandidateAssessment & { palletCount: number };

/** Locks the trucks and capacity rows involved, in a fixed order (decision 002). */
async function lockRescueRows(tx: DbLike, situation: RescueSituation, legs: RequestedLeg[]) {
  const zoneIds = [...new Set(legs.map((leg) => leg.zoneId))];
  const truckRows = await tx
    .select({ truckId: zones.truckId })
    .from(zones)
    .where(inArray(zones.id, zoneIds));
  if (truckRows.length > 0) {
    await tx
      .select()
      .from(trucks)
      .where(
        inArray(
          trucks.id,
          truckRows.map((row) => row.truckId),
        ),
      )
      .orderBy(asc(trucks.id))
      .for("update");
  }
  const pairs = [
    { tripId: situation.strandedTrip.id, zoneId: situation.alert.zoneId },
    ...legs.flatMap((leg) => (leg.tripId ? [{ tripId: leg.tripId, zoneId: leg.zoneId }] : [])),
  ];
  await tx
    .select()
    .from(tripZoneCapacity)
    .where(
      or(
        ...pairs.map((pair) =>
          and(eq(tripZoneCapacity.tripId, pair.tripId), eq(tripZoneCapacity.zoneId, pair.zoneId)),
        ),
      ),
    )
    .orderBy(asc(tripZoneCapacity.tripId), asc(tripZoneCapacity.zoneId))
    .for("update");
}

/**
 * Re-checks every mandatory rule against the current state (BR-31, BR-67,
 * BR-68, BR-78). Only the spoilage limit may be broken, and only when
 * `spoilageReason` is given.
 */
async function checkLegs(
  tx: DbLike,
  situation: RescueSituation,
  requested: RequestedLeg[],
  spoilageReason: string | undefined,
): Promise<CheckedLeg[]> {
  const total = requested.reduce((sum, leg) => sum + leg.palletCount, 0);
  if (total > situation.palletCount) {
    throw new RescueRuleError("More pallets than are left to rescue");
  }
  if (new Set(requested.map((leg) => `${leg.tripId}:${leg.zoneId}`)).size !== requested.length) {
    throw new RescueRuleError("The same truck zone is listed twice");
  }
  const candidates = await findEligibleCandidates(tx, situation);
  return requested.map((leg) => {
    const candidate = candidates.find(
      (item) => item.tripId === leg.tripId && item.zoneId === leg.zoneId,
    );
    if (!candidate) {
      throw new RescueRuleError("A chosen truck is not eligible for this cargo");
    }
    if (leg.palletCount > candidate.freeSlots) {
      throw new RescueRuleError("A chosen truck does not have enough free slots");
    }
    const assessment = assessCandidate(candidate, situation.context);
    if (assessment.breaksOwnDeadline) {
      throw new RescueRuleError("A chosen truck would make its own bookings late");
    }
    if (assessment.breaksSpoilageLimit && !spoilageReason) {
      throw new RescueRuleError(
        "A chosen truck cannot reach the cargo within the spoilage limit; only an override with a written reason may",
      );
    }
    return { ...assessment, palletCount: leg.palletCount };
  });
}

/** The trip a leg's cargo will travel on, creating or updating it (BR-61, BR-62, BR-79). */
async function prepareTrip(
  tx: DbLike,
  situation: RescueSituation,
  leg: CheckedLeg,
  createdTrips: Map<string, string>,
): Promise<string> {
  const now = situation.context.now;
  if (leg.tripId) {
    const [trip] = await tx.select().from(trips).where(eq(trips.id, leg.tripId));
    // A truck already on the road has departed; only its arrival prediction moves.
    await tx
      .update(trips)
      .set(
        trip?.status === "scheduled"
          ? { departsAt: now, predictedArrivalAt: leg.deliversAt, rescueAssigned: true }
          : { predictedArrivalAt: leg.deliversAt },
      )
      .where(eq(trips.id, leg.tripId));
    return leg.tripId;
  }

  const existing = createdTrips.get(leg.truckId);
  if (existing) {
    return existing;
  }
  const [truck] = await tx.select().from(trucks).where(eq(trucks.id, leg.truckId));
  if (!truck?.standbyHubId) {
    throw new RescueRuleError("The standby truck has already been taken");
  }
  const [trip] = await tx
    .insert(trips)
    .values({
      truckId: truck.id,
      originHubId: truck.standbyHubId,
      destinationHubId: situation.strandedTrip.destinationHubId,
      departsAt: now,
      arrivesAt: leg.deliversAt,
      isRescueTrip: true,
    })
    .returning();
  if (!trip) {
    throw new Error("Insert into trips returned no row");
  }
  const truckZones = await tx.select().from(zones).where(eq(zones.truckId, truck.id));
  await tx
    .insert(tripZoneCapacity)
    .values(
      truckZones.map((zone) => ({ tripId: trip.id, zoneId: zone.id, slotCount: zone.slotCount })),
    );
  // BR-80: no longer standby until this trip completes.
  await tx.update(trucks).set({ standbyHubId: null }).where(eq(trucks.id, truck.id));
  createdTrips.set(truck.id, trip.id);
  return trip.id;
}

async function moveSlots(tx: DbLike, tripId: string, zoneId: string, byPalletCount: number) {
  await tx
    .update(tripZoneCapacity)
    .set({ bookedSlots: sql`${tripZoneCapacity.bookedSlots} + ${byPalletCount}` })
    .where(and(eq(tripZoneCapacity.tripId, tripId), eq(tripZoneCapacity.zoneId, zoneId)));
  await publishEvent(tx, {
    entityType: "trip",
    entityId: tripId,
    payload: { freeSlotsChanged: true },
  });
}

/**
 * Moves the cargo onto the requested trucks, all or nothing (BR-28, BR-56).
 * Pallets go in BR-64's order to the soonest truck first, splitting an
 * allocation where needed. Call inside the decision's transaction.
 */
export async function applyRescue(
  tx: DbLike,
  situation: RescueSituation,
  decisionId: string,
  requested: RequestedLeg[],
  spoilageReason?: string,
) {
  await lockRescueRows(tx, situation, requested);
  const legs = await checkLegs(tx, situation, requested, spoilageReason);
  legs.sort(
    (a, b) => a.driveTimeMinutes - b.driveTimeMinutes || a.truckId.localeCompare(b.truckId),
  );

  const cargo = situation.cargo.map((row) => ({ ...row }));
  const createdTrips = new Map<string, string>();
  const applied = [];
  for (const leg of legs) {
    const tripId = await prepareTrip(tx, situation, leg, createdTrips);
    const [rescueLeg] = await tx
      .insert(rescueLegs)
      .values({
        decisionId,
        truckId: leg.truckId,
        tripId,
        zoneId: leg.zoneId,
        palletCount: leg.palletCount,
      })
      .returning();
    if (!rescueLeg) {
      throw new Error("Insert into rescue_legs returned no row");
    }

    let remaining = leg.palletCount;
    while (remaining > 0) {
      const next = cargo[0];
      if (!next) {
        throw new Error("Ran out of cargo while applying a rescue");
      }
      const take = Math.min(remaining, next.palletCount);
      const moved = { tripId, zoneId: leg.zoneId, rescueLegId: rescueLeg.id };
      if (take === next.palletCount) {
        await tx
          .update(bookingAllocations)
          .set(moved)
          .where(eq(bookingAllocations.id, next.allocationId));
        cargo.shift();
      } else {
        next.palletCount -= take;
        await tx
          .update(bookingAllocations)
          .set({ palletCount: next.palletCount })
          .where(eq(bookingAllocations.id, next.allocationId));
        await tx.insert(bookingAllocations).values({
          ...moved,
          bookingId: next.bookingId,
          palletCount: take,
          riskStatus: next.riskStatus,
        });
      }
      await publishEvent(tx, { entityType: "booking", entityId: next.bookingId, payload: {} });
      remaining -= take;
    }

    await moveSlots(tx, situation.strandedTrip.id, situation.alert.zoneId, -leg.palletCount);
    await moveSlots(tx, tripId, leg.zoneId, leg.palletCount);
    applied.push({
      truckId: leg.truckId,
      tripId,
      zoneId: leg.zoneId,
      palletCount: leg.palletCount,
      deliversAt: leg.deliversAt,
      brokeSpoilageLimit: leg.breaksSpoilageLimit,
    });
  }
  return applied;
}
