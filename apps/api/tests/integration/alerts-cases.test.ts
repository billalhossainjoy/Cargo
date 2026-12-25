import { emergencyCaseSchema } from "@cargo/shared";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { loadEnv } from "../../src/config/env";
import { createDb } from "../../src/lib/db";
import {
  emergencyCases,
  zoneAlerts,
  zoneNoSignalWarnings,
} from "../../src/modules/alerts/alerts.schema";
import {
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

async function seedTruckWithZone(options: { spoilageLimitMinutes?: number } = {}) {
  const suffix = crypto.randomUUID();
  const [truck] = await db
    .insert(trucks)
    .values({ name: `truck-${suffix}` })
    .returning();
  const [temperatureClass] = await db
    .insert(temperatureClasses)
    .values({
      name: `chilled-${suffix}`,
      minTemp: 2,
      maxTemp: 8,
      spoilageLimitMinutes: options.spoilageLimitMinutes ?? null,
    })
    .returning();
  const [zone] = await db
    .insert(zones)
    .values({
      truckId: truck?.id ?? "",
      temperatureClassId: temperatureClass?.id ?? "",
      slotCount: 10,
    })
    .returning();
  return { truckId: truck?.id ?? "", truckName: truck?.name ?? "", zoneId: zone?.id ?? "" };
}

async function getCases() {
  const response = await createApp(db).request("/api/emergency-cases");
  const raw = (await response.json()) as Record<string, unknown>[];
  return { status: response.status, body: raw.map((row) => emergencyCaseSchema.parse(row)) };
}

describe("GET /api/emergency-cases", () => {
  it("includes the case's truck name, its open zone alert with a computed spoilage deadline, and an open no-signal warning (BR-22)", async () => {
    const { truckId, truckName, zoneId } = await seedTruckWithZone({ spoilageLimitMinutes: 60 });
    const [emergencyCase] = await db.insert(emergencyCases).values({ truckId }).returning();
    const caseId = emergencyCase?.id ?? "";
    const openedAt = new Date(Date.now() - 10 * 60_000);
    const [alert] = await db
      .insert(zoneAlerts)
      .values({ caseId, zoneId, type: "warning", openedAt })
      .returning();
    const [warning] = await db.insert(zoneNoSignalWarnings).values({ caseId, zoneId }).returning();

    const { status, body } = await getCases();
    expect(status).toBe(200);
    const found = body.find((row) => row.id === caseId);
    expect(found).toMatchObject({ truckId, truckName, status: "open" });
    expect(found?.zoneAlerts).toHaveLength(1);
    const expectedDeadline = openedAt.getTime() + 60 * 60_000;
    expect(found?.zoneAlerts[0]).toMatchObject({
      id: alert?.id,
      zoneId,
      type: "warning",
      status: "open",
    });
    expect(found?.zoneAlerts[0]?.spoilageDeadlineAt?.getTime()).toBe(expectedDeadline);
    expect(found?.noSignalWarnings).toHaveLength(1);
    expect(found?.noSignalWarnings[0]).toMatchObject({ id: warning?.id, zoneId });
    expect(found?.soonestSpoilageDeadlineAt?.getTime()).toBe(expectedDeadline);
  });

  it("has no spoilage deadline for a zone alert whose class has no stated spoilage limit", async () => {
    const { truckId, zoneId } = await seedTruckWithZone();
    const [emergencyCase] = await db.insert(emergencyCases).values({ truckId }).returning();
    await db
      .insert(zoneAlerts)
      .values({ caseId: emergencyCase?.id ?? "", zoneId, type: "warning" });

    const { body } = await getCases();
    const found = body.find((row) => row.id === emergencyCase?.id);
    expect(found?.zoneAlerts[0]?.spoilageDeadlineAt).toBeNull();
    expect(found?.soonestSpoilageDeadlineAt).toBeNull();
  });

  it("includes the broken-down trip for a case, joined by truckId, with no spoilage clock (BR-41, BR-44)", async () => {
    const { truckId } = await seedTruckWithZone();
    const [originHub] = await db
      .insert(hubs)
      .values({ name: `origin-${crypto.randomUUID()}` })
      .returning();
    const [destinationHub] = await db
      .insert(hubs)
      .values({ name: `destination-${crypto.randomUUID()}` })
      .returning();
    const brokenDownAt = new Date();
    const [trip] = await db
      .insert(trips)
      .values({
        truckId,
        originHubId: originHub?.id ?? "",
        destinationHubId: destinationHub?.id ?? "",
        departsAt: new Date(Date.now() - 60_000),
        arrivesAt: new Date(Date.now() + 60_000),
        status: "broken_down",
        brokenDownAt,
      })
      .returning();
    const [emergencyCase] = await db.insert(emergencyCases).values({ truckId }).returning();

    const { body } = await getCases();
    const found = body.find((row) => row.id === emergencyCase?.id);
    expect(found?.brokenDownTrip).toMatchObject({ tripId: trip?.id });
    expect(found?.brokenDownTrip?.brokenDownAt.getTime()).toBe(brokenDownAt.getTime());
    expect(found?.zoneAlerts).toHaveLength(0);
    expect(found?.soonestSpoilageDeadlineAt).toBeNull();
  });

  it("sorts open cases by least time left before spoilage, no-clock cases last, then closed cases most-recently-closed first (BR-22)", async () => {
    const soonSeed = await seedTruckWithZone({ spoilageLimitMinutes: 60 });
    const laterSeed = await seedTruckWithZone({ spoilageLimitMinutes: 60 });
    const noClockSeed = await seedTruckWithZone();
    const closedOlderSeed = await seedTruckWithZone();
    const closedNewerSeed = await seedTruckWithZone();

    const [caseSoon] = await db
      .insert(emergencyCases)
      .values({ truckId: soonSeed.truckId })
      .returning();
    await db.insert(zoneAlerts).values({
      caseId: caseSoon?.id ?? "",
      zoneId: soonSeed.zoneId,
      type: "warning",
      openedAt: new Date(Date.now() - 50 * 60_000),
    });

    const [caseLater] = await db
      .insert(emergencyCases)
      .values({ truckId: laterSeed.truckId })
      .returning();
    await db.insert(zoneAlerts).values({
      caseId: caseLater?.id ?? "",
      zoneId: laterSeed.zoneId,
      type: "cooling_failure",
      openedAt: new Date(Date.now() - 10 * 60_000),
    });

    const [caseNoClock] = await db
      .insert(emergencyCases)
      .values({ truckId: noClockSeed.truckId })
      .returning();

    const [caseClosedOlder] = await db
      .insert(emergencyCases)
      .values({
        truckId: closedOlderSeed.truckId,
        status: "closed",
        closedAt: new Date(Date.now() - 10 * 60_000),
        closedBy: "Test Dispatcher",
        closeReason: "resolved",
      })
      .returning();

    const [caseClosedNewer] = await db
      .insert(emergencyCases)
      .values({
        truckId: closedNewerSeed.truckId,
        status: "closed",
        closedAt: new Date(Date.now() - 1 * 60_000),
        closedBy: "Test Dispatcher",
        closeReason: "resolved",
      })
      .returning();

    const ids = [
      caseSoon?.id,
      caseLater?.id,
      caseNoClock?.id,
      caseClosedOlder?.id,
      caseClosedNewer?.id,
    ];
    const { body } = await getCases();
    const orderedIds = body.filter((row) => ids.includes(row.id)).map((row) => row.id);
    expect(orderedIds).toEqual([
      caseSoon?.id,
      caseLater?.id,
      caseNoClock?.id,
      caseClosedNewer?.id,
      caseClosedOlder?.id,
    ]);
  });
});
