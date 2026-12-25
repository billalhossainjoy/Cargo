import type { TripStatus, ZoneStatus } from "@cargo/shared";
import { and, eq, inArray } from "drizzle-orm";
import type { Db, DbLike } from "../../lib/db";
import { bookingAllocations, bookings } from "../booking/booking.schema";
import { publishEvent } from "../events";
import { trips, trucks, zones } from "./trucks.schema";

/**
 * Moves bookings along with the trip's status (BR-12, Q-53, decision 006):
 * a confirmed booking with an allocation on this trip moves to in_transit
 * when the trip does; an in_transit booking moves to delivered once every
 * one of its allocated trips is completed.
 */
async function moveLinkedBookings(tx: DbLike, tripId: string, tripStatus: TripStatus) {
  if (tripStatus === "in_transit") {
    const allocations = await tx
      .select({ bookingId: bookingAllocations.bookingId })
      .from(bookingAllocations)
      .innerJoin(bookings, eq(bookings.id, bookingAllocations.bookingId))
      .where(and(eq(bookingAllocations.tripId, tripId), eq(bookings.status, "confirmed")));
    const bookingIds = [...new Set(allocations.map((row) => row.bookingId))];
    if (bookingIds.length === 0) {
      return;
    }
    await tx.update(bookings).set({ status: "in_transit" }).where(inArray(bookings.id, bookingIds));
    for (const bookingId of bookingIds) {
      await publishEvent(tx, {
        entityType: "booking",
        entityId: bookingId,
        payload: { status: "in_transit" },
      });
    }
    return;
  }

  if (tripStatus === "completed") {
    const allocations = await tx
      .select({ bookingId: bookingAllocations.bookingId })
      .from(bookingAllocations)
      .innerJoin(bookings, eq(bookings.id, bookingAllocations.bookingId))
      .where(and(eq(bookingAllocations.tripId, tripId), eq(bookings.status, "in_transit")));
    const bookingIds = [...new Set(allocations.map((row) => row.bookingId))];
    for (const bookingId of bookingIds) {
      const parts = await tx
        .select({ tripId: bookingAllocations.tripId, riskStatus: bookingAllocations.riskStatus })
        .from(bookingAllocations)
        .where(eq(bookingAllocations.bookingId, bookingId));
      // BR-83: a booking with lost pallets is never delivered.
      if (parts.some((part) => part.riskStatus === "lost")) {
        continue;
      }
      const partTrips = await tx
        .select({ status: trips.status })
        .from(trips)
        .where(
          inArray(
            trips.id,
            parts.map((part) => part.tripId),
          ),
        );
      const allDelivered = partTrips.every((part) => part.status === "completed");
      if (allDelivered) {
        await tx.update(bookings).set({ status: "delivered" }).where(eq(bookings.id, bookingId));
        await publishEvent(tx, {
          entityType: "booking",
          entityId: bookingId,
          payload: { status: "delivered" },
        });
      }
    }
  }
}

/**
 * Sets a trip's status directly — the minimal manual action decision 006
 * describes, with no transition rules of its own. Returns null if the trip
 * does not exist. Exported as the `Tx` variant too, for a caller (the
 * alerts module, decision 007) that must do this inside its own
 * transaction rather than open a new one.
 */
export async function setTripStatusTx(tx: DbLike, tripId: string, status: TripStatus) {
  const [trip] = await tx.update(trips).set({ status }).where(eq(trips.id, tripId)).returning();
  if (!trip) {
    return null;
  }
  await publishEvent(tx, { entityType: "trip", entityId: tripId, payload: { status } });
  await moveLinkedBookings(tx, tripId, status);
  // BR-80: a standby truck that finishes its rescue trip is standby at the destination.
  if (status === "completed" && trip.isRescueTrip) {
    await tx
      .update(trucks)
      .set({ standbyHubId: trip.destinationHubId })
      .where(eq(trucks.id, trip.truckId));
  }
  return trip;
}

export async function setTripStatus(db: Db, tripId: string, status: TripStatus) {
  return db.transaction((tx) => setTripStatusTx(tx, tripId, status));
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
