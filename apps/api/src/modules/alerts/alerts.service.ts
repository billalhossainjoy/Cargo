import type {
  CloseCaseRequest,
  CloseCaseResponse,
  IngestBreakdownRequest,
  IngestBreakdownResponse,
  IngestDelayRequest,
  IngestDelayResponse,
  IngestReadingRequest,
  IngestReadingResponse,
  ResolveBreakdownRequest,
  ResolveBreakdownResponse,
} from "@cargo/shared";
import { eq } from "drizzle-orm";
import { AppError } from "../../errors/app-error";
import type { Db } from "../../lib/db";
import { recordAuditEntry } from "../audit";
import { publishEvent } from "../events";
import { hasUnendedRescue } from "../rescue";
import { findDispatcherByName, setTripStatusTx } from "../trucks";
import { trips, zones } from "../trucks/trucks.schema";
import { COOLING_FAILURE_MINUTES } from "./alerts.config";
import { recordIotMessage } from "./alerts.messages";
import {
  findActiveTripForTruck,
  findAtRiskBookingIds,
  findBrokenDownTripsForTruck,
  findCaseById,
  findCoolingFailureAlertsForCase,
  findOpenCaseForTruck,
  findOpenNoSignalWarning,
  findOpenZoneAlert,
  findOrOpenCaseForTruck,
  findZoneAlertsBlockingClose,
  findZoneWithClass,
  lockTruckForCase,
  lockZoneForAlerts,
} from "./alerts.repository";
import { hasBeenContinuouslyOutOfRangeLongEnough, isTemperatureInRange } from "./alerts.rules";
import { emergencyCases, zoneAlerts, zoneNoSignalWarnings } from "./alerts.schema";

/**
 * Ingests one temperature reading (BR-17, BR-18, BR-21, BR-42, BR-43,
 * decision 007). A genuinely new reading updates the zone's last-reading
 * time, then runs the warning/cooling-failure state machine; a repeat (same
 * message ID, same content) has no further effect beyond reporting the
 * zone's current state.
 */
