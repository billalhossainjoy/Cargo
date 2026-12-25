import {
  boolean,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

// BR-2: stored as data, not an enum, so more classes can be added later.
// minTemp/maxTemp are the acceptable range; null means no bound on that side
// (frozen has no stated lower bound, only "out of range when warmer than -18").
// spoilageLimitMinutes (BR-21): the class's own configurable spoilage limit,
// kept as data alongside its range for the same reason — chilled 60, frozen
// 120 are the seeded values, not a hardcoded mapping in application code.
export const temperatureClasses = pgTable("temperature_classes", {
  id: uuid().primaryKey().defaultRandom(),
  name: text().notNull().unique(),
  setPoint: integer(),
  minTemp: integer(),
  maxTemp: integer(),
  spoilageLimitMinutes: integer(),
});

// BR-6: hubs exist only as seed data.
export const hubs = pgTable("hubs", {
  id: uuid().primaryKey().defaultRandom(),
  name: text().notNull().unique(),
});

// BR-7: hub-to-hub drive times, directional.
export const hubDriveTimes = pgTable(
  "hub_drive_times",
  {
    fromHubId: uuid()
      .notNull()
      .references(() => hubs.id),
    toHubId: uuid()
      .notNull()
      .references(() => hubs.id),
    minutes: integer().notNull(),
  },
  (table) => [primaryKey({ columns: [table.fromHubId, table.toHubId] })],
);

export const trucks = pgTable("trucks", {
  id: uuid().primaryKey().defaultRandom(),
  name: text().notNull().unique(),
  // BR-25(b): a standby truck's hub. Null once it has a trip.
  standbyHubId: uuid().references(() => hubs.id),
});

// BR-5: zone status is cooling ok or failed.
export const zoneStatusEnum = pgEnum("zone_status", ["ok", "failed"]);

// BR-1: one or more zones per truck, each one temperature class and a fixed slot count.
// lastReadingAt (BR-19, decision 007): the zone's most recent IoT reading,
// used to detect 60 seconds of silence. status is also the source of truth
// for a declared cooling failure (decision 007) from phase 4 on.
export const zones = pgTable("zones", {
  id: uuid().primaryKey().defaultRandom(),
  truckId: uuid()
    .notNull()
    .references(() => trucks.id),
  temperatureClassId: uuid()
    .notNull()
    .references(() => temperatureClasses.id),
  slotCount: integer().notNull(),
  status: zoneStatusEnum().notNull().default("ok"),
  lastReadingAt: timestamp({ withTimezone: true }),
});

// BR-5: trip status.
export const tripStatusEnum = pgEnum("trip_status", [
  "scheduled",
  "in_transit",
  "completed",
  "broken_down",
]);

// BR-4: a direct run between two hubs with a departure and arrival time.
// predictedArrivalAt (BR-20): overwritten by each new delay event; null
// means on schedule (falls back to arrivesAt). brokenDownAt/resolvedAt/
// resolvedBy/resolveReason (BR-41, BR-48, decision 007): breakdown
// metadata, recorded here instead of a separate fault table since a truck
// has at most one active trip, so at most one of its trips is ever
// broken_down at a time.
export const trips = pgTable("trips", {
  id: uuid().primaryKey().defaultRandom(),
  truckId: uuid()
    .notNull()
    .references(() => trucks.id),
  originHubId: uuid()
    .notNull()
    .references(() => hubs.id),
  destinationHubId: uuid()
    .notNull()
    .references(() => hubs.id),
  departsAt: timestamp({ withTimezone: true }).notNull(),
  arrivesAt: timestamp({ withTimezone: true }).notNull(),
  status: tripStatusEnum().notNull().default("scheduled"),
  predictedArrivalAt: timestamp({ withTimezone: true }),
  brokenDownAt: timestamp({ withTimezone: true }),
  resolvedAt: timestamp({ withTimezone: true }),
  resolvedBy: text(),
  resolveReason: text(),
  // BR-61, BR-80: a trip created for a standby truck's rescue; customers cannot book it.
  isRescueTrip: boolean().notNull().default(false),
  // BR-82: took rescue cargo while scheduled, so it stays bookable until marked in transit.
  rescueAssigned: boolean().notNull().default(false),
});

// BR-7: a seeded list of names, used starting phase 7 (BR-37).
export const dispatchers = pgTable("dispatchers", {
  id: uuid().primaryKey().defaultRandom(),
  name: text().notNull().unique(),
});
