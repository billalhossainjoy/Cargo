import { sql } from "drizzle-orm";
import {
  check,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { rescueLegs } from "../rescue/rescue-decision.schema";
import { hubs, temperatureClasses, trips, zones } from "../trucks/trucks.schema";

// BR-12: confirmed/cancelled here; in_transit/delivered follow the trip's
// own status through decision 006's manual action (BR-12, Q-53).
export const bookingStatusEnum = pgEnum("booking_status", [
  "confirmed",
  "in_transit",
  "delivered",
  "cancelled",
]);

// BR-8, BR-11, BR-12: one booking request, possibly split across trips.
export const bookings = pgTable("bookings", {
  id: uuid().primaryKey().defaultRandom(),
  customerName: text().notNull(),
  temperatureClassId: uuid()
    .notNull()
    .references(() => temperatureClasses.id),
  palletCount: integer().notNull(),
  originHubId: uuid()
    .notNull()
    .references(() => hubs.id),
  destinationHubId: uuid()
    .notNull()
    .references(() => hubs.id),
  latestArrivalAt: timestamp({ withTimezone: true }).notNull(),
  erpOrderReference: text().notNull(),
  status: bookingStatusEnum().notNull().default("confirmed"),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  cancelledAt: timestamp({ withTimezone: true }),
});

// BR-81: tracked per allocation; a booking shows the worst of its allocations.
export const riskStatusEnum = pgEnum("risk_status", ["normal", "at_risk", "lost"]);

// BR-10: one row per trip a booking's pallets were allocated to.
export const bookingAllocations = pgTable("booking_allocations", {
  id: uuid().primaryKey().defaultRandom(),
  bookingId: uuid()
    .notNull()
    .references(() => bookings.id),
  tripId: uuid()
    .notNull()
    .references(() => trips.id),
  zoneId: uuid()
    .notNull()
    .references(() => zones.id),
  palletCount: integer().notNull(),
  riskStatus: riskStatusEnum().notNull().default("normal"),
  // BR-63: set once a rescue has moved this cargo.
  rescueLegId: uuid().references(() => rescueLegs.id),
});

// BR-4, BR-9, decision 002: free slots per trip/zone, reset per trip since a
// truck's zones are fixed but its trips are not. bookedSlots is updated in
// the same transaction as the booking_allocations rows it backs; the check
// constraint is the database-level backstop decision 002 calls for.
export const tripZoneCapacity = pgTable(
  "trip_zone_capacity",
  {
    tripId: uuid()
      .notNull()
      .references(() => trips.id),
    zoneId: uuid()
      .notNull()
      .references(() => zones.id),
    slotCount: integer().notNull(),
    bookedSlots: integer().notNull().default(0),
  },
  (table) => [
    primaryKey({ columns: [table.tripId, table.zoneId] }),
    check(
      "trip_zone_capacity_within_bounds",
      sql`${table.bookedSlots} >= 0 and ${table.bookedSlots} <= ${table.slotCount}`,
    ),
  ],
);
