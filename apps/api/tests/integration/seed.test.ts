import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadEnv } from "../../src/config/env";
import { createDb } from "../../src/lib/db";
import {
  dispatchers,
  hubDriveTimes,
  hubs,
  temperatureClasses,
  trips,
  trucks,
  zones,
} from "../../src/modules/trucks/trucks.schema";

const databaseUrl = loadEnv().DATABASE_URL;
const seedScript = fileURLToPath(new URL("../../src/lib/seed.ts", import.meta.url));
const db = createDb(databaseUrl);

function runSeed() {
  execFileSync("node", ["--import", "tsx", seedScript], {
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "pipe",
  });
}

async function counts() {
  const [hubRows, driveTimeRows, truckRows, zoneRows, tripRows, dispatcherRows, classRows] =
    await Promise.all([
      db.select().from(hubs),
      db.select().from(hubDriveTimes),
      db.select().from(trucks),
      db.select().from(zones),
      db.select().from(trips),
      db.select().from(dispatchers),
      db.select().from(temperatureClasses),
    ]);
  return {
    hubs: hubRows.length,
    driveTimes: driveTimeRows.length,
    trucks: truckRows.length,
    zones: zoneRows.length,
    trips: tripRows.length,
    dispatchers: dispatcherRows.length,
    classes: classRows.length,
  };
}

beforeAll(async () => {
  // Other test files leave their own throwaway rows in these tables; the
  // seed script's "already seeded" check (and this file's exact counts)
  // need a genuinely empty starting point regardless of run order.
  await db.execute(
    sql`truncate table trips, zones, hub_drive_times, trucks, hubs, dispatchers, temperature_classes restart identity cascade`,
  );
  runSeed();
});

afterAll(async () => {
  await db.$client.end();
});

describe("seed", () => {
  it("inserts the seed data described by BR-7", async () => {
    expect(await counts()).toEqual({
      hubs: 4,
      driveTimes: 12,
      trucks: 10,
      zones: 20,
      trips: 20,
      dispatchers: 4,
      classes: 2,
    });
  });

  it("gives every trip full free capacity (BR-7, Q-50): no booked-slot column exists", async () => {
    const [trip] = await db.select().from(trips).limit(1);
    expect(trip).not.toHaveProperty("bookedSlots");
  });

  it("stores the frozen and chilled ranges from BR-2", async () => {
    const classRows = await db.select().from(temperatureClasses);
    const frozen = classRows.find((row) => row.name === "frozen");
    const chilled = classRows.find((row) => row.name === "chilled");
    expect(frozen).toMatchObject({ setPoint: -20, minTemp: null, maxTemp: -18 });
    expect(chilled).toMatchObject({ minTemp: 2, maxTemp: 8 });
  });

  it("gives exactly two standby trucks a hub and the rest none (BR-7, BR-25)", async () => {
    const truckRows = await db.select().from(trucks);
    expect(truckRows.filter((truck) => truck.standbyHubId !== null)).toHaveLength(2);
  });

  it("chains each trip's arrival to its departure plus the real drive time (BR-4)", async () => {
    const [tripRows, driveTimeRows] = await Promise.all([
      db.select().from(trips),
      db.select().from(hubDriveTimes),
    ]);
    for (const trip of tripRows) {
      const drive = driveTimeRows.find(
        (d) => d.fromHubId === trip.originHubId && d.toHubId === trip.destinationHubId,
      );
      expect(drive).toBeDefined();
      const expectedArrival = trip.departsAt.getTime() + (drive?.minutes ?? 0) * 60_000;
      expect(trip.arrivesAt.getTime()).toBe(expectedArrival);
    }
  });

  it("is safe to run twice (BR-7): a second run adds nothing", async () => {
    runSeed();
    expect(await counts()).toEqual({
      hubs: 4,
      driveTimes: 12,
      trucks: 10,
      zones: 20,
      trips: 20,
      dispatchers: 4,
      classes: 2,
    });
  });
});