export async function ingestReading(
  db: Db,
  request: IngestReadingRequest,
): Promise<IngestReadingResponse> {
  return db.transaction(async (tx) => {
    const zone = await findZoneWithClass(tx, request.zoneId);
    if (!zone) {
      throw new AppError(404, "Unknown zone");
    }

    const { isDuplicate } = await recordIotMessage(
      tx,
      request.messageId,
      "reading",
      { zoneId: request.zoneId },
      request,
    );
    const inRange = isTemperatureInRange(request.temperature, zone.minTemp, zone.maxTemp);

    if (isDuplicate) {
      const existingAlert = await findOpenZoneAlert(tx, request.zoneId);
      return {
        zoneId: zone.id,
        inRange,
        zoneStatus: zone.status,
        alertType: existingAlert?.type ?? null,
        caseId: existingAlert?.caseId ?? null,
      };
    }

    const now = new Date();
    await tx.update(zones).set({ lastReadingAt: now }).where(eq(zones.id, zone.id));

    await lockZoneForAlerts(tx, zone.id);

    // BR-46: any reading, in range or not, clears an open no-signal warning.
    const openNoSignal = await findOpenNoSignalWarning(tx, zone.id);
    if (openNoSignal) {
      await tx
        .update(zoneNoSignalWarnings)
        .set({ clearedAt: now })
        .where(eq(zoneNoSignalWarnings.id, openNoSignal.id));
      await recordAuditEntry(tx, {
        category: "alert",
        entityType: "zone",
        entityId: zone.id,
        caseId: openNoSignal.caseId,
        summary: `Zone ${zone.id} no-signal warning cleared: device resumed reporting`,
        payload: {},
      });
      await publishEvent(tx, {
        entityType: "zone-no-signal",
        entityId: openNoSignal.id,
        payload: { type: "cleared", zoneId: zone.id },
      });
    }

    const openAlert = await findOpenZoneAlert(tx, zone.id);

    if (inRange) {
      if (openAlert?.type !== "warning") {
        // No open alert, or an already-declared cooling failure (BR-42): the
        // alert itself does not change, but a cooling failure's recoveredAt
        // (BR-49, decision 009) tracks that this latest reading was in range.
        if (openAlert?.type === "cooling_failure" && openAlert.recoveredAt === null) {
          await tx
            .update(zoneAlerts)
            .set({ recoveredAt: now })
            .where(eq(zoneAlerts.id, openAlert.id));
        }
        return {
          zoneId: zone.id,
          inRange,
          zoneStatus: zone.status,
          alertType: openAlert?.type ?? null,
          caseId: openAlert?.caseId ?? null,
        };
      }
      await tx
        .update(zoneAlerts)
        .set({ status: "cleared", clearedAt: now })
        .where(eq(zoneAlerts.id, openAlert.id));
      await recordAuditEntry(tx, {
        category: "alert",
        entityType: "zone",
        entityId: zone.id,
        caseId: openAlert.caseId,
        summary: `Zone ${zone.id} warning cleared: reading back in range`,
        payload: { reading: request.temperature },
      });
      await publishEvent(tx, {
        entityType: "zone-alert",
        entityId: openAlert.id,
        payload: { type: "cleared", zoneId: zone.id },
      });
      return { zoneId: zone.id, inRange, zoneStatus: zone.status, alertType: null, caseId: null };
    }

    // Out of range.
    if (!openAlert) {
      await lockTruckForCase(tx, zone.truckId);
      const { caseId, isNew } = await findOrOpenCaseForTruck(tx, zone.truckId);
      const [alert] = await tx
        .insert(zoneAlerts)
        .values({ caseId, zoneId: zone.id, type: "warning", openedAt: now })
        .returning();
      if (!alert) {
        throw new Error("Insert into zone_alerts returned no row");
      }
      if (isNew) {
        await recordAuditEntry(tx, {
          category: "alert",
          entityType: "truck",
          entityId: zone.truckId,
          caseId,
          summary: `Emergency case opened for truck ${zone.truckId}`,
          payload: { caseId },
        });
        await publishEvent(tx, {
          entityType: "case",
          entityId: caseId,
          payload: { status: "open" },
        });
      }
      await recordAuditEntry(tx, {
        category: "alert",
        entityType: "zone",
        entityId: zone.id,
        caseId,
        summary: `Zone ${zone.id} warning raised: reading out of range`,
        payload: { reading: request.temperature },
      });
      await publishEvent(tx, {
        entityType: "zone-alert",
        entityId: alert.id,
        payload: { type: "warning", zoneId: zone.id, caseId },
      });
      return { zoneId: zone.id, inRange, zoneStatus: zone.status, alertType: "warning", caseId };
    }

    if (openAlert.type === "cooling_failure") {
      // Already declared (BR-42): the alert itself does not change, but an
      // out-of-range reading clears recoveredAt (BR-49, decision 009) — the
      // zone is actively failing again, not merely awaiting the dispatcher.
      if (openAlert.recoveredAt !== null) {
        await tx
          .update(zoneAlerts)
          .set({ recoveredAt: null })
          .where(eq(zoneAlerts.id, openAlert.id));
      }
      return {
        zoneId: zone.id,
        inRange,
        zoneStatus: zone.status,
        alertType: "cooling_failure",
        caseId: openAlert.caseId,
      };
    }

    if (
      !hasBeenContinuouslyOutOfRangeLongEnough(openAlert.openedAt, now, COOLING_FAILURE_MINUTES)
    ) {
      return {
        zoneId: zone.id,
        inRange,
        zoneStatus: zone.status,
        alertType: "warning",
        caseId: openAlert.caseId,
      };
    }

    await tx
      .update(zoneAlerts)
      .set({ type: "cooling_failure" })
      .where(eq(zoneAlerts.id, openAlert.id));
    await tx.update(zones).set({ status: "failed" }).where(eq(zones.id, zone.id));
    await recordAuditEntry(tx, {
      category: "alert",
      entityType: "zone",
      entityId: zone.id,
      caseId: openAlert.caseId,
      summary: `Zone ${zone.id} escalated to cooling failure`,
      payload: { reading: request.temperature, openedAt: openAlert.openedAt },
    });
    await publishEvent(tx, {
      entityType: "zone-alert",
      entityId: openAlert.id,
      payload: { type: "cooling_failure", zoneId: zone.id },
    });
    return {
      zoneId: zone.id,
      inRange,
      zoneStatus: "failed",
      alertType: "cooling_failure",
      caseId: openAlert.caseId,
    };
  });
}

