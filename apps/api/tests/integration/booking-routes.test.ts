import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { loadEnv } from "../../src/config/env";
import { createDb } from "../../src/lib/db";
import { auditEntries } from "../../src/modules/audit/audit.schema";
import { bookingAllocations, tripZoneCapacity } from "../../src/modules/booking/booking.schema";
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

async function makeTrip(options: { slotCount?: number; departsInMinutes?: number } = {}) {
  const suffix = crypto.randomUUID();
  const slotCount = options.slotCount ?? 10;
  const [originHub] = await db
    .insert(hubs)
    .values({ name: `origin-${suffix}` })
    .returning();
  const [destinationHub] = await db
    .insert(hubs)
    .values({ name: `destination-${suffix}` })
    .returning();
  const [truck] = await db
    .insert(trucks)
    .values({ name: `truck-${suffix}` })
    .returning();
  const [temperatureClass] = await db
    .insert(temperatureClasses)
    .values({ name: `class-${suffix}`, minTemp: 0, maxTemp: 10 })
    .returning();
  const [trip] = await db
    .insert(trips)
    .values({
      truckId: truck?.id ?? "",
      originHubId: originHub?.id ?? "",
      destinationHubId: destinationHub?.id ?? "",
      departsAt: new Date(Date.now() + (options.departsInMinutes ?? 60) * 60_000),
      arrivesAt: new Date(Date.now() + ((options.departsInMinutes ?? 60) + 60) * 60_000),
    })
    .returning();
  const [zone] = await db
    .insert(zones)
    .values({ truckId: truck?.id ?? "", temperatureClassId: temperatureClass?.id ?? "", slotCount })
    .returning();
  await db.insert(tripZoneCapacity).values({
    tripId: trip?.id ?? "",
    zoneId: zone?.id ?? "",
    slotCount,
  });
  return {
    originHubId: originHub?.id ?? "",
    destinationHubId: destinationHub?.id ?? "",
    tripId: trip?.id ?? "",
    zoneId: zone?.id ?? "",
    temperatureClassName: temperatureClass?.name ?? "",
    arrivesAt: trip?.arrivesAt ?? new Date(),
  };
}

function bookingRequest(
  fixture: Awaited<ReturnType<typeof makeTrip>>,
  overrides: Record<string, unknown> = {},
) {
  return {
    customerName: "Acme Pharma",
    temperatureClassName: fixture.temperatureClassName,
    palletCount: 5,
    originHubId: fixture.originHubId,
    destinationHubId: fixture.destinationHubId,
    latestArrivalAt: new Date(fixture.arrivesAt.getTime() + 60_000).toISOString(),
    erpOrderReference: `erp-${crypto.randomUUID()}`,
    ...overrides,
  };
}

async function post(path: string, body: unknown, idempotencyKey?: string) {
  return createApp(db).request(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: JSON.stringify(body),
  });
}

