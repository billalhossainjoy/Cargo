import type { BookingsResponse } from "@cargo/shared";
import { and, asc, eq, gt, lte, or, sql } from "drizzle-orm";
import type { DbLike } from "../../lib/db";
import { temperatureClasses, trips, zones } from "../trucks/trucks.schema";
import { bookingAllocations, bookings, tripZoneCapacity } from "./booking.schema";
import type { BookingCandidate } from "./booking.selection";

export async function findTemperatureClassByName(db: DbLike, name: string) {
  const [row] = await db.select().from(temperatureClasses).where(eq(temperatureClasses.name, name));
  return row;
}

export async function findTemperatureClassById(db: DbLike, id: string) {
  const [row] = await db.select().from(temperatureClasses).where(eq(temperatureClasses.id, id));
  return row;
}

/** Locks the given trip/zone capacity rows, in a fixed order, before cancelling a booking (decision 002). */
export async function lockCapacityRows(
  tx: DbLike,
  pairs: { tripId: string; zoneId: string }[],
): Promise<void> {
  if (pairs.length === 0) {
    return;
  }
  const condition = or(
    ...pairs.map((pair) =>
      and(eq(tripZoneCapacity.tripId, pair.tripId), eq(tripZoneCapacity.zoneId, pair.zoneId)),
    ),
  );
  await tx
    .select()
    .from(tripZoneCapacity)
    .where(condition)
    .orderBy(asc(tripZoneCapacity.tripId))
    .for("update");
}

/**
 * Candidate trips for a booking: scheduled, not yet departed, running the
 * requested route, with a zone of the requested class, arriving within the
 * deadline. Locks their `trip_zone_capacity` rows in a fixed order (by trip
 * id) so concurrent bookings for the same route/class wait for each other
 * (decision 002) instead of racing on a stale free-slot count.
 */
export async function findLockedCandidates(
  tx: DbLike,
  params: {
    temperatureClassId: string;
    originHubId: string;
    destinationHubId: string;
    latestArrivalAt: Date;
  },
): Promise<BookingCandidate[]> {
  const rows = await tx
    .select({
      tripId: trips.id,
      zoneId: zones.id,
      arrivesAt: trips.arrivesAt,
      slotCount: tripZoneCapacity.slotCount,
      bookedSlots: tripZoneCapacity.bookedSlots,
    })
    .from(trips)
    .innerJoin(zones, eq(zones.truckId, trips.truckId))
    .innerJoin(
      tripZoneCapacity,
      and(eq(tripZoneCapacity.tripId, trips.id), eq(tripZoneCapacity.zoneId, zones.id)),
    )
    .where(
      and(
        eq(trips.status, "scheduled"),
        eq(zones.temperatureClassId, params.temperatureClassId),
        eq(trips.originHubId, params.originHubId),
        eq(trips.destinationHubId, params.destinationHubId),
        // BR-80: a standby truck's rescue trip is not for customers.
        eq(trips.isRescueTrip, false),
        // BR-82: a trip that took rescue cargo stays bookable until in transit,
        // against its predicted arrival.
        or(
          and(
            eq(trips.rescueAssigned, false),
            lte(trips.arrivesAt, params.latestArrivalAt),
            gt(trips.departsAt, sql`now()`),
          ),
          and(
            eq(trips.rescueAssigned, true),
            lte(trips.predictedArrivalAt, params.latestArrivalAt),
          ),
        ),
      ),
    )
    .orderBy(asc(trips.id))
    .for("update", { of: tripZoneCapacity });

  return rows.map((row) => ({
    tripId: row.tripId,
    zoneId: row.zoneId,
    arrivesAt: row.arrivesAt,
    freeSlots: row.slotCount - row.bookedSlots,
  }));
}

export async function increaseBookedSlots(
  tx: DbLike,
  tripId: string,
  zoneId: string,
  byPalletCount: number,
): Promise<void> {
  await tx
    .update(tripZoneCapacity)
    .set({ bookedSlots: sql`${tripZoneCapacity.bookedSlots} + ${byPalletCount}` })
    .where(and(eq(tripZoneCapacity.tripId, tripId), eq(tripZoneCapacity.zoneId, zoneId)));
}

export async function decreaseBookedSlots(
  tx: DbLike,
  tripId: string,
  zoneId: string,
  byPalletCount: number,
): Promise<void> {
  await tx
    .update(tripZoneCapacity)
    .set({ bookedSlots: sql`${tripZoneCapacity.bookedSlots} - ${byPalletCount}` })
    .where(and(eq(tripZoneCapacity.tripId, tripId), eq(tripZoneCapacity.zoneId, zoneId)));
}

export async function findBookingWithAllocations(db: DbLike, bookingId: string) {
  const [booking] = await db.select().from(bookings).where(eq(bookings.id, bookingId));
  if (!booking) {
    return undefined;
  }
  const allocations = await db
    .select()
    .from(bookingAllocations)
    .where(eq(bookingAllocations.bookingId, bookingId));
  return { booking, allocations };
}

export function toAllocationResponse(allocation: typeof bookingAllocations.$inferSelect) {
  return {
    id: allocation.id,
    tripId: allocation.tripId,
    zoneId: allocation.zoneId,
    palletCount: allocation.palletCount,
    riskStatus: allocation.riskStatus,
    rescued: allocation.rescueLegId !== null,
  };
}

/** BR-81: lost, then at risk, then normal. */
export function worstRiskStatus(
  allocations: { riskStatus: "normal" | "at_risk" | "lost" }[],
): "normal" | "at_risk" | "lost" {
  const statuses = new Set(allocations.map((allocation) => allocation.riskStatus));
  return statuses.has("lost") ? "lost" : statuses.has("at_risk") ? "at_risk" : "normal";
}

export async function listBookings(db: DbLike): Promise<BookingsResponse> {
  const [bookingRows, allocationRows, classRows] = await Promise.all([
    db.select().from(bookings),
    db.select().from(bookingAllocations),
    db.select().from(temperatureClasses),
  ]);
  const classNameById = new Map(classRows.map((row) => [row.id, row.name]));
  const allocationsByBooking = new Map<string, typeof allocationRows>();
  for (const allocation of allocationRows) {
    const list = allocationsByBooking.get(allocation.bookingId) ?? [];
    list.push(allocation);
    allocationsByBooking.set(allocation.bookingId, list);
  }

  return bookingRows.map((booking) => ({
    riskStatus: worstRiskStatus(allocationsByBooking.get(booking.id) ?? []),
    id: booking.id,
    customerName: booking.customerName,
    temperatureClassName:
      classNameById.get(booking.temperatureClassId) ?? booking.temperatureClassId,
    palletCount: booking.palletCount,
    originHubId: booking.originHubId,
    destinationHubId: booking.destinationHubId,
    latestArrivalAt: booking.latestArrivalAt,
    erpOrderReference: booking.erpOrderReference,
    status: booking.status,
    createdAt: booking.createdAt,
    cancelledAt: booking.cancelledAt,
    allocations: (allocationsByBooking.get(booking.id) ?? []).map(toAllocationResponse),
  }));
}