/**
 * Ingests one breakdown event (BR-17, BR-41, BR-44, decision 007). Sets the
 * truck's currently active trip to `broken_down` and joins/opens the
 * truck's case — no spoilage clock starts. A truck has at most one active
 * trip, so a second breakdown event while it is already `broken_down` has
 * no further effect beyond reporting the current state (BR-48).
 */
export async function ingestBreakdown(
  db: Db,
  request: IngestBreakdownRequest,
): Promise<IngestBreakdownResponse> {
  return db.transaction(async (tx) => {
    await lockTruckForCase(tx, request.truckId);
    const activeTrip = await findActiveTripForTruck(tx, request.truckId);
    if (!activeTrip) {
      throw new AppError(404, "Truck has no active trip to break down");
    }

    const { isDuplicate } = await recordIotMessage(
      tx,
      request.messageId,
      "breakdown",
      { truckId: request.truckId },
      request,
    );

    if (isDuplicate || activeTrip.status === "broken_down") {
      const existingCase = await findOpenCaseForTruck(tx, request.truckId);
      return {
        truckId: request.truckId,
        tripId: activeTrip.id,
        caseId: existingCase?.id ?? "",
      };
    }

    const now = new Date();
    await setTripStatusTx(tx, activeTrip.id, "broken_down");
    await tx.update(trips).set({ brokenDownAt: now }).where(eq(trips.id, activeTrip.id));
    const { caseId, isNew } = await findOrOpenCaseForTruck(tx, request.truckId);
    if (isNew) {
      await recordAuditEntry(tx, {
        category: "alert",
        entityType: "truck",
        entityId: request.truckId,
        caseId,
        summary: `Emergency case opened for truck ${request.truckId}`,
        payload: { caseId },
      });
      await publishEvent(tx, { entityType: "case", entityId: caseId, payload: { status: "open" } });
    }
    await recordAuditEntry(tx, {
      category: "fault",
      entityType: "trip",
      entityId: activeTrip.id,
      caseId,
      summary: `Truck ${request.truckId} broke down on trip ${activeTrip.id}`,
      payload: { truckId: request.truckId, caseId },
    });
    await publishEvent(tx, {
      entityType: "breakdown",
      entityId: activeTrip.id,
      payload: { truckId: request.truckId, caseId },
    });

    return { truckId: request.truckId, tripId: activeTrip.id, caseId };
  });
}

/**
 * Ingests one delay event (BR-20, BR-45, BR-50). Overwrites the trip's
 * predicted arrival and reports every booking on it now at risk of a missed
 * deadline — never a case, a clock, or a rescue.
 */
export async function ingestDelay(
  db: Db,
  request: IngestDelayRequest,
): Promise<IngestDelayResponse> {
  return db.transaction(async (tx) => {
    const [trip] = await tx.select().from(trips).where(eq(trips.id, request.tripId));
    if (!trip) {
      throw new AppError(404, "Unknown trip");
    }

    const { isDuplicate } = await recordIotMessage(
      tx,
      request.messageId,
      "delay",
      { tripId: request.tripId },
      request,
    );

    const predictedArrivalAt = isDuplicate
      ? (trip.predictedArrivalAt ?? trip.arrivesAt)
      : request.predictedArrivalAt;
    if (!isDuplicate) {
      await tx
        .update(trips)
        .set({ predictedArrivalAt: request.predictedArrivalAt })
        .where(eq(trips.id, trip.id));
    }

    const atRiskBookingIds = await findAtRiskBookingIds(tx, trip.id, predictedArrivalAt);

    if (!isDuplicate) {
      await recordAuditEntry(tx, {
        category: "alert",
        entityType: "trip",
        entityId: trip.id,
        summary: `Trip ${trip.id} delayed: predicted arrival now ${predictedArrivalAt.toISOString()}`,
        payload: { predictedArrivalAt, atRiskBookingIds },
      });
      await publishEvent(tx, {
        entityType: "trip-delay",
        entityId: trip.id,
        payload: { predictedArrivalAt, atRiskBookingIds },
      });
    }

    return { tripId: trip.id, predictedArrivalAt, atRiskBookingIds };
  });
}

/**
 * Resolves every broken-down trip on a case at once (BR-48, decision 007):
 * a truck is simply broken down or not, so there is nothing to resolve
 * individually. Rejected if the case has none.
 */
