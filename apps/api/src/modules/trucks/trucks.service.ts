import type { TripStatus, ZoneStatus } from "@cargo/shared";
import { eq } from "drizzle-orm";
import type { Db } from "../../lib/db";
import { publishEvent } from "../events";
import { trips, zones } from "./trucks.schema";

/**
 * Sets a trip's status directly — the minimal manual action decision 006
 * describes, with no transition rules of its own. Returns null if the trip
 * does not exist.
 */
export async function setTripStatus(db: Db, tripId: string, status: TripStatus) {
  return db.transaction(async (tx) => {
    const [trip] = await tx.update(trips).set({ status }).where(eq(trips.id, tripId)).returning();
    if (!trip) {
      return null;
    }
    await publishEvent(tx, { entityType: "trip", entityId: tripId, payload: { status } });
    return trip;
  });
}

/** Sets a zone's status directly, the same way as setTripStatus. */
export async function setZoneStatus(db: Db, zoneId: string, status: ZoneStatus) {
  return db.transaction(async (tx) => {
    const [zone] = await tx.update(zones).set({ status }).where(eq(zones.id, zoneId)).returning();
    if (!zone) {
      return null;
    }
    await publishEvent(tx, { entityType: "zone", entityId: zoneId, payload: { status } });
    return zone;
  });
}