describe("POST /api/bookings", () => {
  it("confirms a booking within a single trip's capacity, writes an audit entry and events", async () => {
    const fixture = await makeTrip({ slotCount: 10 });
    const request = bookingRequest(fixture, { palletCount: 5 });
    const response = await post("/api/bookings", request, crypto.randomUUID());
    expect(response.status).toBe(201);
    const body = (await response.json()) as { id: string; status: string; allocations: unknown[] };
    expect(body.status).toBe("confirmed");
    expect(body.allocations).toEqual([
      expect.objectContaining({
        tripId: fixture.tripId,
        zoneId: fixture.zoneId,
        palletCount: 5,
        riskStatus: "normal",
        rescued: false,
      }),
    ]);

    const [capacity] = await db
      .select()
      .from(tripZoneCapacity)
      .where(sql`${tripZoneCapacity.tripId} = ${fixture.tripId}`);
    expect(capacity?.bookedSlots).toBe(5);

    const auditRows = await db
      .select()
      .from(auditEntries)
      .where(sql`${auditEntries.entityId} = ${body.id}`);
    expect(auditRows).toHaveLength(1);
    expect(auditRows[0]?.category).toBe("booking");

    const bookingEvents = await db
      .select()
      .from(events)
      .where(sql`${events.entityType} = 'booking' and ${events.entityId} = ${body.id}`);
    expect(bookingEvents).toHaveLength(1);
    const tripEvents = await db
      .select()
      .from(events)
      .where(sql`${events.entityType} = 'trip' and ${events.entityId} = ${fixture.tripId}`);
    expect(tripEvents.length).toBeGreaterThanOrEqual(1);
  });

  it("splits across the fewest trips when no single one has room, saved all-or-nothing", async () => {
    const a = await makeTrip({ slotCount: 4, departsInMinutes: 30 });
    const b = await makeTrip({ slotCount: 4, departsInMinutes: 60 });
    // Reuse the same route/class on both trips by pointing b's hubs/class at a's.
    const [aZone] = await db.select().from(zones).where(sql`${zones.id} = ${a.zoneId}`);
    await db
      .update(trips)
      .set({ originHubId: a.originHubId, destinationHubId: a.destinationHubId })
      .where(sql`${trips.id} = ${b.tripId}`);
    await db
      .update(zones)
      .set({ temperatureClassId: aZone?.temperatureClassId })
      .where(sql`${zones.id} = ${b.zoneId}`);

    const request = bookingRequest(a, {
      palletCount: 6,
      latestArrivalAt: new Date(b.arrivesAt.getTime() + 60_000).toISOString(),
    });
    const response = await post("/api/bookings", request, crypto.randomUUID());
    expect(response.status).toBe(201);
    const body = (await response.json()) as {
      id: string;
      allocations: { tripId: string; palletCount: number }[];
    };
    expect(body.allocations).toHaveLength(2);
    const byTrip = new Map(
      body.allocations.map((allocation) => [allocation.tripId, allocation.palletCount]),
    );
    expect(byTrip.get(a.tripId)).toBe(4);
    expect(byTrip.get(b.tripId)).toBe(2);

    const allocationRows = await db
      .select()
      .from(bookingAllocations)
      .where(sql`${bookingAllocations.bookingId} = ${body.id}`);
    expect(allocationRows).toHaveLength(2);
  });

  it("rejects with a reason and an audit entry when nothing fits", async () => {
    const fixture = await makeTrip({ slotCount: 3 });
    const request = bookingRequest(fixture, { palletCount: 10 });
    const response = await post("/api/bookings", request, crypto.randomUUID());
    expect(response.status).toBe(422);
    const body = (await response.json()) as { error: string };
    expect(body.error).toMatch(/capacity/);

    const auditRows = await db
      .select()
      .from(auditEntries)
      .where(
        sql`${auditEntries.category} = 'rejection' and ${auditEntries.entityId} = ${request.erpOrderReference}`,
      );
    expect(auditRows).toHaveLength(1);

    const [capacity] = await db
      .select()
      .from(tripZoneCapacity)
      .where(sql`${tripZoneCapacity.tripId} = ${fixture.tripId}`);
    expect(capacity?.bookedSlots).toBe(0);
  });

  it("replays the original result for the same idempotency key and the same content", async () => {
    const fixture = await makeTrip({ slotCount: 10 });
    const request = bookingRequest(fixture, { palletCount: 5 });
    const key = crypto.randomUUID();
    const first = await post("/api/bookings", request, key);
    const second = await post("/api/bookings", request, key);
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(await first.clone().json()).toEqual(await second.json());

    const [capacity] = await db
      .select()
      .from(tripZoneCapacity)
      .where(sql`${tripZoneCapacity.tripId} = ${fixture.tripId}`);
    expect(capacity?.bookedSlots).toBe(5);
  });

  it("errors when the same idempotency key is reused with different content", async () => {
    const fixture = await makeTrip({ slotCount: 10 });
    const key = crypto.randomUUID();
    await post("/api/bookings", bookingRequest(fixture, { palletCount: 5 }), key);
    const response = await post("/api/bookings", bookingRequest(fixture, { palletCount: 1 }), key);
    expect(response.status).toBe(409);
  });

  it("requires an Idempotency-Key header", async () => {
    const fixture = await makeTrip();
    const response = await post("/api/bookings", bookingRequest(fixture));
    expect(response.status).toBe(400);
  });

  it("rejects an unknown temperature class name", async () => {
    const fixture = await makeTrip();
    const response = await post(
      "/api/bookings",
      bookingRequest(fixture, { temperatureClassName: "not-a-real-class" }),
      crypto.randomUUID(),
    );
    expect(response.status).toBe(400);
  });

  it("rejects an unknown hub id", async () => {
    const fixture = await makeTrip();
    const response = await post(
      "/api/bookings",
      bookingRequest(fixture, { originHubId: crypto.randomUUID() }),
      crypto.randomUUID(),
    );
    expect(response.status).toBe(400);
  });
});

describe("GET /api/bookings", () => {
  it("lists confirmed bookings", async () => {
    const fixture = await makeTrip({ slotCount: 10 });
    const created = await post(
      "/api/bookings",
      bookingRequest(fixture, { palletCount: 2 }),
      crypto.randomUUID(),
    );
    const { id } = (await created.json()) as { id: string };

    const response = await createApp(db).request("/api/bookings");
    expect(response.status).toBe(200);
    const body = (await response.json()) as { id: string }[];
    expect(body.some((booking) => booking.id === id)).toBe(true);
  });
});
