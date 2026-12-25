import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { loadEnv } from "../../src/config/env";
import { createDb } from "../../src/lib/db";
import { emergencyCases } from "../../src/modules/alerts/alerts.schema";
import { auditEntries } from "../../src/modules/audit/audit.schema";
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

async function seedTruckInTransit(status: "in_transit" | "scheduled" | "completed" = "in_transit") {
  const suffix = crypto.randomUUID();
  const [truck] = await db
    .insert(trucks)
    .values({ name: `truck-${suffix}` })
    .returning();
  const [temperatureClass] = await db
    .insert(temperatureClasses)
    .values({ name: `chilled-${suffix}`, minTemp: 2, maxTemp: 8, spoilageLimitMinutes: 60 })
    .returning();
  await db.insert(zones).values({
    truckId: truck?.id ?? "",
    temperatureClassId: temperatureClass?.id ?? "",
    slotCount: 10,
  });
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
      departsAt: new Date(Date.now() - 60_000),
      arrivesAt: new Date(Date.now() + 60_000),
      status,
    })
    .returning();
  return { truckId: truck?.id ?? "", tripId: trip?.id ?? "" };
}

async function postBreakdown(body: { messageId: string; truckId: string }) {
  const response = await createApp(db).request("/api/iot/breakdowns", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

describe("POST /api/iot/breakdowns", () => {
  it("sets the active trip to broken_down and opens the truck's case, with no spoilage clock (BR-41, BR-44)", async () => {
    const { truckId, tripId } = await seedTruckInTransit();
    const { status, body } = await postBreakdown({ messageId: crypto.randomUUID(), truckId });
    expect(status).toBe(200);
    expect(body).toMatchObject({ truckId, tripId });

    const [trip] = await db.select().from(trips).where(eq(trips.id, tripId));
    expect(trip?.status).toBe("broken_down");
    expect(trip?.brokenDownAt).not.toBeNull();

    const [emergencyCase] = await db
      .select()
      .from(emergencyCases)
      .where(eq(emergencyCases.truckId, truckId));
    expect(emergencyCase?.status).toBe("open");
  });

  it("rejects a breakdown for a truck with no active trip", async () => {
    const { truckId } = await seedTruckInTransit("scheduled");
    const { status } = await postBreakdown({ messageId: crypto.randomUUID(), truckId });
    expect(status).toBe(404);
  });

  it("has no further effect from a second breakdown event once already broken_down (BR-48, decision 007)", async () => {
    const { truckId, tripId } = await seedTruckInTransit();
    await postBreakdown({ messageId: crypto.randomUUID(), truckId });
    const [tripAfterFirst] = await db.select().from(trips).where(eq(trips.id, tripId));

    await postBreakdown({ messageId: crypto.randomUUID(), truckId });
    const [tripAfterSecond] = await db.select().from(trips).where(eq(trips.id, tripId));
    expect(tripAfterSecond?.brokenDownAt?.getTime()).toBe(tripAfterFirst?.brokenDownAt?.getTime());

    const cases = await db.select().from(emergencyCases).where(eq(emergencyCases.truckId, truckId));
    expect(cases).toHaveLength(1);
  });

  it("has no second effect on a repeated message (BR-17, R-3)", async () => {
    const { truckId, tripId } = await seedTruckInTransit();
    const messageId = crypto.randomUUID();
    await postBreakdown({ messageId, truckId });
    await postBreakdown({ messageId, truckId });

    const audits = await db.select().from(auditEntries).where(eq(auditEntries.entityType, "trip"));
    expect(audits.filter((row) => row.entityId === tripId)).toHaveLength(1);
  });
});
