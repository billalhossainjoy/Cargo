import { sql } from "drizzle-orm";
import { pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { zoneAlerts } from "../alerts/alerts.schema";
import { rescuePlans } from "./rescue.schema";

// BR-57: keyed by zone alert, one explanation per zone alert's current
// rescue-plan result, never one per case. BR-58: rescuePlanId is nullable
// because the "no feasible plan at all" outcome (BR-32) deliberately has no
// rescue_plans row to point to (005-rescue-planner.md's Data section) — see
// `outcome` below instead. status flips to superseded (never deleted,
// BR-38) the moment a newer result for the same zone alert is detected;
// a partial unique index keeps at most one current row, the same pattern
// `rescue_plans` and `emergency_cases` already use.
export const rescueExplanationOutcomeEnum = pgEnum("rescue_explanation_outcome", [
  "full",
  "partial",
  "none",
]);
export const rescueExplanationStatusEnum = pgEnum("rescue_explanation_status", [
  "current",
  "superseded",
]);
// BR-40: pending while the model call is in flight (or hasn't started),
// ready once validated output is stored, unavailable on timeout/down/
// invalid output — all three shown distinctly in the console.
export const explanationTextStatusEnum = pgEnum("explanation_text_status", [
  "pending",
  "ready",
  "unavailable",
]);

export const rescuePlanExplanations = pgTable(
  "rescue_plan_explanations",
  {
    id: uuid().primaryKey().defaultRandom(),
    zoneAlertId: uuid()
      .notNull()
      .references(() => zoneAlerts.id),
    rescuePlanId: uuid().references(() => rescuePlans.id),
    status: rescueExplanationStatusEnum().notNull().default("current"),
    outcome: rescueExplanationOutcomeEnum().notNull(),
    // BR-59: a plain string fingerprint of "what the explanation would say"
    // (outcome + fullyCovered + truckCount + late + the sorted set of truck
    // IDs, or just "none") — compared before calling Ollama again; an
    // unchanged fingerprint reuses the existing row instead (006-ai-
    // explanations.md's Data section).
    resultFingerprint: text().notNull(),
    textStatus: explanationTextStatusEnum().notNull().default("pending"),
    summary: text(),
    reason: text(),
    modelName: text().notNull(),
    generatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("rescue_plan_explanations_one_current_per_zone_alert")
      .on(table.zoneAlertId)
      .where(sql`${table.status} = 'current'`),
  ],
);
