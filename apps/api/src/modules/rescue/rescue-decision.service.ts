import type {
  ApproveRescueRequest,
  DecisionConflict,
  OverrideRescueRequest,
  RejectRescueRequest,
} from "@cargo/shared";
import { and, eq } from "drizzle-orm";
import { AppError } from "../../errors/app-error";
import type { Db, DbLike } from "../../lib/db";
import { zoneAlerts } from "../alerts/alerts.schema";
import { recordAuditEntry } from "../audit";
import { publishEvent } from "../events";
import { findDispatcherByName } from "../trucks";
import { loadRescueSituation, lockRescue } from "./rescue.context";
import { findCurrentRescuePlan, supersedeCurrentRescuePlan } from "./rescue.repository";
import { rescuePlanLegs, rescuePlans } from "./rescue.schema";
import { generateRescuePlan } from "./rescue.service";
import { bumpRescueVersion, findRescueState } from "./rescue.state";
import { applyRescue, RescueRuleError } from "./rescue-decision.apply";
import { findWinningDecision, insertDecision } from "./rescue-decision.repository";

export type Decision =
  | ({ action: "approve" } & ApproveRescueRequest)
  | ({ action: "reject" } & RejectRescueRequest)
  | ({ action: "override" } & OverrideRescueRequest);

const PAST_TENSE = { approve: "approved", reject: "rejected", override: "overridden" } as const;

export type DecisionResult = { conflict: DecisionConflict } | { version: number };

/** BR-36, BR-38: the second dispatcher is told who won, and the attempt is kept. */
async function recordLostRace(
  tx: DbLike,
  zoneAlertId: string,
  caseId: string,
  decision: Decision,
  winner: NonNullable<Awaited<ReturnType<typeof findWinningDecision>>>,
): Promise<DecisionResult> {
  const conflictReason = `Already ${PAST_TENSE[winner.action]} by ${winner.dispatcherName} at ${winner.decidedAt.toISOString()}`;
  const attempt = await insertDecision(tx, {
    zoneAlertId,
    action: decision.action,
    outcome: "lost_race",
    dispatcherName: decision.dispatcherName,
    reason: "reason" in decision ? decision.reason : undefined,
    conflictReason,
    seenVersion: decision.version,
  });
  await recordAuditEntry(tx, {
    category: "losing_attempt",
    entityType: "zone_alert",
    entityId: zoneAlertId,
    caseId,
    summary: `${decision.dispatcherName} tried to ${decision.action}: ${conflictReason}`,
    payload: { decision, winningDecisionId: winner.id },
    actor: decision.dispatcherName,
  });
  await publishEvent(tx, { entityType: "dispatcher-conflict", entityId: attempt.id, payload: {} });
  return {
    conflict: {
      error: conflictReason,
      winner: {
        dispatcherName: winner.dispatcherName,
        action: winner.action,
        decidedAt: winner.decidedAt,
      },
    },
  };
}

async function decideTx(tx: DbLike, zoneAlertId: string, decision: Decision) {
  await lockRescue(tx, zoneAlertId);
  const [alert] = await tx
    .select({ caseId: zoneAlerts.caseId })
    .from(zoneAlerts)
    .where(eq(zoneAlerts.id, zoneAlertId));
  if (!alert) {
    throw new AppError(404, "Unknown zone alert");
  }
  if (!(await findDispatcherByName(tx, decision.dispatcherName))) {
    throw new AppError(400, "Unknown dispatcher name");
  }

  const state = await findRescueState(tx, zoneAlertId);
  if (state.version !== decision.version) {
    const winner = await findWinningDecision(tx, zoneAlertId, decision.version);
    if (winner) {
      return recordLostRace(tx, zoneAlertId, alert.caseId, decision, winner);
    }
    throw new AppError(409, "The plan has changed since you saw it; review it again");
  }

  const situation = await loadRescueSituation(tx, zoneAlertId);
  if (!situation) {
    throw new AppError(409, "There is no cargo to rescue on this zone alert");
  }
  const plan = await findCurrentRescuePlan(tx, zoneAlertId);
  if (decision.action !== "override") {
    if (!plan) {
      throw new AppError(409, "There is no rescue plan to decide on");
    }
    if (plan.rejectedAt) {
      throw new AppError(409, "This plan was rejected; override it or wait for a changed plan");
    }
  }

  const record = await insertDecision(tx, {
    zoneAlertId,
    rescuePlanId: plan?.id,
    action: decision.action,
    outcome: "applied",
    dispatcherName: decision.dispatcherName,
    reason: "reason" in decision ? decision.reason : undefined,
    seenVersion: decision.version,
  });

  let applied: Awaited<ReturnType<typeof applyRescue>> = [];
  if (decision.action === "reject") {
    // BR-71: the plan stays current, unoffered, until its result changes.
    await tx
      .update(rescuePlans)
      .set({ rejectedAt: new Date() })
      .where(and(eq(rescuePlans.zoneAlertId, zoneAlertId), eq(rescuePlans.status, "current")));
    await bumpRescueVersion(tx, zoneAlertId, state.resultKey);
  } else {
    const legs =
      decision.action === "override"
        ? decision.legs
        : await tx
            .select({
              tripId: rescuePlanLegs.tripId,
              zoneId: rescuePlanLegs.zoneId,
              palletCount: rescuePlanLegs.palletCount,
            })
            .from(rescuePlanLegs)
            .where(eq(rescuePlanLegs.rescuePlanId, plan?.id as string));
    // A full plan must still cover exactly the cargo it was made for.
    const total = legs.reduce((sum, leg) => sum + leg.palletCount, 0);
    if (decision.action === "approve" && plan?.fullyCovered && total !== situation.palletCount) {
      throw new RescueRuleError("The stranded cargo has changed since this plan was made");
    }
    applied = await applyRescue(
      tx,
      situation,
      record.id,
      legs,
      decision.action === "override" ? decision.reason : undefined,
    );
    await supersedeCurrentRescuePlan(tx, zoneAlertId);
    await bumpRescueVersion(tx, zoneAlertId, null);
  }

  await recordAuditEntry(tx, {
    category: "decision",
    entityType: "zone_alert",
    entityId: zoneAlertId,
    caseId: alert.caseId,
    summary: `${decision.dispatcherName} ${PAST_TENSE[decision.action]} the rescue for zone alert ${zoneAlertId}`,
    payload: {
      action: decision.action,
      reason: "reason" in decision ? decision.reason : null,
      rescuePlanId: plan?.id ?? null,
      legs: applied,
    },
    actor: decision.dispatcherName,
  });
  await publishEvent(tx, {
    entityType: "rescue-plan",
    entityId: zoneAlertId,
    payload: { decided: decision.action },
  });
  return { version: decision.version + 1 };
}

/**
 * One dispatcher decision (BR-33 to BR-36). Of competing ones only the first
 * takes effect (R-6). An approval that fails its re-check moves nothing and a
 * new plan is made (BR-31).
 */
export async function decideRescue(
  db: Db,
  zoneAlertId: string,
  decision: Decision,
): Promise<DecisionResult> {
  try {
    return await db.transaction((tx) => decideTx(tx, zoneAlertId, decision));
  } catch (error) {
    if (error instanceof RescueRuleError && decision.action === "approve") {
      await generateRescuePlan(db, zoneAlertId);
    }
    throw error;
  }
}
