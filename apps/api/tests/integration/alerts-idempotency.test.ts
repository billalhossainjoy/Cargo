import { afterAll, describe, expect, it } from "vitest";
import { loadEnv } from "../../src/config/env";
import { createDb } from "../../src/lib/db";
import { recordIotMessage } from "../../src/modules/alerts";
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

async function seedZone() {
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
  return zone?.id ?? "";
}

describe("alerts module idempotency (T25)", () => {
  it("processes a genuinely new message (BR-17)", async () => {
    const zoneId = await seedZone();
    const result = await db.transaction((tx) =>
      recordIotMessage(tx, crypto.randomUUID(), "reading", { zoneId }, { temperature: 4 }),
    );
    expect(result.isDuplicate).toBe(false);
  });

  it("skips a repeat with the same content, with no error (BR-17, R-3)", async () => {
    const zoneId = await seedZone();
    const messageId = crypto.randomUUID();
    const payload = { temperature: 4 };
    const first = await db.transaction((tx) =>
      recordIotMessage(tx, messageId, "reading", { zoneId }, payload),
    );
    const second = await db.transaction((tx) =>
      recordIotMessage(tx, messageId, "reading", { zoneId }, payload),
    );
    expect(first.isDuplicate).toBe(false);
    expect(second.isDuplicate).toBe(true);
  });

  it("errors on the same message ID reused with different content (BR-17, R-3)", async () => {
    const zoneId = await seedZone();
    const messageId = crypto.randomUUID();
    await db.transaction((tx) =>
      recordIotMessage(tx, messageId, "reading", { zoneId }, { temperature: 4 }),
    );
    await expect(
      db.transaction((tx) =>
        recordIotMessage(tx, messageId, "reading", { zoneId }, { temperature: -4 }),
      ),
    ).rejects.toThrow("already used with different content");
  });

  it("lets exactly one of two concurrent retries with the same message ID through (R-3)", async () => {
    const zoneId = await seedZone();
    const messageId = crypto.randomUUID();
    const payload = { temperature: 4 };
    const results = await Promise.all([
      db.transaction((tx) => recordIotMessage(tx, messageId, "reading", { zoneId }, payload)),
      db.transaction((tx) => recordIotMessage(tx, messageId, "reading", { zoneId }, payload)),
    ]);
    const duplicateCount = results.filter((result) => result.isDuplicate).length;
    expect(duplicateCount).toBe(1);
  });

  it("rejects a breakdown message with no truckId, or a delay message with no tripId (BR-17)", async () => {
    await expect(
      db.transaction((tx) => recordIotMessage(tx, crypto.randomUUID(), "breakdown", {}, {})),
    ).rejects.toThrow();
    await expect(
      db.transaction((tx) => recordIotMessage(tx, crypto.randomUUID(), "delay", {}, {})),
    ).rejects.toThrow();
  });
});

// Ensures the imported trip/hub tables are exercised too, matching this
// phase's delay-event target (BR-20, BR-50) without a dedicated seed path.
describe("alerts module idempotency — delay target (T25)", () => {
  it("processes a new delay message against a trip", async () => {
    const suffix = crypto.randomUUID();
    const [truck] = await db
      .insert(trucks)
      .values({ name: `truck-${suffix}` })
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
    const result = await db.transaction((tx) =>
      recordIotMessage(
        tx,
        crypto.randomUUID(),
        "delay",
        { tripId: trip?.id ?? "" },
        { predictedArrivalAt: new Date().toISOString() },
      ),
    );
    expect(result.isDuplicate).toBe(false);
  });
});
