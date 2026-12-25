import type { Db } from "../../lib/db";
import { recordAuditEntry } from "../audit";
import { publishEvent } from "../events";
import { EXPLANATION_TIMEOUT_MS } from "./rescue.config";
import { findZoneAlertContext } from "./rescue.repository";
import { buildExplanationPrompt, computeResultFingerprint } from "./rescue-explanation.engine";
import { callOllamaExplanation } from "./rescue-explanation.ollama";
import {
  findCurrentExplanation,
  findExplanationContext,
  findZoneAlertOutcome,
  insertPendingExplanation,
  supersedeCurrentExplanation,
  updateExplanationResult,
} from "./rescue-explanation.repository";

export interface ExplanationAiConfig {
  baseUrl: string;
  model: string;
}

/**
 * Generates (or reuses) the current AI explanation for one zone alert's
 * rescue-plan result (BR-57 to BR-59). Always called after a plan-generation
 * attempt for the same zone alert has already completed — never awaited by
 * it (BR-40, R-5). Bails silently when the zone alert no longer qualifies
 * (mirrors `generateRescuePlan`'s own gate), the same as phase 5's stop
 * condition for a recovered/closed zone alert.
 */
export async function maybeGenerateExplanation(
  db: Db,
  zoneAlertId: string,
  aiConfig: ExplanationAiConfig,
): Promise<void> {
  const alertContext = await findZoneAlertContext(db, zoneAlertId);
  if (alertContext?.type !== "cooling_failure" || alertContext.status !== "open") {
    return;
  }

  const outcome = await findZoneAlertOutcome(db, zoneAlertId);
  const fingerprint = computeResultFingerprint(outcome);

  // BR-59: an unchanged result reuses the existing explanation; Ollama is
  // never called again for it. A "pending" row was abandoned
  // by a crash or restart (`sweepExplanations` never overlaps), so retry it.
  const existing = await findCurrentExplanation(db, zoneAlertId);
  if (existing?.resultFingerprint === fingerprint && existing.textStatus !== "pending") {
    return;
  }

  // Gathered BEFORE writing any row: if the context has gone missing (the
  // stranded cargo/trip disappeared between the outcome check above and
  // now — the same kind of race `generateRescuePlan` itself guards
  // against), bail out having written nothing, rather than leaving a
  // pending row behind with nothing left to ever resolve it.
  const promptContext = await findExplanationContext(db, zoneAlertId);
  if (!promptContext) {
    return;
  }

  // Supersede-then-insert-pending commits before Ollama is ever called, so a
  // reader sees "pending" immediately rather than a stale explanation for
  // the old result while the model runs.
  const pending = await db.transaction(async (tx) => {
    await supersedeCurrentExplanation(tx, zoneAlertId);
    return insertPendingExplanation(tx, {
      zoneAlertId,
      rescuePlanId: outcome.rescuePlanId,
      outcome: outcome.outcome,
      resultFingerprint: fingerprint,
      modelName: aiConfig.model,
    });
  });

  const plan =
    outcome.outcome === "none"
      ? null
      : {
          fullyCovered: outcome.fullyCovered ?? false,
          reachMinutes: outcome.reachMinutes ?? 0,
          truckCount: outcome.truckCount ?? 0,
          late: outcome.late ?? false,
          legs: outcome.legs,
        };

  const prompt = buildExplanationPrompt({
    outcome: outcome.outcome,
    zoneTruckName: promptContext.zoneTruckName,
    temperatureClassName: promptContext.temperatureClassName,
    strandedPalletCount: promptContext.strandedPalletCount,
    remainingSpoilageMinutes: promptContext.remainingSpoilageMinutes,
    plan,
  });

  const result = await callOllamaExplanation(prompt, {
    baseUrl: aiConfig.baseUrl,
    model: aiConfig.model,
    timeoutMs: EXPLANATION_TIMEOUT_MS,
  });

  await db.transaction(async (tx) => {
    // The plan sweep keeps running during the call; a result for a plan that
    // has since changed is discarded and the next run explains the new one.
    const latest = await findZoneAlertOutcome(tx, zoneAlertId);
    if (computeResultFingerprint(latest) !== fingerprint) {
      return;
    }
    const tookEffect = await updateExplanationResult(tx, pending.id, {
      textStatus: result ? "ready" : "unavailable",
      summary: result?.summary ?? null,
      reason: result?.reason ?? null,
    });
    if (!tookEffect) {
      return;
    }

    if (result) {
      await recordAuditEntry(tx, {
        category: "ai_text",
        entityType: "zone_alert",
        entityId: zoneAlertId,
        caseId: alertContext.caseId,
        summary: `Zone alert ${zoneAlertId} rescue-plan explanation generated (${outcome.outcome})`,
        payload: {
          outcome: outcome.outcome,
          rescuePlanId: outcome.rescuePlanId,
          summary: result.summary,
          reason: result.reason,
          modelName: aiConfig.model,
        },
      });
    }

    await publishEvent(tx, {
      entityType: "rescue-plan-explanation",
      entityId: zoneAlertId,
      payload: { textStatus: result ? "ready" : "unavailable" },
    });
  });
}
