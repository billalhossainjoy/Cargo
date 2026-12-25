import { afterAll, describe, expect, it } from "vitest";
import { loadEnv } from "../../src/config/env";
import { createDb } from "../../src/lib/db";
import {
  hubDriveTimes,
  hubs,
  temperatureClasses,
  trucks,
  zones,
} from "../../src/modules/trucks/trucks.schema";

const db = createDb(loadEnv().DATABASE_URL);

afterAll(async () => {
  await db.$client.end();
});

describe("trucks module schema", () => {
  it("stores temperature classes as data (BR-2)", async () => {
    const [frozen] = await db
      .insert(temperatureClasses)
      .values({ name: `frozen-${crypto.randomUUID()}`, setPoint: -20, maxTemp: -18 })
      .returning();
    expect(frozen?.minTemp).toBeNull();
    expect(frozen?.maxTemp).toBe(-18);
  });

  it("rejects a zone referencing a truck that does not exist (BR-1)", async () => {
    const [class1] = await db
      .insert(temperatureClasses)
      .values({ name: `chilled-${crypto.randomUUID()}`, minTemp: 2, maxTemp: 8 })
      .returning();
    await expect(
      db.insert(zones).values({
        truckId: crypto.randomUUID(),
        temperatureClassId: class1?.id ?? "",
        slotCount: 10,
      }),
    ).rejects.toThrow();
  });

  it("rejects a second hub-to-hub drive time between the same pair (BR-7)", async () => {
    const suffix = crypto.randomUUID();
    const [a] = await db
      .insert(hubs)
      .values({ name: `hub-a-${suffix}` })
      .returning();
    const [b] = await db
      .insert(hubs)
      .values({ name: `hub-b-${suffix}` })
      .returning();
    const fromHubId = a?.id ?? "";
    const toHubId = b?.id ?? "";

    await db.insert(hubDriveTimes).values({ fromHubId, toHubId, minutes: 60 });
    await expect(
      db.insert(hubDriveTimes).values({ fromHubId, toHubId, minutes: 90 }),
    ).rejects.toThrow();
  });

  it("stores a standby truck's hub (BR-25)", async () => {
    const suffix = crypto.randomUUID();
    const [hub] = await db
      .insert(hubs)
      .values({ name: `hub-${suffix}` })
      .returning();
    const [truck] = await db
      .insert(trucks)
      .values({ name: `truck-${suffix}`, standbyHubId: hub?.id })
      .returning();
    expect(truck?.standbyHubId).toBe(hub?.id);
  });
});
