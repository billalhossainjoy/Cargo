import { sql } from "drizzle-orm";
import { check, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { trips, trucks, zones } from "../trucks/trucks.schema";

// BR-17, BR-50, R-3: one row per message ID ever processed, checked before
// any alert/clock/case effect. No response body to replay (unlike
// idempotency_keys, decision 002) since ingestion has no caller waiting on a
// saved response — a repeat is simply a no-op.
export const iotMessageTypeEnum = pgEnum("iot_message_type", ["reading", "breakdown", "delay"]);

export const iotMessages = pgTable(
  "iot_messages",
  {
    id: uuid().primaryKey().defaultRandom(),
    messageId: text().notNull().unique(),
    messageType: iotMessageTypeEnum().notNull(),
    zoneId: uuid().references(() => zones.id),
    truckId: uuid().references(() => trucks.id),
    tripId: uuid().references(() => trips.id),
    payloadHash: text().notNull(),
    processedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      "iot_messages_target_matches_type",
      sql`
        (${table.messageType} = 'reading' and ${table.zoneId} is not null and ${table.truckId} is null and ${table.tripId} is null)
        or (${table.messageType} = 'breakdown' and ${table.truckId} is not null and ${table.zoneId} is null and ${table.tripId} is null)
        or (${table.messageType} = 'delay' and ${table.tripId} is not null and ${table.zoneId} is null and ${table.truckId} is null)
      `,
    ),
  ],
);

// BR-22: one open case per truck; a partial unique index backs that at the
// database level, the same way decision 002 backs capacity and idempotency.
export const emergencyCaseStatusEnum = pgEnum("emergency_case_status", ["open", "closed"]);

export const emergencyCases = pgTable(
  "emergency_cases",
  {
    id: uuid().primaryKey().defaultRandom(),
    truckId: uuid()
      .notNull()
      .references(() => trucks.id),
    status: emergencyCaseStatusEnum().notNull().default("open"),
    openedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp({ withTimezone: true }),
    closedBy: text(),
    closeReason: text(),
  },
  (table) => [
    uniqueIndex("emergency_cases_one_open_per_truck")
      .on(table.truckId)
      .where(sql`${table.status} = 'open'`),
  ],
);

// BR-18, BR-21, BR-42, BR-43, decision 007: type flips from warning to
// cooling_failure in place at the 2-minute mark; openedAt (the zone's first
// bad reading) never changes, anchoring the spoilage clock. zones.status
// is the source of truth for ok/failed (decision 007) — this table keeps
// only what that field can't express. recoveredAt (BR-49, decision 009):
// for a cooling_failure row only, whether its zone's most recent reading
// was back in range — the row's own status stays open regardless, until
// the case closes.
export const zoneAlertTypeEnum = pgEnum("zone_alert_type", ["warning", "cooling_failure"]);
export const zoneAlertStatusEnum = pgEnum("zone_alert_status", ["open", "cleared"]);

export const zoneAlerts = pgTable(
  "zone_alerts",
  {
    id: uuid().primaryKey().defaultRandom(),
    caseId: uuid()
      .notNull()
      .references(() => emergencyCases.id),
    zoneId: uuid()
      .notNull()
      .references(() => zones.id),
    type: zoneAlertTypeEnum().notNull().default("warning"),
    status: zoneAlertStatusEnum().notNull().default("open"),
    openedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    clearedAt: timestamp({ withTimezone: true }),
    recoveredAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    uniqueIndex("zone_alerts_one_open_per_zone")
      .on(table.zoneId)
      .where(sql`${table.status} = 'open'`),
  ],
);

// BR-19, BR-46: can be open at the same time as a zone_alerts row on the
// same zone, so it is not folded into that table.
export const zoneNoSignalWarnings = pgTable(
  "zone_no_signal_warnings",
  {
    id: uuid().primaryKey().defaultRandom(),
    caseId: uuid()
      .notNull()
      .references(() => emergencyCases.id),
    zoneId: uuid()
      .notNull()
      .references(() => zones.id),
    openedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    clearedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    uniqueIndex("zone_no_signal_warnings_one_open_per_zone")
      .on(table.zoneId)
      .where(sql`${table.clearedAt} is null`),
  ],
);
