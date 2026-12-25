import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { loadEnv } from "../../src/config/env";
import { createDb } from "../../src/lib/db";
import { auditEntries } from "../../src/modules/audit/audit.schema";
import { events } from "../../src/modules/events/events.schema";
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

async function makeFixture() {
  const suffix = crypto.randomUUID();
  const [hub] = await db
    .insert(hubs)
    .values({ name: `hub-${suffix}` })
    .returning();
  const [otherHub] = await db
    .insert(hubs)
    .values({ name: `hub-b-${suffix}` })
    .returning();
  const [truck] = await db
    .insert(trucks)
    .values({ name: `truck-${suffix}` })
    .returning();
  const [temperatureClass] = await db
    .insert(temperatureClasses)
    .values({ name: `class-${suffix}`, minTemp: 0, maxTemp: 10 })
    .returning();
  const hubId = hub?.id ?? "";
  const otherHubId = otherHub?.id ?? "";
  const truckId = truck?.id ?? "";
  const [trip] = await db
    .insert(trips)
    .values({
      truckId,
      originHubId: hubId,
      destinationHubId: otherHubId,
      departsAt: new Date(),
      arrivesAt: new Date(Date.now() + 60_000),
    })
    .returning();
  const [zone] = await db
    .insert(zones)
    .values({ truckId, temperatureClassId: temperatureClass?.id ?? "", slotCount: 5 })
    .returning();
  return { tripId: trip?.id ?? "", zoneId: zone?.id ?? "" };
}

let fixture: Awaited<ReturnType<typeof makeFixture>>;
beforeEach(async () => {
  fixture = await makeFixture();
});

describe("PATCH /api/trips/:id/status", () => {
  it("sets the status and publishes an event, without an audit row", async () => {
    const response = await createApp(db).request(`/api/trips/${fixture.tripId}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "in_transit" }),
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { status: string };
    expect(body.status).toBe("in_transit");

    const [trip] = await db.select().from(trips).where(eq(trips.id, fixture.tripId));
    expect(trip?.status).toBe("in_transit");

    const eventRows = await db
      .select()
      .from(events)
      .where(sql`${events.entityType} = 'trip' and ${events.entityId} = ${fixture.tripId}`);
    expect(eventRows).toHaveLength(1);
    expect(eventRows[0]?.payload).toEqual({ status: "in_transit" });

    const auditRows = await db
      .select()
      .from(auditEntries)
      .where(sql`${auditEntries.entityId} = ${fixture.tripId}`);
    expect(auditRows).toHaveLength(0);
  });

  it("rejects an invalid status", async () => {
    const response = await createApp(db).request(`/api/trips/${fixture.tripId}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "not-a-status" }),
    });
    expect(response.status).toBe(400);
  });

  it("returns 404 for a trip that does not exist", async () => {
    const response = await createApp(db).request(`/api/trips/${crypto.randomUUID()}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "in_transit" }),
    });
    expect(response.status).toBe(404);
  });
});

describe("PATCH /api/zones/:id/status", () => {
  it("sets the status and publishes an event, without an audit row", async () => {
    const response = await createApp(db).request(`/api/zones/${fixture.zoneId}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "failed" }),
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { status: string };
    expect(body.status).toBe("failed");

    const [zone] = await db.select().from(zones).where(eq(zones.id, fixture.zoneId));
    expect(zone?.status).toBe("failed");

    const eventRows = await db
      .select()
      .from(events)
      .where(sql`${events.entityType} = 'zone' and ${events.entityId} = ${fixture.zoneId}`);
    expect(eventRows).toHaveLength(1);

    const auditRows = await db
      .select()
      .from(auditEntries)
      .where(sql`${auditEntries.entityId} = ${fixture.zoneId}`);
    expect(auditRows).toHaveLength(0);
  });

  it("returns 404 for a zone that does not exist", async () => {
    const response = await createApp(db).request(`/api/zones/${crypto.randomUUID()}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "ok" }),
    });
    expect(response.status).toBe(404);
  });
});
