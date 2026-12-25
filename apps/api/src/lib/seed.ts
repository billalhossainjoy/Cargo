import type { InferInsertModel } from "drizzle-orm";
import { loadEnv } from "../config/env";
import { tripZoneCapacity } from "../modules/booking/booking.schema";
import {
  dispatchers,
  hubDriveTimes,
  hubs,
  temperatureClasses,
  trips,
  trucks,
  zones,
} from "../modules/trucks/trucks.schema";
import { createDb } from "./db";
import { logger } from "./logger";

const db = createDb(loadEnv().DATABASE_URL);

// BR-7: 4 hubs with generic names.
const HUB_NAMES = ["Hub North", "Hub South", "Hub East", "Hub West"] as const;

// BR-7: hub-to-hub drive times. Demo figures (Q-49): deterministic, both
// directions equal, every pair connected.
const DRIVE_MINUTES: Record<string, number> = {
  "Hub East|Hub North": 180,
  "Hub East|Hub South": 180,
  "Hub East|Hub West": 240,
  "Hub North|Hub South": 240,
  "Hub North|Hub West": 180,
  "Hub South|Hub West": 180,
};

function driveMinutes(a: string, b: string): number {
  const minutes = DRIVE_MINUTES[[a, b].sort().join("|")];
  if (minutes === undefined) {
    throw new Error(`Seed: no drive time between ${a} and ${b}`);
  }
  return minutes;
}

function hubNameAt(index: number): (typeof HUB_NAMES)[number] {
  const name = HUB_NAMES[((index % HUB_NAMES.length) + HUB_NAMES.length) % HUB_NAMES.length];
  if (!name) {
    throw new Error(`Seed: no hub at index ${index}`);
  }
  return name;
}

// BR-7: dispatcher names, used starting phase 7 (BR-37).
const DISPATCHER_NAMES = ["Alex Rivera", "Jordan Lee", "Sam Okafor", "Priya Nair"];

// BR-7: 10 trucks, 2 standing by. About 20 trips across the other 8, 3 each
// for the first 4 and 2 each for the rest (demo figures, Q-49).
const TRUCK_COUNT = 10;
const STANDBY_COUNT = 2;
const TRIPS_PER_ACTIVE_TRUCK = [3, 3, 3, 3, 2, 2, 2, 2];
const FROZEN_SLOT_COUNT = 18;
const CHILLED_SLOT_COUNT = 22;

// All inserts run in one transaction: a failure partway through must never
// leave a half-seeded database that the "already seeded" check below would
// then treat as done.
async function seed(tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) {
  const existing = await tx.select().from(temperatureClasses).limit(1);
  if (existing.length > 0) {
    logger.info("Seed: already seeded, nothing to do");
    return;
  }

  // BR-2, BR-21: classes stored as data, with the ranges and spoilage
  // limits the owner specified.
  const classRows = await tx
    .insert(temperatureClasses)
    .values([
      { name: "frozen", setPoint: -20, maxTemp: -18, spoilageLimitMinutes: 120 },
      { name: "chilled", minTemp: 2, maxTemp: 8, spoilageLimitMinutes: 60 },
    ])
    .returning();
  const frozenId = classRows.find((row) => row.name === "frozen")?.id;
  const chilledId = classRows.find((row) => row.name === "chilled")?.id;
  if (!frozenId || !chilledId) {
    throw new Error("Seed: temperature classes missing after insert");
  }

  const hubRows = await tx
    .insert(hubs)
    .values(HUB_NAMES.map((name) => ({ name })))
    .returning();
  const hubIdByName = new Map(hubRows.map((row) => [row.name, row.id]));
  const hubId = (name: string): string => {
    const id = hubIdByName.get(name);
    if (!id) {
      throw new Error(`Seed: hub ${name} missing after insert`);
    }
    return id;
  };

  const driveTimeValues: InferInsertModel<typeof hubDriveTimes>[] = [];
  for (const from of HUB_NAMES) {
    for (const to of HUB_NAMES) {
      if (from !== to) {
        driveTimeValues.push({
          fromHubId: hubId(from),
          toHubId: hubId(to),
          minutes: driveMinutes(from, to),
        });
      }
    }
  }
  await tx.insert(hubDriveTimes).values(driveTimeValues);

  await tx.insert(dispatchers).values(DISPATCHER_NAMES.map((name) => ({ name })));

  const truckNames = Array.from(
    { length: TRUCK_COUNT },
    (_, i) => `Truck ${String(i + 1).padStart(2, "0")}`,
  );
  const truckRows = await tx
    .insert(trucks)
    .values(
      truckNames.map((name, i) => ({
        name,
        standbyHubId: i < STANDBY_COUNT ? hubId(hubNameAt(i)) : null,
      })),
    )
    .returning();

  const zoneRows = await tx
    .insert(zones)
    .values(
      truckRows.flatMap((truck) => [
        { truckId: truck.id, temperatureClassId: frozenId, slotCount: FROZEN_SLOT_COUNT },
        { truckId: truck.id, temperatureClassId: chilledId, slotCount: CHILLED_SLOT_COUNT },
      ]),
    )
    .returning();
  const zonesByTruck = new Map<string, typeof zoneRows>();
  for (const zone of zoneRows) {
    const list = zonesByTruck.get(zone.truckId) ?? [];
    list.push(zone);
    zonesByTruck.set(zone.truckId, list);
  }

  // BR-4, BR-7: each active truck runs a chain of direct trips around the
  // hubs, departing after seeding (times relative to startup) with every
  // trip's arrival matching its own departure plus the real drive time.
  const activeTrucks = truckRows.slice(STANDBY_COUNT);
  const tripValues: InferInsertModel<typeof trips>[] = [];
  const now = Date.now();
  activeTrucks.forEach((truck, truckIndex) => {
    const legCount = TRIPS_PER_ACTIVE_TRUCK[truckIndex] ?? 0;
    let departsAt = new Date(now + (30 + truckIndex * 15) * 60_000);
    for (let leg = 0; leg < legCount; leg++) {
      const origin = hubNameAt(truckIndex + leg);
      const destination = hubNameAt(truckIndex + leg + 1);
      const arrivesAt = new Date(departsAt.getTime() + driveMinutes(origin, destination) * 60_000);
      tripValues.push({
        truckId: truck.id,
        originHubId: hubId(origin),
        destinationHubId: hubId(destination),
        departsAt,
        arrivesAt,
      });
      departsAt = new Date(arrivesAt.getTime() + 15 * 60_000);
    }
  });
  const tripRows = await tx.insert(trips).values(tripValues).returning();

  // Phase 3 (BR-4, BR-9): every trip starts with full free capacity in
  // each of its truck's zones.
  await tx.insert(tripZoneCapacity).values(
    tripRows.flatMap((trip) =>
      (zonesByTruck.get(trip.truckId) ?? []).map((zone) => ({
        tripId: trip.id,
        zoneId: zone.id,
        slotCount: zone.slotCount,
        bookedSlots: 0,
      })),
    ),
  );

  logger.info(
    `Seed: inserted ${hubRows.length} hubs, ${truckRows.length} trucks (${STANDBY_COUNT} standby), ${tripValues.length} trips`,
  );
}

await db.transaction(seed);
await db.$client.end();
