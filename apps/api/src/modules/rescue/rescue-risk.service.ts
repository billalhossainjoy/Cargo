import type { SetRiskStatusRequest } from "@cargo/shared";
import { and, eq, inArray } from "drizzle-orm";
import { AppError } from "../../errors/app-error";
import type { Db } from "../../lib/db";
import { zoneAlerts } from "../alerts/alerts.schema";
import { recordAuditEntry } from "../audit";
import { bookingAllocations, bookings } from "../booking/booking.schema";
import { publishEvent } from "../events";
import { findDispatcherByName } from "../trucks";
import { trips, zones } from "../trucks/trucks.schema";
import { lockRescue } from "./rescue.context";
import { generateRescuePlan } from "./rescue.service";

/**
 * Sets one allocation's risk status (BR-72, BR-73, BR-81). At risk and lost
 * need cargo in a failed zone; lost is final. Lost cargo leaves planning, but
 * its slots stay occupied (BR-74).
 */
export async function setRiskStatus(db: Db, allocationId: string, request: SetRiskStatusRequest) {
  const zoneAlertId = await db.transaction(async (tx) => {
    const [found] = await tx
      .select({
        zoneId: bookingAllocations.zoneId,
        tripStatus: trips.status,
        zoneStatus: zones.status,
      })
      .from(bookingAllocations)
      .innerJoin(trips, eq(trips.id, bookingAllocations.tripId))
      .innerJoin(zones, eq(zones.id, bookingAllocations.zoneId))
      .where(eq(bookingAllocations.id, allocationId));
    if (!found) {
      throw new AppError(404, "Unknown booking allocation");
    }
    if (!(await findDispatcherByName(tx, request.dispatcherName))) {
      throw new AppError(400, "Unknown dispatcher name");
    }
    const [alert] = await tx
      .select({ id: zoneAlerts.id, caseId: zoneAlerts.caseId })
      .from(zoneAlerts)
      .where(
        and(
          eq(zoneAlerts.zoneId, found.zoneId),
          eq(zoneAlerts.status, "open"),
          eq(zoneAlerts.type, "cooling_failure"),
        ),
      );
    // Serializes with a rescue moving this cargo.
    if (alert) {
      await lockRescue(tx, alert.id);
    }
    const [allocation] = await tx
      .select()
      .from(bookingAllocations)
      .where(eq(bookingAllocations.id, allocationId))
      .for("update");
    if (!allocation) {
      throw new AppError(404, "Unknown booking allocation");
    }
    if (allocation.riskStatus === "lost") {
      throw new AppError(409, "Lost is final");
    }
    if (allocation.riskStatus === request.riskStatus) {
      throw new AppError(409, `Cargo is already ${request.riskStatus}`);
    }
    if (request.riskStatus !== "normal") {
      const [active] = await tx
        .select({ id: bookings.id })
        .from(bookings)
        .where(
          and(
            eq(bookings.id, allocation.bookingId),
            inArray(bookings.status, ["confirmed", "in_transit"]),
          ),
        );
      const inFailedZone =
        found.zoneStatus === "failed" &&
        allocation.zoneId === found.zoneId &&
        (found.tripStatus === "in_transit" || found.tripStatus === "broken_down");
      if (!active || !inFailedZone) {
        throw new AppError(409, "Only cargo in a failed temperature zone can be marked");
      }
    }

    await tx
      .update(bookingAllocations)
      .set({ riskStatus: request.riskStatus })
      .where(eq(bookingAllocations.id, allocationId));
    await recordAuditEntry(tx, {
      category: "decision",
      entityType: "booking",
      entityId: allocation.bookingId,
      caseId: alert?.caseId,
      summary: `${request.dispatcherName} marked ${allocation.palletCount} pallet(s) ${request.riskStatus}`,
      payload: { allocationId, riskStatus: request.riskStatus, reason: request.reason },
      actor: request.dispatcherName,
    });
    await publishEvent(tx, { entityType: "booking", entityId: allocation.bookingId, payload: {} });
    return alert?.id;
  });
  if (zoneAlertId) {
    await generateRescuePlan(db, zoneAlertId);
  }
  return { allocationId, riskStatus: request.riskStatus };
}
