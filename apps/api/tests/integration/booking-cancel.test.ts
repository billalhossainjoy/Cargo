import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { loadEnv } from "../../src/config/env";
import { createDb } from "../../src/lib/db";
import { tripZoneCapacity } from "../../src/modules/booking/booking.schema";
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

async function makeTrip(departsInMinutes: number) {
  const suffix = crypto.randomUUID();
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
      departsAt: new Date(Date.now() + departsInMinutes * 60_000),
      arrivesAt: new Date(Date.now() + (departsInMinutes + 60) * 60_000),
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
  await db
    .insert(tripZoneCapacity)
    .values({ tripId: trip?.id ?? "", zoneId: zone?.id ?? "", slotCount: 10 });
  return {
    originHubId: originHub?.id ?? "",
    destinationHubId: destinationHub?.id ?? "",
    tripId: trip?.id ?? "",
    zoneId: zone?.id ?? "",
    temperatureClassName: temperatureClass?.name ?? "",
    arrivesAt: trip?.arrivesAt ?? new Date(),
  };
}

async function createBooking(fixture: Awaited<ReturnType<typeof makeTrip>>) {
  const response = await createApp(db).request("/api/bookings", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
    body: JSON.stringify({
      customerName: "Acme Pharma",
      temperatureClassName: fixture.temperatureClassName,
      palletCount: 5,
      originHubId: fixture.originHubId,
      destinationHubId: fixture.destinationHubId,
      latestArrivalAt: new Date(fixture.arrivesAt.getTime() + 60_000).toISOString(),
      erpOrderReference: `erp-${crypto.randomUUID()}`,
    }),
  });
  return (await response.json()) as { id: string };
}

async function cancel(bookingId: string, idempotencyKey = crypto.randomUUID()) {
  return createApp(db).request(`/api/bookings/${bookingId}/cancel`, {
    method: "POST",
    headers: { "Idempotency-Key": idempotencyKey },
  });
}

describe("POST /api/bookings/:id/cancel", () => {
  it("cancels a booking that has not departed, freeing its slots and publishing events", async () => {
    const fixture = await makeTrip(60);
    const booking = await createBooking(fixture);

    const response = await cancel(booking.id);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { status: string; cancelledAt: string | null };
    expect(body.status).toBe("cancelled");
    expect(body.cancelledAt).not.toBeNull();

    const [capacity] = await db
      .select()
      .from(tripZoneCapacity)
      .where(sql`${tripZoneCapacity.tripId} = ${fixture.tripId}`);
    expect(capacity?.bookedSlots).toBe(0);

    const bookingEvents = await db
      .select()
      .from(events)
      .where(sql`${events.entityType} = 'booking' and ${events.entityId} = ${booking.id}`);
    expect(bookingEvents.some((row) => JSON.stringify(row.payload).includes("cancelled"))).toBe(
      true,
    );
  });

  it("blocks cancellation entirely once the trip has departed (BR-14, Q-52)", async () => {
    const fixture = await makeTrip(60);
    const booking = await createBooking(fixture);

    // Simulate departure having passed, without touching trip.status —
    // BR-14's "departed" is wall-clock (BR-13's own distinction), not the
    // manual status field.
    await db
      .update(trips)
      .set({ departsAt: new Date(Date.now() - 1000) })
      .where(sql`${trips.id} = ${fixture.tripId}`);

    const response = await cancel(booking.id);
    expect(response.status).toBe(409);

    const [capacity] = await db
      .select()
      .from(tripZoneCapacity)
      .where(sql`${tripZoneCapacity.tripId} = ${fixture.tripId}`);
    expect(capacity?.bookedSlots).toBe(5);
  });

  it("rejects cancelling an already-cancelled booking", async () => {
    const fixture = await makeTrip(60);
    const booking = await createBooking(fixture);
    await cancel(booking.id);

    const response = await cancel(booking.id);
    expect(response.status).toBe(409);
  });

  it("returns 404 for a booking that does not exist", async () => {
    const response = await cancel(crypto.randomUUID());
    expect(response.status).toBe(404);
  });

  it("replays the same cancellation result for a retried idempotency key", async () => {
    const fixture = await makeTrip(60);
    const booking = await createBooking(fixture);
    const key = crypto.randomUUID();

    const first = await cancel(booking.id, key);
    const second = await cancel(booking.id, key);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(await first.clone().json()).toEqual(await second.json());
  });
});
