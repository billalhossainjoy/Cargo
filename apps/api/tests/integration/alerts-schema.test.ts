import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { loadEnv } from "../../src/config/env";
import { createDb } from "../../src/lib/db";
import {
  emergencyCases,
  iotMessages,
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

async function seedTruckWithZoneAndTrip() {
  const suffix = crypto.randomUUID();
  const [truck] = await db
    .insert(trucks)
    .values({ name: `truck-${suffix}` })
    .returning();
  const [temperatureClass] = await db
    .insert(temperatureClasses)
    .values({ name: `chilled-${suffix}`, minTemp: 2, maxTemp: 8 })
    .returning();
  const [zone] = await db
    .insert(zones)
    .values({
      truckId: truck?.id ?? "",
      temperatureClassId: temperatureClass?.id ?? "",
      slotCount: 10,
    })
    .returning();
  const [originHub] = await db
    .insert(hubs)
    .values({ name: `origin-${suffix}` })
    .returning();
  const [destinationHub] = await db
    .insert(hubs)
    .values({ name: `destination-${suffix}` })
    .returning();
  const [trip] = await db
    .insert(trips)
    .values({
      truckId: truck?.id ?? "",
      originHubId: originHub?.id ?? "",
      destinationHubId: destinationHub?.id ?? "",
      departsAt: new Date(),
      arrivesAt: new Date(),
    })
    .returning();
  return {
    truckId: truck?.id ?? "",
    zoneId: zone?.id ?? "",
    tripId: trip?.id ?? "",
  };
}

describe("alerts module schema", () => {
  it("rejects an iot_messages row whose target doesn't match its message type (BR-17)", async () => {
    const { zoneId, truckId } = await seedTruckWithZoneAndTrip();
    await expect(
      db.insert(iotMessages).values({
        messageId: crypto.randomUUID(),
        messageType: "reading",
        truckId,
        payloadHash: "hash",
      }),
    ).rejects.toThrow();
    await expect(
      db.insert(iotMessages).values({
        messageId: crypto.randomUUID(),
        messageType: "reading",
        zoneId,
        payloadHash: "hash",
      }),
    ).resolves.not.toThrow();
  });

  it("rejects a second message with the same message ID (BR-17, R-3)", async () => {
    const { zoneId } = await seedTruckWithZoneAndTrip();
    const messageId = crypto.randomUUID();
    await db
      .insert(iotMessages)
      .values({ messageId, messageType: "reading", zoneId, payloadHash: "a" });
    await expect(
      db
        .insert(iotMessages)
        .values({ messageId, messageType: "reading", zoneId, payloadHash: "b" }),
    ).rejects.toThrow();
  });

  it("allows only one open emergency case per truck (BR-22)", async () => {
    const { truckId } = await seedTruckWithZoneAndTrip();
    await db.insert(emergencyCases).values({ truckId });
    await expect(db.insert(emergencyCases).values({ truckId })).rejects.toThrow();
  });

  it("allows a new open case once the previous one for the truck is closed (BR-22)", async () => {
    const { truckId } = await seedTruckWithZoneAndTrip();
    const [firstCase] = await db.insert(emergencyCases).values({ truckId }).returning();
    await db
      .update(emergencyCases)
      .set({ status: "closed", closedAt: new Date() })
      .where(eq(emergencyCases.id, firstCase?.id ?? ""));
    await expect(db.insert(emergencyCases).values({ truckId })).resolves.not.toThrow();
  });

  it("allows only one open zone alert per zone (BR-18, BR-42)", async () => {
    const { truckId, zoneId } = await seedTruckWithZoneAndTrip();
    const [emergencyCase] = await db.insert(emergencyCases).values({ truckId }).returning();
    const caseId = emergencyCase?.id ?? "";
    await db.insert(zoneAlerts).values({ caseId, zoneId });
    await expect(db.insert(zoneAlerts).values({ caseId, zoneId })).rejects.toThrow();
  });

  it("allows only one open no-signal warning per zone (BR-19, BR-46)", async () => {
    const { truckId, zoneId } = await seedTruckWithZoneAndTrip();
    const [emergencyCase] = await db.insert(emergencyCases).values({ truckId }).returning();
    const caseId = emergencyCase?.id ?? "";
    await db.insert(zoneNoSignalWarnings).values({ caseId, zoneId });
    await expect(db.insert(zoneNoSignalWarnings).values({ caseId, zoneId })).rejects.toThrow();
  });

  it("stores a zone's last reading time (BR-19)", async () => {
    const { zoneId } = await seedTruckWithZoneAndTrip();
    const now = new Date();
    await db.update(zones).set({ lastReadingAt: now }).where(eq(zones.id, zoneId));
    const [updated] = await db.select().from(zones).where(eq(zones.id, zoneId));
    expect(updated?.lastReadingAt?.getTime()).toBe(now.getTime());
  });

  it("stores a trip's predicted arrival and breakdown metadata (BR-20, BR-41, BR-48)", async () => {
    const { tripId } = await seedTruckWithZoneAndTrip();
    const predictedArrivalAt = new Date();
    const brokenDownAt = new Date();
    await db
      .update(trips)
      .set({ status: "broken_down", predictedArrivalAt, brokenDownAt })
      .where(eq(trips.id, tripId));
    const [updated] = await db.select().from(trips).where(eq(trips.id, tripId));
    expect(updated?.status).toBe("broken_down");
    expect(updated?.predictedArrivalAt?.getTime()).toBe(predictedArrivalAt.getTime());
    expect(updated?.brokenDownAt?.getTime()).toBe(brokenDownAt.getTime());
  });
});
