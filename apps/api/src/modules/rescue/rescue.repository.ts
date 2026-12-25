import type { RescuePlansResponse } from "@cargo/shared";
import { and, eq, inArray, isNotNull, ne } from "drizzle-orm";
import type { Db, DbLike } from "../../lib/db";
import { emergencyCases, zoneAlerts } from "../alerts/alerts.schema";
import { bookingAllocations, bookings, tripZoneCapacity } from "../booking/booking.schema";
import { hubDriveTimes, temperatureClasses, trips, trucks, zones } from "../trucks/trucks.schema";
import { rescuePlanLegs, rescuePlans } from "./rescue.schema";
import { computeResultFingerprint } from "./rescue-explanation.engine";
import { rescuePlanExplanations } from "./rescue-explanation.schema";

/**
 * A zone alert's rescue-relevant context: its own clock (`openedAt`,
 * `spoilageLimitMinutes`) and which truck/class it concerns. Returns
 * undefined for an unknown zone alert.
 */
export async function findZoneAlertContext(tx: DbLike, zoneAlertId: string) {
  const [row] = await tx
    .select({
      id: zoneAlerts.id,
      type: zoneAlerts.type,
      status: zoneAlerts.status,
      openedAt: zoneAlerts.openedAt,
      zoneId: zoneAlerts.zoneId,
      truckId: zones.truckId,
      temperatureClassId: zones.temperatureClassId,
      spoilageLimitMinutes: temperatureClasses.spoilageLimitMinutes,
    })
    .from(zoneAlerts)
    .innerJoin(zones, eq(zones.id, zoneAlerts.zoneId))
    .innerJoin(temperatureClasses, eq(temperatureClasses.id, zones.temperatureClassId))
    .where(eq(zoneAlerts.id, zoneAlertId));
  return row;
}

/**
 * The truck's one currently active trip, if any — `in_transit` or already
 * `broken_down` (decision 007), same lookup `alerts.repository.ts` uses
 * internally. A truck has at most one of these at a time.
 */
export async function findStrandedTrip(tx: DbLike, truckId: string) {
  const [row] = await tx
    .select()
    .from(trips)
    .where(and(eq(trips.truckId, truckId), inArray(trips.status, ["in_transit", "broken_down"])));
  return row;
}

/**
 * The stranded zone's own active cargo on this trip (BR-51/Q-66: only the
 * failing zone's cargo, not the truck's whole load) — only `confirmed` or
 * `in_transit` bookings count, the same filter `findAtRiskBookingIds` uses;
 * a cancelled booking has nothing left to rescue.
 */
export async function findStrandedCargo(tx: DbLike, zoneId: string, tripId: string) {
  return tx
    .select({
      palletCount: bookingAllocations.palletCount,
      latestArrivalAt: bookings.latestArrivalAt,
    })
    .from(bookingAllocations)
    .innerJoin(bookings, eq(bookings.id, bookingAllocations.bookingId))
    .where(
      and(
        eq(bookingAllocations.zoneId, zoneId),
        eq(bookingAllocations.tripId, tripId),
        inArray(bookings.status, ["confirmed", "in_transit"]),
      ),
    );
}

/**
 * A type-(a) candidate's own existing bookings' latest acceptable arrivals
 * on its trip (BR-26, BR-53) — every zone on that trip, since diverting the
 * whole truck delays everyone on it. Same active-booking filter as
 * {@link findStrandedCargo}.
 */
export async function findTripOwnBookingDeadlines(tx: DbLike, tripId: string): Promise<Date[]> {
  const rows = await tx
    .select({ latestArrivalAt: bookings.latestArrivalAt })
    .from(bookingAllocations)
    .innerJoin(bookings, eq(bookings.id, bookingAllocations.bookingId))
    .where(
      and(
        eq(bookingAllocations.tripId, tripId),
        inArray(bookings.status, ["confirmed", "in_transit"]),
      ),
    );
  return rows.map((row) => row.latestArrivalAt);
}

export interface TypeACandidateRow {
  tripId: string;
  truckId: string;
  zoneId: string;
  freeSlots: number;
  status: "scheduled" | "in_transit";
  originHubId: string;
  destinationHubId: string;
  departsAt: Date;
  arrivesAt: Date;
}

/**
 * BR-25(a): every other scheduled/in-transit trip heading to the stranded
 * trip's destination hub, with a free slot in a zone of the cargo's exact
 * class.
 */
