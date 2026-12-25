import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { loadEnv } from "../../src/config/env";
import { createDb } from "../../src/lib/db";
import { bookings, tripZoneCapacity } from "../../src/modules/booking/booking.schema";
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

async function makeTrip(departsInMinutes = 60) {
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

async function createBooking(fixture: Awaited<ReturnType<typeof makeTrip>>, palletCount = 5) {
  const response = await createApp(db).request("/api/bookings", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
    body: JSON.stringify({
      customerName: "Acme Pharma",
      temperatureClassName: fixture.temperatureClassName,
      palletCount,
      originHubId: fixture.originHubId,
      destinationHubId: fixture.destinationHubId,
      latestArrivalAt: new Date(fixture.arrivesAt.getTime() + 60_000).toISOString(),
      erpOrderReference: `erp-${crypto.randomUUID()}`,
    }),
  });
  return (await response.json()) as { id: string; status: string };
}

async function setTripStatus(tripId: string, status: string) {
  return createApp(db).request(`/api/trips/${tripId}/status`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status }),
  });
}

async function bookingStatus(bookingId: string) {
  const [row] = await db.select().from(bookings).where(sql`${bookings.id} = ${bookingId}`);
  return row?.status;
}

describe("booking status follows its trip's status (BR-12, Q-53, decision 006)", () => {
  it("moves a confirmed booking to in_transit when its trip does", async () => {
    const fixture = await makeTrip();
    const booking = await createBooking(fixture);
    expect(booking.status).toBe("confirmed");

    await setTripStatus(fixture.tripId, "in_transit");
    expect(await bookingStatus(booking.id)).toBe("in_transit");
  });

  it("moves an in_transit booking to delivered once its only trip is completed", async () => {
    const fixture = await makeTrip();
    const booking = await createBooking(fixture);
    await setTripStatus(fixture.tripId, "in_transit");

    await setTripStatus(fixture.tripId, "completed");
    expect(await bookingStatus(booking.id)).toBe("delivered");
  });

  it("waits for every allocated trip to be completed before delivering a split booking", async () => {
    const a = await makeTrip(30);
    const b = await makeTrip(60);
    const [aZone] = await db.select().from(zones).where(sql`${zones.id} = ${a.zoneId}`);
    await db
      .update(trips)
      .set({ originHubId: a.originHubId, destinationHubId: a.destinationHubId })
      .where(sql`${trips.id} = ${b.tripId}`);
    await db
      .update(zones)
      .set({ temperatureClassId: aZone?.temperatureClassId })
      .where(sql`${zones.id} = ${b.zoneId}`);
    // Force a split across both trips: neither alone has room for 15.
    await db
      .update(tripZoneCapacity)
      .set({ slotCount: 8 })
      .where(sql`${tripZoneCapacity.tripId} = ${a.tripId}`);
    await db
      .update(tripZoneCapacity)
      .set({ slotCount: 8 })
      .where(sql`${tripZoneCapacity.tripId} = ${b.tripId}`);
    await db.update(zones).set({ slotCount: 8 }).where(sql`${zones.id} = ${a.zoneId}`);
    await db.update(zones).set({ slotCount: 8 }).where(sql`${zones.id} = ${b.zoneId}`);

    const booking = await createBooking(
      { ...a, arrivesAt: new Date(Math.max(a.arrivesAt.getTime(), b.arrivesAt.getTime())) },
      15,
    );
    expect(booking.status).toBe("confirmed");

    await setTripStatus(a.tripId, "in_transit");
    await setTripStatus(a.tripId, "completed");
    expect(await bookingStatus(booking.id)).toBe("in_transit");

    await setTripStatus(b.tripId, "in_transit");
    await setTripStatus(b.tripId, "completed");
    expect(await bookingStatus(booking.id)).toBe("delivered");
  });
});
