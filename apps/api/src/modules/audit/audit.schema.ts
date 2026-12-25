import { jsonb, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

// BR-38: the categories the audit trail records.
export const auditCategoryEnum = pgEnum("audit_category", [
  "booking",
  "rejection",
  "alert",
  "fault",
  "rescue_plan",
  "ai_text",
  "decision",
  "losing_attempt",
]);

// Append-only: a migration blocks UPDATE and DELETE on this table (decision 002).
export const auditEntries = pgTable("audit_entries", {
  id: uuid().primaryKey().defaultRandom(),
  occurredAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  category: auditCategoryEnum().notNull(),
  entityType: text().notNull(),
  entityId: text().notNull(),
  summary: text().notNull(),
  payload: jsonb().notNull(),
  actor: text(),
  // BR-76: lets the history be filtered by emergency case.
  caseId: uuid(),
});