export async function resolveBreakdown(
  db: Db,
  caseId: string,
  request: ResolveBreakdownRequest,
): Promise<ResolveBreakdownResponse> {
  return db.transaction(async (tx) => {
    const emergencyCase = await findCaseById(tx, caseId);
    if (!emergencyCase) {
      throw new AppError(404, "Case not found");
    }
    const dispatcher = await findDispatcherByName(tx, request.dispatcherName);
    if (!dispatcher) {
      throw new AppError(400, "Unknown dispatcher name");
    }

    const brokenDownTrips = await findBrokenDownTripsForTruck(tx, emergencyCase.truckId);
    if (brokenDownTrips.length === 0) {
      throw new AppError(409, "Case has no broken-down trip to resolve");
    }

    const now = new Date();
    const tripIds: string[] = [];
    for (const trip of brokenDownTrips) {
      await setTripStatusTx(tx, trip.id, "in_transit");
      await tx
        .update(trips)
        .set({ resolvedAt: now, resolvedBy: request.dispatcherName, resolveReason: request.reason })
        .where(eq(trips.id, trip.id));
      tripIds.push(trip.id);
    }

    await recordAuditEntry(tx, {
      category: "fault",
      entityType: "case",
      entityId: caseId,
      caseId,
      summary: `Breakdown resolved on case ${caseId} by ${request.dispatcherName}`,
      payload: { tripIds, reason: request.reason },
      actor: request.dispatcherName,
    });
    await publishEvent(tx, {
      entityType: "breakdown",
      entityId: caseId,
      payload: { status: "resolved", tripIds },
    });

    return { caseId, tripIds };
  });
}

/**
 * Closes a recovered case (BR-47, BR-49): rejected unless every zone alert
 * has recovered (an open warning always blocks; an open cooling failure
 * blocks unless {@link findZoneAlertsBlockingClose}'s decision-009 check
 * says otherwise) and no trip on it is still broken down. Reverts every
 * cooling failure's zone back to `ok` (decision 007) and clears its alert.
 */
export async function closeCase(
  db: Db,
  caseId: string,
  request: CloseCaseRequest,
): Promise<CloseCaseResponse> {
  return db.transaction(async (tx) => {
    const emergencyCase = await findCaseById(tx, caseId);
    if (!emergencyCase) {
      throw new AppError(404, "Case not found");
    }
    if (emergencyCase.status === "closed") {
      throw new AppError(409, "Case is already closed");
    }
    const dispatcher = await findDispatcherByName(tx, request.dispatcherName);
    if (!dispatcher) {
      throw new AppError(400, "Unknown dispatcher name");
    }

    const blockingAlerts = await findZoneAlertsBlockingClose(tx, caseId);
    if (blockingAlerts.length > 0) {
      throw new AppError(409, "Case has a zone alert that has not recovered");
    }
    const brokenDownTrips = await findBrokenDownTripsForTruck(tx, emergencyCase.truckId);
    if (brokenDownTrips.length > 0) {
      throw new AppError(409, "Case has a trip still broken down");
    }
    // BR-49, BR-60
    if (await hasUnendedRescue(tx, caseId)) {
      throw new AppError(409, "Case has a rescue that has not ended");
    }

    const now = new Date();
    const coolingFailureAlerts = await findCoolingFailureAlertsForCase(tx, caseId);
    for (const alert of coolingFailureAlerts) {
      await tx
        .update(zoneAlerts)
        .set({ status: "cleared", clearedAt: now })
        .where(eq(zoneAlerts.id, alert.id));
      await tx.update(zones).set({ status: "ok" }).where(eq(zones.id, alert.zoneId));
      await publishEvent(tx, {
        entityType: "zone-alert",
        entityId: alert.id,
        payload: { type: "cleared", zoneId: alert.zoneId },
      });
    }

    await tx
      .update(emergencyCases)
      .set({
        status: "closed",
        closedAt: now,
        closedBy: request.dispatcherName,
        closeReason: request.reason,
      })
      .where(eq(emergencyCases.id, caseId));

    await recordAuditEntry(tx, {
      category: "alert",
      entityType: "case",
      entityId: caseId,
      caseId,
      summary: `Case ${caseId} closed by ${request.dispatcherName}`,
      payload: { reason: request.reason },
      actor: request.dispatcherName,
    });
    await publishEvent(tx, { entityType: "case", entityId: caseId, payload: { status: "closed" } });

    return { caseId, status: "closed", closedAt: now };
  });
}
