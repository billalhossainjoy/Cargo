import { integer, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { zoneAlerts } from "../alerts/alerts.schema";
import { trips, trucks, zones } from "../trucks/trucks.schema";

/**
 * BR-66, decision 002: one version per zone alert's rescue, bumped when the
 * plan result changes or a decision applies. A decision must name the version
 * the dispatcher saw. resultKey is the current plan result, so an unchanged
 * recompute bumps nothing.
 */
export const rescueStates = pgTable("rescue_states", {
  zoneAlertId: uuid()
    .primaryKey()
    .references(() => zoneAlerts.id),
  version: integer().notNull().default(0),
  resultKey: text(),
});

export const decisionActionEnum = pgEnum("decision_action", ["approve", "reject", "override"]);
export const decisionOutcomeEnum = pgEnum("decision_outcome", ["applied", "lost_race"]);

// BR-36, BR-38, BR-75. rescuePlanId has no foreign key: it is history.
export const rescueDecisions = pgTable("rescue_decisions", {
  id: uuid().primaryKey().defaultRandom(),
  zoneAlertId: uuid()
    .notNull()
    .references(() => zoneAlerts.id),
  rescuePlanId: uuid(),
  action: decisionActionEnum().notNull(),
  outcome: decisionOutcomeEnum().notNull(),
  dispatcherName: text().notNull(),
  reason: text(),
  conflictReason: text(),
  seenVersion: integer().notNull(),
  decidedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

// BR-60, BR-77: one leg per rescue truck and zone an approval or override used.
export const rescueLegs = pgTable("rescue_legs", {
  id: uuid().primaryKey().defaultRandom(),
  decisionId: uuid()
    .notNull()
    .references(() => rescueDecisions.id),
  truckId: uuid()
    .notNull()
    .references(() => trucks.id),
  tripId: uuid()
    .notNull()
    .references(() => trips.id),
  zoneId: uuid()
    .notNull()
    .references(() => zones.id),
  palletCount: integer().notNull(),
  transferConfirmedAt: timestamp({ withTimezone: true }),
  transferConfirmedBy: text(),
});
