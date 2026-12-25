import type { ConfirmTransferRequest } from "@cargo/shared";
import { eq } from "drizzle-orm";
import { AppError } from "../../errors/app-error";
import type { Db } from "../../lib/db";
import { zoneAlerts } from "../alerts/alerts.schema";
import { recordAuditEntry } from "../audit";
import { publishEvent } from "../events";
import { findDispatcherByName } from "../trucks";
import { rescueDecisions, rescueLegs } from "./rescue-decision.schema";

/** BR-77: a dispatcher confirms the cargo transfer, once per rescue truck leg. */
export async function confirmTransfer(db: Db, legId: string, request: ConfirmTransferRequest) {
  return db.transaction(async (tx) => {
    const [leg] = await tx.select().from(rescueLegs).where(eq(rescueLegs.id, legId)).for("update");
    if (!leg) {
      throw new AppError(404, "Unknown rescue leg");
    }
    if (!(await findDispatcherByName(tx, request.dispatcherName))) {
      throw new AppError(400, "Unknown dispatcher name");
    }
    if (leg.transferConfirmedAt) {
      throw new AppError(409, `Transfer already confirmed by ${leg.transferConfirmedBy}`);
    }
    await tx
      .update(rescueLegs)
      .set({ transferConfirmedAt: new Date(), transferConfirmedBy: request.dispatcherName })
      .where(eq(rescueLegs.id, legId));

    const [alert] = await tx
      .select({ id: zoneAlerts.id, caseId: zoneAlerts.caseId })
      .from(rescueDecisions)
      .innerJoin(zoneAlerts, eq(zoneAlerts.id, rescueDecisions.zoneAlertId))
      .where(eq(rescueDecisions.id, leg.decisionId));
    await recordAuditEntry(tx, {
      category: "decision",
      entityType: "rescue_leg",
      entityId: legId,
      caseId: alert?.caseId,
      summary: `${request.dispatcherName} confirmed the transfer of ${leg.palletCount} pallet(s)`,
      payload: { truckId: leg.truckId, tripId: leg.tripId },
      actor: request.dispatcherName,
    });
    await publishEvent(tx, {
      entityType: "rescue-plan",
      entityId: alert?.id ?? legId,
      payload: { transferConfirmed: legId },
    });
    return { legId };
  });
}
