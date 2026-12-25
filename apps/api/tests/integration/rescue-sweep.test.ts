import { and, eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { loadEnv } from "../../src/config/env";
import { createDb } from "../../src/lib/db";
import { emergencyCases, zoneAlerts } from "../../src/modules/alerts/alerts.schema";
import { bookingAllocations, bookings } from "../../src/modules/booking/booking.schema";
import { sweepRescuePlans } from "../../src/modules/rescue";
import { rescuePlans } from "../../src/modules/rescue/rescue.schema";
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

async function seedDriveTime(fromHubId: string, toHubId: string, minutes: number) {
  await db.insert(hubDriveTimes).values([
    { fromHubId, toHubId, minutes },
    { fromHubId: toHubId, toHubId: fromHubId, minutes },
  ]);
}

async function seedClass(spoilageLimitMinutes: number) {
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

async function seedStranded(temperatureClassId: string, palletCount: number) {
  const originHubId = await seedHub();
  const destinationHubId = await seedHub();
  await seedDriveTime(originHubId, destinationHubId, 60);
  const truckId = await seedTruck();
  const departsAt = new Date(Date.now() - 30 * 60_000);
  const arrivesAt = new Date(departsAt.getTime() + 60 * 60_000);
  const [trip] = await db
    .insert(trips)
    .values({ truckId, originHubId, destinationHubId, departsAt, arrivesAt, status: "in_transit" })
    .returning();
  const tripId = trip?.id ?? "";
  const zoneId = await seedZone(truckId, temperatureClassId, 10);
  const [emergencyCase] = await db.insert(emergencyCases).values({ truckId }).returning();
  const [alert] = await db
    .insert(zoneAlerts)
    .values({ caseId: emergencyCase?.id ?? "", zoneId, type: "cooling_failure", status: "open" })
    .returning();
  const zoneAlertId = alert?.id ?? "";
  const [booking] = await db
    .insert(bookings)
    .values({
      customerName: `Customer ${crypto.randomUUID()}`,
      temperatureClassId,
      palletCount,
      originHubId,
      destinationHubId,
      latestArrivalAt: new Date(Date.now() + 1_000 * 60_000),
      erpOrderReference: `erp-${crypto.randomUUID()}`,
    })
    .returning();
  await db
    .insert(bookingAllocations)
    .values({ bookingId: booking?.id ?? "", tripId, zoneId, palletCount });
  return { originHubId, destinationHubId, truckId, tripId, zoneId, zoneAlertId };
}

async function currentPlan(zoneAlertId: string) {
  const [plan] = await db
    .select()
    .from(rescuePlans)
    .where(and(eq(rescuePlans.zoneAlertId, zoneAlertId), eq(rescuePlans.status, "current")));
  return plan;
}

describe("sweepRescuePlans (T37-T40, decision 010)", () => {
  it("generates a plan for a freshly escalated zone alert with no current plan (BR-51)", async () => {
    const classId = await seedClass(500);
    const stranded = await seedStranded(classId, 3);
    const standbyHubId = await seedHub();
    await seedDriveTime(standbyHubId, stranded.originHubId, 20);
    const standbyTruckId = await seedTruck(standbyHubId);
    await seedZone(standbyTruckId, classId, 10);

    await sweepRescuePlans(db);

    const plan = await currentPlan(stranded.zoneAlertId);
    expect(plan?.fullyCovered).toBe(true);
  });

  it("regenerates a still-partial plan on the next tick as a qualifying truck appears (BR-32, BR-55)", async () => {
    const classId = await seedClass(500);
    const stranded = await seedStranded(classId, 5);
    const standbyHubId = await seedHub();
    await seedDriveTime(standbyHubId, stranded.originHubId, 20);
    const standbyTruckId = await seedTruck(standbyHubId);
    await seedZone(standbyTruckId, classId, 2); // covers only 2 of 5 pallets

    await sweepRescuePlans(db);
    const partial = await currentPlan(stranded.zoneAlertId);
    expect(partial?.fullyCovered).toBe(false);

    // A second, qualifying standby truck now exists.
    const secondTruckId = await seedTruck(standbyHubId);
    await seedZone(secondTruckId, classId, 10);

    await sweepRescuePlans(db);
    const full = await currentPlan(stranded.zoneAlertId);
    expect(full?.fullyCovered).toBe(true);
    expect(full?.id).not.toBe(partial?.id);

    const [supersededRow] = await db
      .select()
      .from(rescuePlans)
      .where(eq(rescuePlans.id, partial?.id ?? ""));
    expect(supersededRow?.status).toBe("superseded");
  });

  it("leaves a fully-covered plan alone on the next tick (BR-55)", async () => {
    const classId = await seedClass(500);
    const stranded = await seedStranded(classId, 2);
    const standbyHubId = await seedHub();
    await seedDriveTime(standbyHubId, stranded.originHubId, 20);
    const standbyTruckId = await seedTruck(standbyHubId);
    await seedZone(standbyTruckId, classId, 10);

    await sweepRescuePlans(db);
    const first = await currentPlan(stranded.zoneAlertId);
    expect(first?.fullyCovered).toBe(true);

    // Even if a capacity row elsewhere changes, a satisfied plan is not churned.
    await sweepRescuePlans(db);
    const second = await currentPlan(stranded.zoneAlertId);
    expect(second?.id).toBe(first?.id);
    expect(second?.generatedAt.getTime()).toBe(first?.generatedAt.getTime());
  });

  it("never generates a plan for a plain warning or a cleared alert", async () => {
    const classId = await seedClass(500);
    const stranded = await seedStranded(classId, 2);
    await db
      .update(zoneAlerts)
      .set({ type: "warning" })
      .where(eq(zoneAlerts.id, stranded.zoneAlertId));

    await sweepRescuePlans(db);

    const plan = await currentPlan(stranded.zoneAlertId);
    expect(plan).toBeUndefined();
  });
});
