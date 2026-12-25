import { sql } from "drizzle-orm";
import {
  boolean,
  integer,
  pgEnum,
  pgTable,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { zoneAlerts } from "../alerts/alerts.schema";
import { trips, trucks, zones } from "../trucks/trucks.schema";

// BR-51: a plan is generated only for a zone alert that is an open
// cooling_failure; status flips to superseded (never deleted, BR-38) once a
// later generation for the same zone alert replaces it. A partial unique
// index keeps at most one current row per zone alert, the same pattern as
// emergency_cases' one-open-per-truck (decision 002).
export const rescuePlanStatusEnum = pgEnum("rescue_plan_status", ["current", "superseded"]);

// fullyCovered (BR-28, BR-32): false marks the best-effort partial plan
// generated when no combination of candidates covers every stranded
// pallet. reachMinutes is the plan's slowest leg (BR-30) — null only when
// a plan row exists with zero legs is never created; a zone alert with no
// qualifying candidate at all simply has no current row (see rescue.repository).
export const rescuePlans = pgTable(
  "rescue_plans",
  {
    id: uuid().primaryKey().defaultRandom(),
    zoneAlertId: uuid()
      .notNull()
      .references(() => zoneAlerts.id),
    status: rescuePlanStatusEnum().notNull().default("current"),
    generatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    fullyCovered: boolean().notNull(),
    reachMinutes: integer().notNull(),
    truckCount: integer().notNull(),
    late: boolean().notNull(),
    // BR-71: kept as the current plan, but no longer offered for approval.
    rejectedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    uniqueIndex("rescue_plans_one_current_per_zone_alert")
      .on(table.zoneAlertId)
      .where(sql`${table.status} = 'current'`),
  ],
);

// BR-52: tripId is null for a standby candidate (BR-25(b)), which has none
// yet. zoneId is the rescue truck's own zone the cargo moves into, always
// of the cargo's exact class (BR-3).
export const rescuePlanLegs = pgTable("rescue_plan_legs", {
  id: uuid().primaryKey().defaultRandom(),
  rescuePlanId: uuid()
    .notNull()
    .references(() => rescuePlans.id),
  truckId: uuid()
    .notNull()
    .references(() => trucks.id),
  tripId: uuid().references(() => trips.id),
  zoneId: uuid()
    .notNull()
    .references(() => zones.id),
  palletCount: integer().notNull(),
  driveTimeMinutes: integer().notNull(),
  deliversAt: timestamp({ withTimezone: true }).notNull(),
  late: boolean().notNull(),
});
