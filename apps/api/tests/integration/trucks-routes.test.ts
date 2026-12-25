import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  dispatchersResponseSchema,
  hubsResponseSchema,
  tripsResponseSchema,
  trucksResponseSchema,
} from "@cargo/shared";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { loadEnv } from "../../src/config/env";
import { createDb } from "../../src/lib/db";

const databaseUrl = loadEnv().DATABASE_URL;
const db = createDb(databaseUrl);

beforeAll(async () => {
  // Other test files leave their own throwaway rows in these tables; these
  // tests need the real seed data to check BR-7's figures.
  await db.execute(
    sql`truncate table trips, zones, hub_drive_times, trucks, hubs, dispatchers, temperature_classes restart identity cascade`,
  );
  const seedScript = fileURLToPath(new URL("../../src/lib/seed.ts", import.meta.url));
  execFileSync("node", ["--import", "tsx", seedScript], {
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "pipe",
  });
});

afterAll(async () => {
  await db.$client.end();
});

describe("GET /api/hubs", () => {
  it("returns the 4 seeded hubs and all 12 drive times", async () => {
    const response = await createApp(db).request("/api/hubs");
    expect(response.status).toBe(200);
    const body = hubsResponseSchema.parse(await response.json());
    expect(body.hubs).toHaveLength(4);
    expect(body.driveTimes).toHaveLength(12);
  });
});

describe("GET /api/dispatchers", () => {
  it("returns the seeded dispatcher names (BR-37)", async () => {
    const response = await createApp(db).request("/api/dispatchers");
    expect(response.status).toBe(200);
    const body = dispatchersResponseSchema.parse(await response.json());
    expect(body.length).toBeGreaterThan(0);
    expect(body.every((dispatcher) => dispatcher.name.length > 0)).toBe(true);
  });
});

describe("GET /api/trucks", () => {
  it("returns 10 trucks, each with a frozen and a chilled zone", async () => {
    const response = await createApp(db).request("/api/trucks");
    expect(response.status).toBe(200);
    const body = trucksResponseSchema.parse(await response.json());
    expect(body).toHaveLength(10);
    for (const truck of body) {
      expect(truck.zones.map((zone) => zone.className).sort()).toEqual(["chilled", "frozen"]);
    }
    expect(body.filter((truck) => truck.standbyHubId !== null)).toHaveLength(2);
  });
});

describe("GET /api/trips", () => {
  it("returns the 20 seeded trips, each with its truck, hubs, and full free slots", async () => {
    const response = await createApp(db).request("/api/trips");
    expect(response.status).toBe(200);
    const body = tripsResponseSchema.parse(await response.json());
    expect(body).toHaveLength(20);
    for (const trip of body) {
      expect(trip.status).toBe("scheduled");
      expect(trip.truckName).toMatch(/^Truck \d{2}$/);
      expect(trip.originHubName).not.toBe(trip.destinationHubName);
      for (const zone of trip.zones) {
        expect(zone.freeSlots).toBe(zone.slotCount);
      }
    }
  });
});