export async function findTypeACandidates(
  tx: DbLike,
  params: {
    temperatureClassId: string;
    destinationHubId: string;
    excludeTruckId: string;
    excludeTripId: string;
  },
): Promise<TypeACandidateRow[]> {
  const rows = await tx
    .select({
      tripId: trips.id,
      truckId: trips.truckId,
      zoneId: zones.id,
      slotCount: tripZoneCapacity.slotCount,
      bookedSlots: tripZoneCapacity.bookedSlots,
      status: trips.status,
      originHubId: trips.originHubId,
      destinationHubId: trips.destinationHubId,
      departsAt: trips.departsAt,
      arrivesAt: trips.arrivesAt,
    })
    .from(trips)
    .innerJoin(zones, eq(zones.truckId, trips.truckId))
    .innerJoin(
      tripZoneCapacity,
      and(eq(tripZoneCapacity.tripId, trips.id), eq(tripZoneCapacity.zoneId, zones.id)),
    )
    .where(
      and(
        inArray(trips.status, ["scheduled", "in_transit"]),
        eq(trips.destinationHubId, params.destinationHubId),
        eq(zones.temperatureClassId, params.temperatureClassId),
        ne(trips.truckId, params.excludeTruckId),
        ne(trips.id, params.excludeTripId),
      ),
    );

  return rows
    .map((row) => ({
      tripId: row.tripId,
      truckId: row.truckId,
      zoneId: row.zoneId,
      freeSlots: row.slotCount - row.bookedSlots,
      status: row.status as "scheduled" | "in_transit",
      originHubId: row.originHubId,
      destinationHubId: row.destinationHubId,
      departsAt: row.departsAt,
      arrivesAt: row.arrivesAt,
    }))
    .filter((row) => row.freeSlots > 0);
}

export interface TypeBCandidateRow {
  truckId: string;
  standbyHubId: string;
  zoneId: string;
  freeSlots: number;
}

/** BR-25(b): every empty standby truck with a zone of the cargo's exact class — nothing booked yet. */
export async function findTypeBCandidates(
  tx: DbLike,
  temperatureClassId: string,
): Promise<TypeBCandidateRow[]> {
  const rows = await tx
    .select({
      truckId: trucks.id,
      standbyHubId: trucks.standbyHubId,
      zoneId: zones.id,
      slotCount: zones.slotCount,
    })
    .from(trucks)
    .innerJoin(zones, eq(zones.truckId, trucks.id))
    .where(and(isNotNull(trucks.standbyHubId), eq(zones.temperatureClassId, temperatureClassId)));
  return rows
    .filter((row): row is typeof row & { standbyHubId: string } => row.standbyHubId !== null)
    .map((row) => ({
      truckId: row.truckId,
      standbyHubId: row.standbyHubId,
      zoneId: row.zoneId,
      freeSlots: row.slotCount,
    }));
}

/** Every hub-to-hub drive time (BR-7), loaded once per sweep tick's worth of generation. */
export async function loadDriveTimeMap(tx: DbLike): Promise<Map<string, number>> {
  const rows = await tx.select().from(hubDriveTimes);
  return new Map(rows.map((row) => [`${row.fromHubId}:${row.toHubId}`, row.minutes]));
}

export async function findCurrentRescuePlan(tx: DbLike, zoneAlertId: string) {
  const [row] = await tx
    .select()
    .from(rescuePlans)
    .where(and(eq(rescuePlans.zoneAlertId, zoneAlertId), eq(rescuePlans.status, "current")));
  return row;
}

/** BR-31, BR-38: the previous current row is kept, marked superseded, never deleted. */
export async function supersedeCurrentRescuePlan(tx: DbLike, zoneAlertId: string): Promise<void> {
  await tx
    .update(rescuePlans)
    .set({ status: "superseded" })
    .where(and(eq(rescuePlans.zoneAlertId, zoneAlertId), eq(rescuePlans.status, "current")));
}

export interface NewRescuePlanInput {
  zoneAlertId: string;
  fullyCovered: boolean;
  reachMinutes: number;
  truckCount: number;
  late: boolean;
}

export async function insertRescuePlan(tx: DbLike, input: NewRescuePlanInput) {
  const [row] = await tx.insert(rescuePlans).values(input).returning();
  if (!row) {
    throw new Error("Insert into rescue_plans returned no row");
  }
  return row;
}

export interface NewRescuePlanLegInput {
  rescuePlanId: string;
  truckId: string;
  tripId: string | null;
  zoneId: string;
  palletCount: number;
  driveTimeMinutes: number;
  deliversAt: Date;
  late: boolean;
}

export async function insertRescuePlanLegs(
  tx: DbLike,
  legs: NewRescuePlanLegInput[],
): Promise<void> {
  if (legs.length === 0) {
    return;
  }
  await tx.insert(rescuePlanLegs).values(legs);
}

/**
 * Every open `cooling_failure` zone alert that either has no current plan
 * yet, or whose current plan is still partial (BR-51's trigger, BR-55's
 * recompute) — the sweep's candidates for {@link generateRescuePlan}. A
 * zone alert whose current plan is already fully covered is skipped.
 */
export async function findZoneAlertsNeedingRescuePlan(db: Db): Promise<string[]> {
  const rows = await db
    .select({ id: zoneAlerts.id, fullyCovered: rescuePlans.fullyCovered })
    .from(zoneAlerts)
    .leftJoin(
      rescuePlans,
      and(eq(rescuePlans.zoneAlertId, zoneAlerts.id), eq(rescuePlans.status, "current")),
    )
    .where(and(eq(zoneAlerts.type, "cooling_failure"), eq(zoneAlerts.status, "open")));
  return rows.filter((row) => row.fullyCovered !== true).map((row) => row.id);
}

