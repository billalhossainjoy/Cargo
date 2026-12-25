import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { loadEnv } from "../../src/config/env";
import { createDb } from "../../src/lib/db";
import { sweepNoSignalWarnings } from "../../src/modules/alerts";
import { emergencyCases, zoneNoSignalWarnings } from "../../src/modules/alerts/alerts.schema";
import { temperatureClasses, trucks, zones } from "../../src/modules/trucks/trucks.schema";

const db = createDb(loadEnv().DATABASE_URL);

afterAll(async () => {
  await db.$client.end();
});

async function seedZone(lastReadingAt: Date | null) {
  const suffix = crypto.randomUUID();
  const [truck] = await db
    .insert(trucks)
    .values({ name: `truck-${suffix}` })
    .returning();
  const [temperatureClass] = await db
    .insert(temperatureClasses)
    .values({ name: `chilled-${suffix}`, minTemp: 2, maxTemp: 8, spoilageLimitMinutes: 60 })
    .returning();
  const [zone] = await db
    .insert(zones)
    .values({
      truckId: truck?.id ?? "",
      temperatureClassId: temperatureClass?.id ?? "",
      slotCount: 10,
      lastReadingAt: lastReadingAt ?? undefined,
    })
    .returning();
  return { truckId: truck?.id ?? "", zoneId: zone?.id ?? "" };
}

describe("no-signal detection (T27, decision 008)", () => {
  it("raises a no-signal warning and opens the truck's case for a zone silent over 60 seconds (BR-19, BR-22)", async () => {
    const { zoneId, truckId } = await seedZone(new Date(Date.now() - 61_000));
    await sweepNoSignalWarnings(db);

    const [warning] = await db
      .select()
      .from(zoneNoSignalWarnings)
      .where(eq(zoneNoSignalWarnings.zoneId, zoneId));
    expect(warning?.clearedAt).toBeNull();
    const [emergencyCase] = await db
      .select()
      .from(emergencyCases)
      .where(eq(emergencyCases.truckId, truckId));
    expect(emergencyCase?.status).toBe("open");
  });

  it("does not raise one for a zone that reported recently", async () => {
    const { zoneId } = await seedZone(new Date(Date.now() - 5_000));
    await sweepNoSignalWarnings(db);
    const warnings = await db
      .select()
      .from(zoneNoSignalWarnings)
      .where(eq(zoneNoSignalWarnings.zoneId, zoneId));
    expect(warnings).toHaveLength(0);
  });

  it("does not raise one for a zone that has never reported (BR-19)", async () => {
    const { zoneId } = await seedZone(null);
    await sweepNoSignalWarnings(db);
    const warnings = await db
      .select()
      .from(zoneNoSignalWarnings)
      .where(eq(zoneNoSignalWarnings.zoneId, zoneId));
    expect(warnings).toHaveLength(0);
  });

  it("does not raise a second warning on a repeated sweep for the same silent zone", async () => {
    const { zoneId } = await seedZone(new Date(Date.now() - 61_000));
    await sweepNoSignalWarnings(db);
    await sweepNoSignalWarnings(db);
    const warnings = await db
      .select()
      .from(zoneNoSignalWarnings)
      .where(eq(zoneNoSignalWarnings.zoneId, zoneId));
    expect(warnings).toHaveLength(1);
  });

  it("clears an open no-signal warning the moment any reading arrives (BR-46)", async () => {
    const { zoneId } = await seedZone(new Date(Date.now() - 61_000));
    await sweepNoSignalWarnings(db);

    const response = await createApp(db).request("/api/iot/readings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messageId: crypto.randomUUID(), zoneId, temperature: 5 }),
    });
    expect(response.status).toBe(200);

    const [warning] = await db
      .select()
      .from(zoneNoSignalWarnings)
      .where(eq(zoneNoSignalWarnings.zoneId, zoneId));
    expect(warning?.clearedAt).not.toBeNull();
  });
});
