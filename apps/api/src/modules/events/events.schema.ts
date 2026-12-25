import { bigint, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

// decision 003: saved with the change that caused it, pushed via LISTEN/NOTIFY,
// and replayable by `sequence` after a reconnect.
export const events = pgTable("events", {
  id: uuid().primaryKey().defaultRandom(),
  sequence: bigint({ mode: "bigint" }).generatedAlwaysAsIdentity().notNull(),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  entityType: text().notNull(),
  entityId: text().notNull(),
  payload: jsonb().notNull(),
});
