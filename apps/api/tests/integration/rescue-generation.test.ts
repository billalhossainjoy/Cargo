import { and, eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { loadEnv } from "../../src/config/env";
import { createDb } from "../../src/lib/db";
import { emergencyCases, zoneAlerts } from "../../src/modules/alerts/alerts.schema";
import { auditEntries } from "../../src/modules/audit/audit.schema";
import {
  bookingAllocations,
  bookings,
  tripZoneCapacity,
} from "../../src/modules/booking/booking.schema";
import { events } from "../../src/modules/events/events.schema";
import { generateRescuePlan } from "../../src/modules/rescue";
import { rescuePlanLegs, rescuePlans } from "../../src/modules/rescue/rescue.schema";
import {
  hubDriveTimes,
  hubs,
  temperatureClasses,
  trips,
  trucks,
  zones,
} from "../../src/modules/trucks/trucks.schema";

const db = createDb(loadEnv().DATABASE_URL);

afterAll(async () => {
  await db.$client.end();
});

async function seedHub() {
  const [hub] = await db
    .insert(hubs)
    .values({ name: `hub-${crypto.randomUUID()}` })
    .returning();
  return hub?.id ?? "";
}

/** Inserts both directions (BR-7: seeded both ways, same as production). */
async function seedDriveTime(fromHubId: string, toHubId: string, minutes: number) {
  await db.insert(hubDriveTimes).values([
    { fromHubId, toHubId, minutes },
    { fromHubId: toHubId, toHubId: fromHubId, minutes },
  ]);
}

async function seedClass(spoilageLimitMinutes: number | null) {
  const [row] = await db
    .insert(temperatureClasses)
    .values({ name: `class-${crypto.randomUUID()}`, minTemp: 2, maxTemp: 8, spoilageLimitMinutes })
    .returning();
  return row?.id ?? "";
}

async function seedTruck(standbyHubId: string | null = null) {
  const [truck] = await db
    .insert(trucks)
    .values({ name: `truck-${crypto.randomUUID()}`, standbyHubId })
    .returning();
  return truck?.id ?? "";
}

async function seedZone(truckId: string, temperatureClassId: string, slotCount: number) {
  const [zone] = await db
    .insert(zones)
    .values({ truckId, temperatureClassId, slotCount })
    .returning();
  return zone?.id ?? "";
}

async function seedTrip(params: {
  truckId: string;
  originHubId: string;
  destinationHubId: string;
  departsAt: Date;
  arrivesAt: Date;
  status?: "scheduled" | "in_transit" | "broken_down" | "completed";
}) {
  const [trip] = await db
    .insert(trips)
    .values({ ...params, status: params.status ?? "scheduled" })
    .returning();
  return trip?.id ?? "";
}

async function seedCapacity(tripId: string, zoneId: string, slotCount: number, bookedSlots = 0) {
  await db.insert(tripZoneCapacity).values({ tripId, zoneId, slotCount, bookedSlots });
}

async function seedZoneAlert(params: {
  zoneId: string;
  truckId: string;
  openedAt?: Date;
  type?: "warning" | "cooling_failure";
  status?: "open" | "cleared";
}) {
  const [emergencyCase] = await db
    .insert(emergencyCases)
    .values({ truckId: params.truckId })
    .returning();
  const [alert] = await db
    .insert(zoneAlerts)
    .values({
      caseId: emergencyCase?.id ?? "",
      zoneId: params.zoneId,
      type: params.type ?? "cooling_failure",
      status: params.status ?? "open",
      openedAt: params.openedAt ?? new Date(),
    })
    .returning();
  return { caseId: emergencyCase?.id ?? "", zoneAlertId: alert?.id ?? "" };
}

async function seedBooking(params: {
  temperatureClassId: string;
  originHubId: string;
  destinationHubId: string;
  palletCount: number;
  latestArrivalAt: Date;
  tripId: string;
  zoneId: string;
  status?: "confirmed" | "in_transit" | "delivered" | "cancelled";
}) {
  const [booking] = await db
    .insert(bookings)
    .values({
      customerName: `Customer ${crypto.randomUUID()}`,
      temperatureClassId: params.temperatureClassId,
      palletCount: params.palletCount,
      originHubId: params.originHubId,
      destinationHubId: params.destinationHubId,
      latestArrivalAt: params.latestArrivalAt,
      erpOrderReference: `erp-${crypto.randomUUID()}`,
      status: params.status ?? "confirmed",
    })
    .returning();
  await db.insert(bookingAllocations).values({
    bookingId: booking?.id ?? "",
    tripId: params.tripId,
    zoneId: params.zoneId,
    palletCount: params.palletCount,
  });
  return booking?.id ?? "";
}

/** A stranded truck/trip/zone/alert/booking, with its own origin/destination hubs. */
async function seedStranded(params: {
  temperatureClassId: string;
  spoilageOpenedAt?: Date;
  palletCount?: number;
  latestArrivalAt?: Date;
  elapsedMinutesIntoLeg?: number;
  legMinutes?: number;
}) {
  const originHubId = await seedHub();
  const destinationHubId = await seedHub();
  const legMinutes = params.legMinutes ?? 60;
  await seedDriveTime(originHubId, destinationHubId, legMinutes);
  const truckId = await seedTruck();
  const elapsed = params.elapsedMinutesIntoLeg ?? legMinutes / 2;
  const departsAt = new Date(Date.now() - elapsed * 60_000);
  const arrivesAt = new Date(departsAt.getTime() + legMinutes * 60_000);
  const tripId = await seedTrip({
    truckId,
    originHubId,
    destinationHubId,
    departsAt,
    arrivesAt,
    status: "in_transit",
  });
  const zoneId = await seedZone(truckId, params.temperatureClassId, 10);
  const { zoneAlertId, caseId } = await seedZoneAlert({
    zoneId,
    truckId,
    openedAt: params.spoilageOpenedAt ?? new Date(),
  });
  await seedBooking({
    temperatureClassId: params.temperatureClassId,
    originHubId,
    destinationHubId,
    palletCount: params.palletCount ?? 4,
    latestArrivalAt: params.latestArrivalAt ?? new Date(Date.now() + 1_000 * 60_000),
    tripId,
    zoneId,
  });
  return {
    originHubId,
    destinationHubId,
    truckId,
    tripId,
    zoneId,
    zoneAlertId,
    caseId,
    legMinutes,
  };
}

async function currentPlanWithLegs(zoneAlertId: string) {
  const [plan] = await db
    .select()
    .from(rescuePlans)
    .where(and(eq(rescuePlans.zoneAlertId, zoneAlertId), eq(rescuePlans.status, "current")));
  if (!plan) {
    return { plan: undefined, legs: [] };
  }
  const legs = await db
    .select()
    .from(rescuePlanLegs)
    .where(eq(rescuePlanLegs.rescuePlanId, plan.id));
  return { plan, legs };
}

describe("generateRescuePlan (T37-T40)", () => {
  it("never runs for a zone alert that hasn't escalated to a declared cooling failure (BR-51)", async () => {
    const classId = await seedClass(60);
    const { zoneAlertId } = await seedStranded({ temperatureClassId: classId });
    // Revert the seeded alert back to a plain warning.
    await db.update(zoneAlerts).set({ type: "warning" }).where(eq(zoneAlerts.id, zoneAlertId));

    await generateRescuePlan(db, zoneAlertId);

    const { plan } = await currentPlanWithLegs(zoneAlertId);
    expect(plan).toBeUndefined();
  });

  it("computes BR-24/BR-52's drive-time interpolation for an in-transit candidate and builds a full plan", async () => {
    const classId = await seedClass(500);
    const stranded = await seedStranded({
      temperatureClassId: classId,
      legMinutes: 60,
      elapsedMinutesIntoLeg: 30,
      palletCount: 4,
    });

    // Candidate: in transit on its own 80-minute leg (CX -> stranded's destination),
    // 40 minutes in (elapsed 0.5). Distance to the stranded origin is then
    // (1 - 0.5) * 80 + driveTime(destination, strandedOrigin).
    const candidateOriginHubId = await seedHub();
    await seedDriveTime(candidateOriginHubId, stranded.destinationHubId, 80);
    const candidateTruckId = await seedTruck();
    const candidateDepartsAt = new Date(Date.now() - 40 * 60_000);
    const candidateArrivesAt = new Date(candidateDepartsAt.getTime() + 80 * 60_000);
    const candidateTripId = await seedTrip({
      truckId: candidateTruckId,
      originHubId: candidateOriginHubId,
      destinationHubId: stranded.destinationHubId,
      departsAt: candidateDepartsAt,
      arrivesAt: candidateArrivesAt,
      status: "in_transit",
    });
    const candidateZoneId = await seedZone(candidateTruckId, classId, 10);
    await seedCapacity(candidateTripId, candidateZoneId, 10, 0);

    const genStartedAt = Date.now();
    await generateRescuePlan(db, stranded.zoneAlertId);

    const { plan, legs } = await currentPlanWithLegs(stranded.zoneAlertId);
    expect(plan?.fullyCovered).toBe(true);
    expect(plan?.truckCount).toBe(1);
    expect(legs).toHaveLength(1);
    const leg = legs[0];
    expect(leg?.truckId).toBe(candidateTruckId);
    expect(leg?.palletCount).toBe(4);
    // distanceToStrandedOrigin = 0.5 * 80 + driveTime(dest, strandedOrigin=60) = 40 + 60 = 100
    // driveTimeToCargo = 100 + strandedElapsed(0.5) * strandedLeg(60) = 100 + 30 = 130
    expect(leg?.driveTimeMinutes).toBeGreaterThanOrEqual(129);
    expect(leg?.driveTimeMinutes).toBeLessThanOrEqual(131);
    // deliversAt = now + (130 + 20 transfer + remainingLeg(30)) minutes = now + 180 minutes
    const expectedDeliversAt = genStartedAt + 180 * 60_000;
    expect(Math.abs((leg?.deliversAt.getTime() ?? 0) - expectedDeliversAt)).toBeLessThan(10_000);
    expect(leg?.late).toBe(false);
    expect(plan?.late).toBe(false);

    // BR-31: generating a plan changes no row in trip_zone_capacity,
    // booking_allocations, zones, or trips.
    const [capacityAfter] = await db
      .select()
      .from(tripZoneCapacity)
      .where(eq(tripZoneCapacity.tripId, candidateTripId));
    expect(capacityAfter?.bookedSlots).toBe(0);
    const allocationsAfter = await db
      .select()
      .from(bookingAllocations)
      .where(eq(bookingAllocations.tripId, stranded.tripId));
    expect(allocationsAfter).toHaveLength(1);
    const [strandedTripAfter] = await db.select().from(trips).where(eq(trips.id, stranded.tripId));
    expect(strandedTripAfter?.status).toBe("in_transit");
    const [strandedZoneAfter] = await db.select().from(zones).where(eq(zones.id, stranded.zoneId));
    expect(strandedZoneAfter?.status).toBe("ok");
  });

  it("excludes a candidate of the wrong temperature class and one with no free matching slots (BR-25, BR-3)", async () => {
    const classId = await seedClass(500);
    const wrongClassId = await seedClass(500);
    const stranded = await seedStranded({ temperatureClassId: classId, palletCount: 2 });

    // Wrong class, otherwise perfect.
    const wrongClassTruckId = await seedTruck();
    const wrongClassTripId = await seedTrip({
      truckId: wrongClassTruckId,
      originHubId: stranded.originHubId,
      destinationHubId: stranded.destinationHubId,
      departsAt: new Date(Date.now() + 10 * 60_000),
      arrivesAt: new Date(Date.now() + 70 * 60_000),
    });
    const wrongClassZoneId = await seedZone(wrongClassTruckId, wrongClassId, 10);
    await seedCapacity(wrongClassTripId, wrongClassZoneId, 10, 0);

    // Matching class, but fully booked (no free slots).
    const fullTruckId = await seedTruck();
    const fullTripId = await seedTrip({
      truckId: fullTruckId,
      originHubId: stranded.originHubId,
      destinationHubId: stranded.destinationHubId,
      departsAt: new Date(Date.now() + 10 * 60_000),
      arrivesAt: new Date(Date.now() + 70 * 60_000),
    });
    const fullZoneId = await seedZone(fullTruckId, classId, 5);
    await seedCapacity(fullTripId, fullZoneId, 5, 5);

    // The one valid candidate: standby, matching class.
    const standbyHubId = await seedHub();
    await seedDriveTime(standbyHubId, stranded.originHubId, 20);
    const standbyTruckId = await seedTruck(standbyHubId);
    await seedZone(standbyTruckId, classId, 10);

    await generateRescuePlan(db, stranded.zoneAlertId);

    const { plan, legs } = await currentPlanWithLegs(stranded.zoneAlertId);
    expect(plan?.fullyCovered).toBe(true);
    expect(legs).toHaveLength(1);
    expect(legs[0]?.truckId).toBe(standbyTruckId);
  });

  it("excludes a candidate whose detour would push one of its own bookings past its own latest acceptable arrival (BR-26, BR-53)", async () => {
    const classId = await seedClass(500);
    const stranded = await seedStranded({ temperatureClassId: classId, palletCount: 2 });

    // A scheduled candidate with plenty of free slots, but one of its own
    // existing bookings has a very tight deadline the detour would blow past.
    const candidateTruckId = await seedTruck();
    const candidateOriginHubId = await seedHub();
    await seedDriveTime(candidateOriginHubId, stranded.originHubId, 5);
    const candidateTripId = await seedTrip({
      truckId: candidateTruckId,
      originHubId: candidateOriginHubId,
      destinationHubId: stranded.destinationHubId,
      departsAt: new Date(Date.now() + 10 * 60_000),
      arrivesAt: new Date(Date.now() + 70 * 60_000),
    });
    const candidateZoneId = await seedZone(candidateTruckId, classId, 10);
    await seedCapacity(candidateTripId, candidateZoneId, 10, 0);
    await seedBooking({
      temperatureClassId: classId,
      originHubId: candidateOriginHubId,
      destinationHubId: stranded.destinationHubId,
      palletCount: 1,
      latestArrivalAt: new Date(Date.now() + 5 * 60_000),
      tripId: candidateTripId,
      zoneId: candidateZoneId,
    });

    await generateRescuePlan(db, stranded.zoneAlertId);

    const { plan } = await currentPlanWithLegs(stranded.zoneAlertId);
    expect(plan).toBeUndefined();

    const [auditEntry] = await db
      .select()
      .from(auditEntries)
      .where(
        and(
          eq(auditEntries.entityId, stranded.zoneAlertId),
          eq(auditEntries.category, "rescue_plan"),
        ),
      );
    expect(auditEntry).toBeDefined();
    const [event] = await db
      .select()
      .from(events)
      .where(and(eq(events.entityId, stranded.zoneAlertId), eq(events.entityType, "rescue-plan")));
    expect(event?.payload).toMatchObject({ critical: true });
  });

  it("excludes a candidate too far away to fit within the zone's remaining spoilage time (BR-23, BR-27)", async () => {
    const classId = await seedClass(40); // short spoilage window
    const stranded = await seedStranded({
      temperatureClassId: classId,
      spoilageOpenedAt: new Date(),
      palletCount: 2,
    });

    // Standby candidate far enough away that drive time + 20min transfer
    // exceeds the ~40 minute remaining spoilage window.
    const standbyHubId = await seedHub();
    await seedDriveTime(standbyHubId, stranded.originHubId, 100);
    const standbyTruckId = await seedTruck(standbyHubId);
    await seedZone(standbyTruckId, classId, 10);

    await generateRescuePlan(db, stranded.zoneAlertId);

    const { plan } = await currentPlanWithLegs(stranded.zoneAlertId);
    expect(plan).toBeUndefined();
  });

  it("produces a late-flagged plan rather than excluding it (BR-29)", async () => {
    const classId = await seedClass(500);
    const stranded = await seedStranded({
      temperatureClassId: classId,
      palletCount: 2,
      // The stranded cargo's own deadline is soon — any reasonable rescue
      // will deliver after it.
      latestArrivalAt: new Date(Date.now() + 5 * 60_000),
    });

    const standbyHubId = await seedHub();
    await seedDriveTime(standbyHubId, stranded.originHubId, 20);
    const standbyTruckId = await seedTruck(standbyHubId);
    await seedZone(standbyTruckId, classId, 10);

    await generateRescuePlan(db, stranded.zoneAlertId);

    const { plan, legs } = await currentPlanWithLegs(stranded.zoneAlertId);
    expect(plan?.fullyCovered).toBe(true);
    expect(plan?.late).toBe(true);
    expect(legs[0]?.late).toBe(true);
    expect(legs[0]?.truckId).toBe(standbyTruckId);
  });

  it("splits across the fewest trucks needed and tie-breaks ranking by lower truck ID (BR-28, BR-30, BR-54)", async () => {
    const classId = await seedClass(500);
    const stranded = await seedStranded({ temperatureClassId: classId, palletCount: 5 });

    // Two candidates with identical drive time and on-time status (a tie on
    // BR-30's first two criteria) and too few free slots each to cover the
    // whole 5 pallets alone, forcing a split; a third, slower candidate is
    // never needed.
    const hubA = await seedHub();
    await seedDriveTime(hubA, stranded.originHubId, 50);
    const truckOneId = await seedTruck(hubA);
    await seedZone(truckOneId, classId, 3);
    const truckTwoId = await seedTruck(hubA);
    await seedZone(truckTwoId, classId, 3);

    const farHubId = await seedHub();
    await seedDriveTime(farHubId, stranded.originHubId, 500);
    const slowTruckId = await seedTruck(farHubId);
    await seedZone(slowTruckId, classId, 10);

    await generateRescuePlan(db, stranded.zoneAlertId);

    const { plan, legs } = await currentPlanWithLegs(stranded.zoneAlertId);
    expect(plan?.fullyCovered).toBe(true);
    expect(plan?.truckCount).toBe(2);
    expect(legs).toHaveLength(2);
    const totalPallets = legs.reduce((sum, leg) => sum + leg.palletCount, 0);
    expect(totalPallets).toBe(5);
    expect(legs.every((leg) => leg.truckId === truckOneId || leg.truckId === truckTwoId)).toBe(
      true,
    );

    // BR-54: tied on reach time and on-time status, so the lower truck ID
    // ranks first and is greedily given its full free capacity (3 pallets)
    // before the other takes the remainder (2).
    const [firstRankedId, secondRankedId] = [truckOneId, truckTwoId].sort((a, b) =>
      a < b ? -1 : 1,
    );
    const lowerLeg = legs.find((leg) => leg.truckId === firstRankedId);
    const higherLeg = legs.find((leg) => leg.truckId === secondRankedId);
    expect(lowerLeg?.palletCount).toBe(3);
    expect(higherLeg?.palletCount).toBe(2);
  });

  it("generates the best partial plan when some but not all pallets can be covered, leaving the zone critical (BR-32)", async () => {
    const classId = await seedClass(500);
    const stranded = await seedStranded({ temperatureClassId: classId, palletCount: 5 });

    const hubId = await seedHub();
    await seedDriveTime(hubId, stranded.originHubId, 20);
    const truckId = await seedTruck(hubId);
    await seedZone(truckId, classId, 2); // only 2 of the 5 pallets fit

    await generateRescuePlan(db, stranded.zoneAlertId);

    const { plan, legs } = await currentPlanWithLegs(stranded.zoneAlertId);
    expect(plan?.fullyCovered).toBe(false);
    expect(legs).toHaveLength(1);
    expect(legs[0]?.palletCount).toBe(2);
  });

  it("produces no plan row at all when zero candidates qualify, leaving the zone critical with nothing to show (BR-32)", async () => {
    const classId = await seedClass(500);
    const stranded = await seedStranded({ temperatureClassId: classId, palletCount: 3 });

    await generateRescuePlan(db, stranded.zoneAlertId);

    const { plan, legs } = await currentPlanWithLegs(stranded.zoneAlertId);
    expect(plan).toBeUndefined();
    expect(legs).toHaveLength(0);
  });

  it("supersedes the previous current plan rather than deleting it, keeping it for the audit trail (BR-31, BR-38)", async () => {
    const classId = await seedClass(500);
    const stranded = await seedStranded({ temperatureClassId: classId, palletCount: 3 });

    // First generation: no candidate yet, so no row at all.
    await generateRescuePlan(db, stranded.zoneAlertId);
    const before = await currentPlanWithLegs(stranded.zoneAlertId);
    expect(before.plan).toBeUndefined();

    // A qualifying candidate now exists; regenerate.
    const hubId = await seedHub();
    await seedDriveTime(hubId, stranded.originHubId, 20);
    const truckId = await seedTruck(hubId);
    await seedZone(truckId, classId, 10);
    await generateRescuePlan(db, stranded.zoneAlertId);

    const after = await currentPlanWithLegs(stranded.zoneAlertId);
    expect(after.plan?.fullyCovered).toBe(true);

    // An unchanged result keeps the same plan (BR-66).
    const firstPlanId = after.plan?.id ?? "";
    await generateRescuePlan(db, stranded.zoneAlertId);
    expect((await currentPlanWithLegs(stranded.zoneAlertId)).plan?.id).toBe(firstPlanId);

    // A changed result supersedes the old plan rather than deleting it.
    const nearerHubId = await seedHub();
    await seedDriveTime(nearerHubId, stranded.originHubId, 1);
    await seedZone(await seedTruck(nearerHubId), classId, 10);
    await generateRescuePlan(db, stranded.zoneAlertId);
    const final = await currentPlanWithLegs(stranded.zoneAlertId);
    expect(final.plan?.id).not.toBe(firstPlanId);

    const [supersededRow] = await db
      .select()
      .from(rescuePlans)
      .where(eq(rescuePlans.id, firstPlanId));
    expect(supersededRow?.status).toBe("superseded");
  });
});
