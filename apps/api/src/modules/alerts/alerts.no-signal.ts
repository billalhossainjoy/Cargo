import type { Db } from "../../lib/db";
import { recordAuditEntry } from "../audit";
import { publishEvent } from "../events";
import { NO_SIGNAL_SECONDS } from "./alerts.config";
import {
  findOpenNoSignalWarning,
  findOrOpenCaseForTruck,
  findZonesSilentLongerThan,
  lockTruckForCase,
  lockZoneForAlerts,
} from "./alerts.repository";
import { zoneNoSignalWarnings } from "./alerts.schema";

/**
 * Raises a no-signal warning for every zone silent longer than
 * `NO_SIGNAL_SECONDS` that doesn't already have one open (BR-19, decision
 * 008). Called on a timer in `index.ts`; tests call it directly instead of
 * waiting on that timer.
 */
export async function sweepNoSignalWarnings(db: Db): Promise<void> {
  const staleZones = await findZonesSilentLongerThan(db, NO_SIGNAL_SECONDS);
  for (const zone of staleZones) {
    await db.transaction(async (tx) => {
      await lockZoneForAlerts(tx, zone.id);
      // Re-check inside the lock: a reading may have arrived, or another
      // tick may have already raised this, since the query above ran.
      if (await findOpenNoSignalWarning(tx, zone.id)) {
        return;
      }

      await lockTruckForCase(tx, zone.truckId);
      const { caseId, isNew } = await findOrOpenCaseForTruck(tx, zone.truckId);
      const [warning] = await tx
        .insert(zoneNoSignalWarnings)
        .values({ caseId, zoneId: zone.id })
        .returning();
      if (!warning) {
        throw new Error("Insert into zone_no_signal_warnings returned no row");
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
        summary: `Zone ${zone.id} no-signal warning raised`,
        payload: { thresholdSeconds: NO_SIGNAL_SECONDS },
      });
      await publishEvent(tx, {
        entityType: "zone-no-signal",
        entityId: warning.id,
        payload: { zoneId: zone.id, caseId },
      });
    });
  }
}
