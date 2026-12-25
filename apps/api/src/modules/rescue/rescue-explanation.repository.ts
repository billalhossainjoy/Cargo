import { and, eq } from "drizzle-orm";
import type { DbLike } from "../../lib/db";
import { zoneAlerts } from "../alerts/alerts.schema";
import { temperatureClasses, trucks } from "../trucks/trucks.schema";
import {
  findCurrentRescuePlan,
  findStrandedCargo,
  findStrandedTrip,
  findZoneAlertContext,
} from "./rescue.repository";
import { rescuePlanLegs, rescuePlans } from "./rescue.schema";
import type { ExplanationPromptLeg, RescuePlanOutcome } from "./rescue-explanation.engine";
import { rescuePlanExplanations } from "./rescue-explanation.schema";

/**
 * The current rescue-plan result for a zone alert, in the shape BR-59's
 * fingerprint check needs (see {@link RescuePlanOutcome}). `"none"` when no
 * `rescue_plans` row exists at all (BR-32's no-feasible-plan outcome).
 */
export async function findZoneAlertOutcome(
  db: DbLike,
  zoneAlertId: string,
): Promise<
  RescuePlanOutcome & {
    rescuePlanId: string | null;
    reachMinutes: number | null;
    legs: (ExplanationPromptLeg & { truckId: string })[];
  }
> {
  const plan = await findCurrentRescuePlan(db, zoneAlertId);
  if (!plan) {
    return {
      outcome: "none",
      rescuePlanId: null,
      fullyCovered: null,
      truckCount: null,
      late: null,
      reachMinutes: null,
      legs: [],
    };
  }

  const legs = await db
    .select({
      truckId: rescuePlanLegs.truckId,
      truckName: trucks.name,
      palletCount: rescuePlanLegs.palletCount,
      driveTimeMinutes: rescuePlanLegs.driveTimeMinutes,
      late: rescuePlanLegs.late,
    })
    .from(rescuePlanLegs)
    .innerJoin(trucks, eq(trucks.id, rescuePlanLegs.truckId))
    .where(eq(rescuePlanLegs.rescuePlanId, plan.id));

  return {
    outcome: plan.fullyCovered ? "full" : "partial",
    rescuePlanId: plan.id,
    fullyCovered: plan.fullyCovered,
    truckCount: plan.truckCount,
    late: plan.late,
    reachMinutes: plan.reachMinutes,
    legs,
  };
}

/**
 * Everything {@link buildExplanationPrompt} needs for one zone alert: the
 * stranded truck/class names, stranded pallet count, remaining spoilage
 * minutes (the same figures `generateRescuePlan` computes), and — for a
 * full/partial outcome — the current plan's own legs with their truck
 * names. Returns undefined when the zone alert, its stranded trip, or its
 * stranded cargo no longer exist (mirrors `generateRescuePlan`'s own early
 * returns).
 */
export async function findExplanationContext(db: DbLike, zoneAlertId: string) {
  const alertContext = await findZoneAlertContext(db, zoneAlertId);
  if (!alertContext) {
    return undefined;
  }

  const [truckRow] = await db
    .select({ name: trucks.name })
    .from(trucks)
    .where(eq(trucks.id, alertContext.truckId));
  const [classRow] = await db
    .select({ name: temperatureClasses.name })
    .from(temperatureClasses)
    .where(eq(temperatureClasses.id, alertContext.temperatureClassId));

  const strandedTrip = await findStrandedTrip(db, alertContext.truckId);
  if (!strandedTrip) {
    return undefined;
  }

  const strandedCargo = await findStrandedCargo(db, alertContext.zoneId, strandedTrip.id);
  if (strandedCargo.length === 0) {
    return undefined;
  }
  const strandedPalletCount = strandedCargo.reduce((sum, row) => sum + row.palletCount, 0);

  if (alertContext.spoilageLimitMinutes === null) {
    return undefined;
  }
  const remainingSpoilageMinutes =
    (alertContext.openedAt.getTime() + alertContext.spoilageLimitMinutes * 60_000 - Date.now()) /
    60_000;

  return {
    zoneTruckName: truckRow?.name ?? "",
    temperatureClassName: classRow?.name ?? "",
    strandedPalletCount,
    remainingSpoilageMinutes,
  };
}

/** The current `rescue_plan_explanations` row for a zone alert, or undefined. */
export async function findCurrentExplanation(db: DbLike, zoneAlertId: string) {
  const [row] = await db
    .select()
    .from(rescuePlanExplanations)
    .where(
      and(
        eq(rescuePlanExplanations.zoneAlertId, zoneAlertId),
        eq(rescuePlanExplanations.status, "current"),
      ),
    );
  return row;
}

/** BR-38: the previous current row is kept, marked superseded, never deleted. */
export async function supersedeCurrentExplanation(tx: DbLike, zoneAlertId: string): Promise<void> {
  await tx
    .update(rescuePlanExplanations)
    .set({ status: "superseded" })
    .where(
      and(
        eq(rescuePlanExplanations.zoneAlertId, zoneAlertId),
        eq(rescuePlanExplanations.status, "current"),
      ),
    );
}

export interface NewPendingExplanationInput {
  zoneAlertId: string;
  rescuePlanId: string | null;
  outcome: "full" | "partial" | "none";
  resultFingerprint: string;
  modelName: string;
}

export async function insertPendingExplanation(tx: DbLike, input: NewPendingExplanationInput) {
  const [row] = await tx
    .insert(rescuePlanExplanations)
    .values({ ...input, textStatus: "pending" })
    .returning();
  if (!row) {
    throw new Error("Insert into rescue_plan_explanations returned no row");
  }
  return row;
}

export interface ExplanationResultInput {
  textStatus: "ready" | "unavailable";
  summary: string | null;
  reason: string | null;
}

/**
 * Updates a pending explanation's result, guarded by `status = 'current'`
 * (BR-59's "discard a stale result" failure case): if some other attempt
 * already superseded this row in the meantime, zero rows update and the
 * caller must treat this result as stale, not audit or publish an event for
 * it. Returns whether a row was actually updated.
 */
export async function updateExplanationResult(
  tx: DbLike,
  id: string,
  input: ExplanationResultInput,
): Promise<boolean> {
  const rows = await tx
    .update(rescuePlanExplanations)
    .set(input)
    .where(and(eq(rescuePlanExplanations.id, id), eq(rescuePlanExplanations.status, "current")))
    .returning({ id: rescuePlanExplanations.id });
  return rows.length > 0;
}

/** Every open `cooling_failure` zone alert that has a current rescue plan. */
export async function findZoneAlertsWithCurrentPlan(db: DbLike): Promise<string[]> {
  const rows = await db
    .select({ id: zoneAlerts.id })
    .from(zoneAlerts)
    .innerJoin(
      rescuePlans,
      and(eq(rescuePlans.zoneAlertId, zoneAlerts.id), eq(rescuePlans.status, "current")),
    )
    .where(and(eq(zoneAlerts.type, "cooling_failure"), eq(zoneAlerts.status, "open")));
  return rows.map((row) => row.id);
}
