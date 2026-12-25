import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { loadEnv } from "../../src/config/env";
import { createDb } from "../../src/lib/db";
import { bookingAllocations, bookings } from "../../src/modules/booking/booking.schema";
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

async function seedTripWithBooking(options: { latestArrivalAt: Date }) {
  const suffix = crypto.randomUUID();
  const [truck] = await db
    .insert(trucks)
    .values({ name: `truck-${suffix}` })
    .returning();
  const [temperatureClass] = await db
    .insert(temperatureClasses)
    .values({ name: `chilled-${suffix}`, minTemp: 2, maxTemp: 8 })
    .returning();
  const [originHub] = await db
    .insert(hubs)
    .values({ name: `origin-${suffix}` })
    .returning();
  const [destinationHub] = await db
    .insert(hubs)
    .values({ name: `destination-${suffix}` })
    .returning();
  const [zone] = await db
    .insert(zones)
    .values({
      truckId: truck?.id ?? "",
      temperatureClassId: temperatureClass?.id ?? "",
      slotCount: 10,
    })
    .returning();
  const [trip] = await db
    .insert(trips)
    .values({
      truckId: truck?.id ?? "",
      originHubId: originHub?.id ?? "",
      destinationHubId: destinationHub?.id ?? "",
      departsAt: new Date(Date.now() - 60_000),
      arrivesAt: new Date(Date.now() + 60 * 60_000),
      status: "in_transit",
    })
    .returning();
  const [booking] = await db
    .insert(bookings)
    .values({
      customerName: `Customer ${suffix}`,
      temperatureClassId: temperatureClass?.id ?? "",
      palletCount: 1,
      originHubId: originHub?.id ?? "",
      destinationHubId: destinationHub?.id ?? "",
      latestArrivalAt: options.latestArrivalAt,
      erpOrderReference: `erp-${suffix}`,
      status: "confirmed",
    })
    .returning();
  await db.insert(bookingAllocations).values({
    bookingId: booking?.id ?? "",
    tripId: trip?.id ?? "",
    zoneId: zone?.id ?? "",
    palletCount: 1,
  });
  return { tripId: trip?.id ?? "", bookingId: booking?.id ?? "" };
}

async function postDelay(body: { messageId: string; tripId: string; predictedArrivalAt: string }) {
  const response = await createApp(db).request("/api/iot/delays", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

describe("POST /api/iot/delays", () => {
  it("flags a booking whose deadline the new predicted arrival now misses (BR-20, BR-45)", async () => {
    const latestArrivalAt = new Date(Date.now() + 70 * 60_000);
    const { tripId, bookingId } = await seedTripWithBooking({ latestArrivalAt });
    const predictedArrivalAt = new Date(latestArrivalAt.getTime() + 30 * 60_000);

    const { status, body } = await postDelay({
      messageId: crypto.randomUUID(),
      tripId,
      predictedArrivalAt: predictedArrivalAt.toISOString(),
    });

    expect(status).toBe(200);
    expect(body).toMatchObject({ tripId, atRiskBookingIds: [bookingId] });

    const [trip] = await db.select().from(trips).where(eq(trips.id, tripId));
    expect(trip?.predictedArrivalAt?.getTime()).toBe(predictedArrivalAt.getTime());
  });

  it("flags nothing when the predicted arrival still meets every booking's deadline", async () => {
    const latestArrivalAt = new Date(Date.now() + 70 * 60_000);
    const { tripId } = await seedTripWithBooking({ latestArrivalAt });
    const predictedArrivalAt = new Date(latestArrivalAt.getTime() - 10 * 60_000);

    const { body } = await postDelay({
      messageId: crypto.randomUUID(),
      tripId,
      predictedArrivalAt: predictedArrivalAt.toISOString(),
    });

    expect(body).toMatchObject({ atRiskBookingIds: [] });
  });

  it("replaces the trip's previous predicted arrival with the newest delay event (BR-20)", async () => {
    const latestArrivalAt = new Date(Date.now() + 70 * 60_000);
    const { tripId } = await seedTripWithBooking({ latestArrivalAt });
    const firstPredicted = new Date(latestArrivalAt.getTime() + 30 * 60_000);
    const secondPredicted = new Date(latestArrivalAt.getTime() - 10 * 60_000);

    await postDelay({
      messageId: crypto.randomUUID(),
      tripId,
      predictedArrivalAt: firstPredicted.toISOString(),
    });
    const { body } = await postDelay({
      messageId: crypto.randomUUID(),
      tripId,
      predictedArrivalAt: secondPredicted.toISOString(),
    });

    expect(body).toMatchObject({ atRiskBookingIds: [] });
    const [trip] = await db.select().from(trips).where(eq(trips.id, tripId));
    expect(trip?.predictedArrivalAt?.getTime()).toBe(secondPredicted.getTime());
  });

  it("joins no case and opens no clock (BR-20, BR-45)", async () => {
    const latestArrivalAt = new Date(Date.now() + 70 * 60_000);
    const { tripId } = await seedTripWithBooking({ latestArrivalAt });
    const predictedArrivalAt = new Date(latestArrivalAt.getTime() + 30 * 60_000);
    await postDelay({
      messageId: crypto.randomUUID(),
      tripId,
      predictedArrivalAt: predictedArrivalAt.toISOString(),
    });
    const [trip] = await db.select().from(trips).where(eq(trips.id, tripId));
    expect(trip?.status).toBe("in_transit");
  });

  it("has no second effect on a repeated message (BR-17, R-3, BR-50)", async () => {
    const latestArrivalAt = new Date(Date.now() + 70 * 60_000);
    const { tripId } = await seedTripWithBooking({ latestArrivalAt });
    const predictedArrivalAt = new Date(latestArrivalAt.getTime() + 30 * 60_000);
    const messageId = crypto.randomUUID();
    const first = await postDelay({
      messageId,
      tripId,
      predictedArrivalAt: predictedArrivalAt.toISOString(),
    });
    const second = await postDelay({
      messageId,
      tripId,
      predictedArrivalAt: predictedArrivalAt.toISOString(),
    });
    expect(second.body).toEqual(first.body);
  });
});
