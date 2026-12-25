import type { DispatcherConflict, OverrideCandidate } from "@cargo/shared";
import { and, desc, eq, gte, isNull, ne, or } from "drizzle-orm";
import type { Db, DbLike } from "../../lib/db";
import { zoneAlerts } from "../alerts/alerts.schema";
import { trips, trucks, zones } from "../trucks/trucks.schema";
import { findEligibleCandidates, loadRescueSituation } from "./rescue.context";
import { rescueDecisions, rescueLegs } from "./rescue-decision.schema";

/** The applied decision that beat a dispatcher who saw `version` (BR-36). */
export async function findWinningDecision(tx: DbLike, zoneAlertId: string, version: number) {
  const [row] = await tx
    .select()
    .from(rescueDecisions)
    .where(
      and(
        eq(rescueDecisions.zoneAlertId, zoneAlertId),
        eq(rescueDecisions.outcome, "applied"),
        gte(rescueDecisions.seenVersion, version),
      ),
    )
    .orderBy(desc(rescueDecisions.decidedAt))
    .limit(1);
  return row;
}

export async function insertDecision(tx: DbLike, values: typeof rescueDecisions.$inferInsert) {
  const [row] = await tx.insert(rescueDecisions).values(values).returning();
  if (!row) {
    throw new Error("Insert into rescue_decisions returned no row");
  }
  return row;
}

/** BR-75: every losing attempt, newest first. */
export async function listConflicts(db: Db): Promise<DispatcherConflict[]> {
  const rows = await db
    .select({
      id: rescueDecisions.id,
      zoneAlertId: rescueDecisions.zoneAlertId,
      truckName: trucks.name,
      action: rescueDecisions.action,
      dispatcherName: rescueDecisions.dispatcherName,
      conflictReason: rescueDecisions.conflictReason,
      decidedAt: rescueDecisions.decidedAt,
    })
    .from(rescueDecisions)
    .innerJoin(zoneAlerts, eq(zoneAlerts.id, rescueDecisions.zoneAlertId))
    .innerJoin(zones, eq(zones.id, zoneAlerts.zoneId))
    .innerJoin(trucks, eq(trucks.id, zones.truckId))
    .where(eq(rescueDecisions.outcome, "lost_race"))
    .orderBy(desc(rescueDecisions.decidedAt));
  return rows.map((row) => ({ ...row, conflictReason: row.conflictReason ?? "" }));
}

/** The trucks an override may choose from (BR-69, BR-78). */
export async function listOverrideCandidates(
  db: Db,
  zoneAlertId: string,
): Promise<OverrideCandidate[]> {
  const situation = await loadRescueSituation(db, zoneAlertId);
  if (!situation) {
    return [];
  }
  const candidates = await findEligibleCandidates(db, situation);
  const truckNames = new Map(
    (await db.select().from(trucks)).map((truck) => [truck.id, truck.name]),
  );
  return candidates.map((candidate) => ({
    tripId: candidate.tripId,
    zoneId: candidate.zoneId,
    truckName: truckNames.get(candidate.truckId) ?? candidate.truckId,
    freeSlots: candidate.freeSlots,
  }));
}

/**
 * BR-49, BR-60: a case's rescue is active while any of its legs has no
 * confirmed transfer or an uncompleted trip.
 */
export async function hasUnendedRescue(tx: DbLike, caseId: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: rescueLegs.id })
    .from(rescueLegs)
    .innerJoin(rescueDecisions, eq(rescueDecisions.id, rescueLegs.decisionId))
    .innerJoin(zoneAlerts, eq(zoneAlerts.id, rescueDecisions.zoneAlertId))
    .innerJoin(trips, eq(trips.id, rescueLegs.tripId))
    .where(
      and(
        eq(zoneAlerts.caseId, caseId),
        or(isNull(rescueLegs.transferConfirmedAt), ne(trips.status, "completed")),
      ),
    )
    .limit(1);
  return row !== undefined;
}
