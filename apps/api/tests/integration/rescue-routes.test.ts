import { rescuePlansResponseSchema } from "@cargo/shared";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { loadEnv } from "../../src/config/env";
import { createDb } from "../../src/lib/db";
import { emergencyCases, zoneAlerts } from "../../src/modules/alerts/alerts.schema";
import { bookingAllocations, bookings } from "../../src/modules/booking/booking.schema";
import { generateRescuePlan } from "../../src/modules/rescue";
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

async function seedScenario(options: { withQualifyingCandidate: boolean }) {
  const [temperatureClass] = await db
    .insert(temperatureClasses)
    .values({
      name: `class-${crypto.randomUUID()}`,
      minTemp: 2,
      maxTemp: 8,
      spoilageLimitMinutes: 500,
    })
    .returning();
  const classId = temperatureClass?.id ?? "";
  const originHubId = await seedHub();
  const destinationHubId = await seedHub();
  await seedDriveTime(originHubId, destinationHubId, 60);
  const [truck] = await db
    .insert(trucks)
    .values({ name: `truck-${crypto.randomUUID()}` })
    .returning();
  const truckId = truck?.id ?? "";
  const departsAt = new Date(Date.now() - 30 * 60_000);
  const arrivesAt = new Date(departsAt.getTime() + 60 * 60_000);
  const [trip] = await db
    .insert(trips)
    .values({ truckId, originHubId, destinationHubId, departsAt, arrivesAt, status: "in_transit" })
    .returning();
  const tripId = trip?.id ?? "";
  const [zone] = await db
    .insert(zones)
    .values({ truckId, temperatureClassId: classId, slotCount: 10 })
    .returning();
  const zoneId = zone?.id ?? "";
  const [emergencyCase] = await db.insert(emergencyCases).values({ truckId }).returning();
  const caseId = emergencyCase?.id ?? "";
  const [alert] = await db
    .insert(zoneAlerts)
    .values({ caseId, zoneId, type: "cooling_failure", status: "open" })
    .returning();
  const zoneAlertId = alert?.id ?? "";
  const [booking] = await db
    .insert(bookings)
    .values({
      customerName: `Customer ${crypto.randomUUID()}`,
      temperatureClassId: classId,
      palletCount: 3,
      originHubId,
      destinationHubId,
      latestArrivalAt: new Date(Date.now() + 1_000 * 60_000),
      erpOrderReference: `erp-${crypto.randomUUID()}`,
    })
    .returning();
  await db
    .insert(bookingAllocations)
    .values({ bookingId: booking?.id ?? "", tripId, zoneId, palletCount: 3 });

  if (options.withQualifyingCandidate) {
    const standbyHubId = await seedHub();
    await seedDriveTime(standbyHubId, originHubId, 20);
    const [standbyTruck] = await db
      .insert(trucks)
      .values({ name: `truck-${crypto.randomUUID()}`, standbyHubId })
      .returning();
    await db
      .insert(zones)
      .values({ truckId: standbyTruck?.id ?? "", temperatureClassId: classId, slotCount: 10 });
  }

  return { caseId, zoneAlertId, zoneId };
}

async function getRescuePlans(caseId: string) {
  const response = await createApp(db).request(`/api/emergency-cases/${caseId}/rescue-plans`);
  const raw = await response.json();
  return { status: response.status, body: rescuePlansResponseSchema.parse(raw) };
}

describe("GET /api/emergency-cases/:id/rescue-plans", () => {
  it("shows a zone with no qualifying candidate as critical with no plan (BR-32)", async () => {
    const { caseId, zoneAlertId, zoneId } = await seedScenario({ withQualifyingCandidate: false });
    await generateRescuePlan(db, zoneAlertId);

    const { status, body } = await getRescuePlans(caseId);
    expect(status).toBe(200);
    expect(body).toHaveLength(1);
    expect(body[0]).toMatchObject({ zoneAlertId, zoneId, critical: true, plan: null });
  });

  it("shows the current full plan with its legs, matching the shared contract (BR-28, BR-31)", async () => {
    const { caseId, zoneAlertId, zoneId } = await seedScenario({ withQualifyingCandidate: true });
    await generateRescuePlan(db, zoneAlertId);

    const { status, body } = await getRescuePlans(caseId);
    expect(status).toBe(200);
    expect(body).toHaveLength(1);
    const entry = body[0];
    expect(entry).toMatchObject({ zoneAlertId, zoneId, critical: false });
    expect(entry?.plan?.fullyCovered).toBe(true);
    expect(entry?.plan?.legs).toHaveLength(1);
    expect(entry?.plan?.legs[0]).toHaveProperty("truckName");
  });

  it("returns an empty list for a case with no open cooling-failure zone alert", async () => {
    const [truck] = await db
      .insert(trucks)
      .values({ name: `truck-${crypto.randomUUID()}` })
      .returning();
    const [emergencyCase] = await db
      .insert(emergencyCases)
      .values({ truckId: truck?.id ?? "" })
      .returning();

    const { status, body } = await getRescuePlans(emergencyCase?.id ?? "");
    expect(status).toBe(200);
    expect(body).toHaveLength(0);
  });
});
