import { integer, pgEnum, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";

// BR-2: stored as data, not an enum, so more classes can be added later.
// minTemp/maxTemp are the acceptable range; null means no bound on that side
// (frozen has no stated lower bound, only "out of range when warmer than -18").
export const temperatureClasses = pgTable("temperature_classes", {
  id: uuid().primaryKey().defaultRandom(),
  name: text().notNull().unique(),
  setPoint: integer(),
  minTemp: integer(),
  maxTemp: integer(),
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
});

// BR-5: trip status.
export const tripStatusEnum = pgEnum("trip_status", [
  "scheduled",
  "in_transit",
  "completed",
  "broken_down",
]);

// BR-4: a direct run between two hubs with a departure and arrival time.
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
});

// BR-7: a seeded list of names, used starting phase 7 (BR-37).
export const dispatchers = pgTable("dispatchers", {
  id: uuid().primaryKey().defaultRandom(),
  name: text().notNull().unique(),
});