/**
 * One entry per open `cooling_failure` zone alert on the case (BR-51), with
 * its current plan and legs, matching `caseRescuePlanSchema` exactly
 * (`GET /api/emergency-cases/:id/rescue-plans`).
 */
export async function findCaseRescuePlans(db: Db, caseId: string): Promise<RescuePlansResponse> {
  const emergencyCase = await db
    .select({ id: emergencyCases.id })
    .from(emergencyCases)
    .where(eq(emergencyCases.id, caseId));
  if (emergencyCase.length === 0) {
    return [];
  }

  const alerts = await db
    .select({ id: zoneAlerts.id, zoneId: zoneAlerts.zoneId })
    .from(zoneAlerts)
    .where(
      and(
        eq(zoneAlerts.caseId, caseId),
        eq(zoneAlerts.type, "cooling_failure"),
        eq(zoneAlerts.status, "open"),
      ),
    );
  if (alerts.length === 0) {
    return [];
  }

  const alertIds = alerts.map((alert) => alert.id);
  const plans = await db
    .select()
    .from(rescuePlans)
    .where(and(inArray(rescuePlans.zoneAlertId, alertIds), eq(rescuePlans.status, "current")));
  const planIds = plans.map((plan) => plan.id);

  const legs =
    planIds.length === 0
      ? []
      : await db
          .select({
            id: rescuePlanLegs.id,
            rescuePlanId: rescuePlanLegs.rescuePlanId,
            truckId: rescuePlanLegs.truckId,
            truckName: trucks.name,
            tripId: rescuePlanLegs.tripId,
            zoneId: rescuePlanLegs.zoneId,
            palletCount: rescuePlanLegs.palletCount,
            driveTimeMinutes: rescuePlanLegs.driveTimeMinutes,
            deliversAt: rescuePlanLegs.deliversAt,
            late: rescuePlanLegs.late,
          })
          .from(rescuePlanLegs)
          .innerJoin(trucks, eq(trucks.id, rescuePlanLegs.truckId))
          .where(inArray(rescuePlanLegs.rescuePlanId, planIds));

  const legsByPlan = new Map<string, typeof legs>();
  for (const leg of legs) {
    const list = legsByPlan.get(leg.rescuePlanId) ?? [];
    list.push(leg);
    legsByPlan.set(leg.rescuePlanId, list);
  }
  const planByZoneAlert = new Map(plans.map((plan) => [plan.zoneAlertId, plan]));

  // BR-57 to BR-59: each zone alert's current explanation (if any attempt
  // has run for it yet), merged in below the same way as its plan.
  const explanations = await db
    .select()
    .from(rescuePlanExplanations)
    .where(
      and(
        inArray(rescuePlanExplanations.zoneAlertId, alertIds),
        eq(rescuePlanExplanations.status, "current"),
      ),
    );
  const explanationByZoneAlert = new Map(
    explanations.map((explanation) => [explanation.zoneAlertId, explanation]),
  );

  return alerts.map((alert) => {
    const plan = planByZoneAlert.get(alert.id);
    const explanationRow = explanationByZoneAlert.get(alert.id);
    // Text written for an earlier result is never shown under the current plan.
    const matchesPlan =
      explanationRow?.resultFingerprint ===
      computeResultFingerprint(
        plan
          ? {
              outcome: plan.fullyCovered ? "full" : "partial",
              fullyCovered: plan.fullyCovered,
              truckCount: plan.truckCount,
              late: plan.late,
              legs: legsByPlan.get(plan.id) ?? [],
            }
          : { outcome: "none", fullyCovered: null, truckCount: null, late: null, legs: [] },
      );
    const explanation =
      explanationRow && matchesPlan
        ? {
            outcome: explanationRow.outcome,
            status: explanationRow.textStatus,
            summary: explanationRow.summary,
            reason: explanationRow.reason,
            generatedAt: explanationRow.generatedAt,
          }
        : null;

    if (!plan) {
      return {
        zoneAlertId: alert.id,
        zoneId: alert.zoneId,
        critical: true,
        plan: null,
        explanation,
      };
    }
    return {
      zoneAlertId: alert.id,
      zoneId: alert.zoneId,
      critical: !plan.fullyCovered,
      plan: {
        id: plan.id,
        zoneAlertId: plan.zoneAlertId,
        generatedAt: plan.generatedAt,
        fullyCovered: plan.fullyCovered,
        reachMinutes: plan.reachMinutes,
        truckCount: plan.truckCount,
        late: plan.late,
        legs: (legsByPlan.get(plan.id) ?? []).map((leg) => ({
          id: leg.id,
          truckId: leg.truckId,
          truckName: leg.truckName,
          tripId: leg.tripId,
          zoneId: leg.zoneId,
          palletCount: leg.palletCount,
          driveTimeMinutes: leg.driveTimeMinutes,
          deliversAt: leg.deliversAt,
          late: leg.late,
        })),
      },
      explanation,
    };
  });
}
