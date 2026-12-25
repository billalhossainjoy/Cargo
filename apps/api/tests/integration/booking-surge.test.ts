import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { loadEnv } from "../../src/config/env";
import { createDb } from "../../src/lib/db";
import { tripZoneCapacity } from "../../src/modules/booking/booking.schema";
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

// BR-16: 500 concurrent requests for 50 remaining slots — no overselling,
// no partial booking, and every request gets an answer.
const CONCURRENT_REQUESTS = 500;
const REMAINING_SLOTS = 50;

describe("booking surge (BR-16)", () => {
  it("oversells nothing, saves nothing partly, and answers every request", async () => {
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
    const arrivesAt = new Date(Date.now() + 120 * 60_000);
    const [trip] = await db
      .insert(trips)
      .values({
        truckId: truck?.id ?? "",
        originHubId: originHub?.id ?? "",
        destinationHubId: destinationHub?.id ?? "",
        departsAt: new Date(Date.now() + 60 * 60_000),
        arrivesAt,
      })
      .returning();
    const [zone] = await db
      .insert(zones)
      .values({
        truckId: truck?.id ?? "",
        temperatureClassId: temperatureClass?.id ?? "",
        slotCount: REMAINING_SLOTS,
      })
      .returning();
    await db
      .insert(tripZoneCapacity)
      .values({ tripId: trip?.id ?? "", zoneId: zone?.id ?? "", slotCount: REMAINING_SLOTS });

    const app = createApp(db);
    const latestArrivalAt = new Date(arrivesAt.getTime() + 60_000).toISOString();
    const responses = await Promise.all(
      Array.from({ length: CONCURRENT_REQUESTS }, (_, i) =>
        app.request("/api/bookings", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": `surge-${suffix}-${i}`,
          },
          body: JSON.stringify({
            customerName: `Customer ${i}`,
            temperatureClassName: temperatureClass?.name ?? "",
            palletCount: 1,
            originHubId: originHub?.id ?? "",
            destinationHubId: destinationHub?.id ?? "",
            latestArrivalAt,
            erpOrderReference: `erp-${suffix}-${i}`,
          }),
        }),
      ),
    );

    expect(responses).toHaveLength(CONCURRENT_REQUESTS);
    expect(responses.every((response) => response.status === 201 || response.status === 422)).toBe(
      true,
    );
    const confirmed = responses.filter((response) => response.status === 201);
    expect(confirmed).toHaveLength(REMAINING_SLOTS);

    const [capacity] = await db
      .select()
      .from(tripZoneCapacity)
      .where(sql`${tripZoneCapacity.tripId} = ${trip?.id ?? ""}`);
    expect(capacity?.bookedSlots).toBe(REMAINING_SLOTS);
    expect(capacity?.bookedSlots).toBeLessThanOrEqual(capacity?.slotCount ?? 0);
  }, 30_000);
});
