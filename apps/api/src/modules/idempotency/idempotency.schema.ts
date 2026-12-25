import { integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

// BR-15: every booking/cancel request carries an idempotency key; the same
// key with the same content replays this row's response instead of
// re-running the request. Kept 24 hours (enforced at the point a key is
// reused, in idempotency.repository.ts), after which the key no longer
// matches and the row is overwritten by the next request reusing it.
export const idempotencyKeys = pgTable("idempotency_keys", {
  id: uuid().primaryKey().defaultRandom(),
  key: text().notNull().unique(),
  requestHash: text().notNull(),
  responseStatus: integer().notNull(),
  responseBody: jsonb().notNull(),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});
