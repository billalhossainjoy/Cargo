import type { Booking } from "@cargo/shared";
import { eq, inArray } from "drizzle-orm";
import { AppError } from "../../errors/app-error";
import type { Db, DbLike } from "../../lib/db";
import { recordAuditEntry } from "../audit";
import { publishEvent } from "../events";
import type { IdempotentResult } from "../idempotency";
import { withIdempotency } from "../idempotency";
import { hubs, trips } from "../trucks/trucks.schema";
import {
  decreaseBookedSlots,
  findBookingWithAllocations,
  findLockedCandidates,
  findTemperatureClassById,
  findTemperatureClassByName,
  increaseBookedSlots,
  lockCapacityRows,
  toAllocationResponse,
  worstRiskStatus,
} from "./booking.repository";
import { bookingAllocations, bookings } from "./booking.schema";
import { selectAllocation } from "./booking.selection";

async function toBookingResponse(db: DbLike, bookingId: string): Promise<Booking> {
  const found = await findBookingWithAllocations(db, bookingId);
  if (!found) {
    throw new Error(`Booking ${bookingId} not found after being written`);
  }
  const { booking, allocations } = found;
  const temperatureClass = await findTemperatureClassById(db, booking.temperatureClassId);
  return {
    id: booking.id,
    customerName: booking.customerName,
    temperatureClassName: temperatureClass?.name ?? booking.temperatureClassId,
    palletCount: booking.palletCount,
    originHubId: booking.originHubId,
    destinationHubId: booking.destinationHubId,
    latestArrivalAt: booking.latestArrivalAt,
    erpOrderReference: booking.erpOrderReference,
    status: booking.status,
    createdAt: booking.createdAt,
    cancelledAt: booking.cancelledAt,
    riskStatus: worstRiskStatus(allocations),
    allocations: allocations.map(toAllocationResponse),
  };
}

export interface CreateBookingInput {
  customerName: string;
  temperatureClassName: string;
  palletCount: number;
  originHubId: string;
  destinationHubId: string;
  latestArrivalAt: Date;
  erpOrderReference: string;
}

/**
 * Confirms or rejects a booking (BR-9 to BR-11), all-or-nothing (R-2),
 * under the idempotency key (BR-15). Throws AppError for a malformed
 * reference (unknown class or hub) — not one of BR-38's audited outcomes.
 */
export async function createBooking(
  db: Db,
  idempotencyKey: string,
  request: CreateBookingInput,
): Promise<IdempotentResult> {
  const temperatureClass = await findTemperatureClassByName(db, request.temperatureClassName);
  if (!temperatureClass) {
    throw new AppError(400, `Unknown temperature class "${request.temperatureClassName}"`);
  }
  const [originHub] = await db.select().from(hubs).where(eq(hubs.id, request.originHubId));
  if (!originHub) {
    throw new AppError(400, "Unknown origin hub");
  }
  const [destinationHub] = await db
    .select()
    .from(hubs)
    .where(eq(hubs.id, request.destinationHubId));
  if (!destinationHub) {
    throw new AppError(400, "Unknown destination hub");
  }

  return withIdempotency(db, idempotencyKey, { kind: "create-booking", request }, async (tx) => {
    const candidates = await findLockedCandidates(tx, {
      temperatureClassId: temperatureClass.id,
      originHubId: request.originHubId,
      destinationHubId: request.destinationHubId,
      latestArrivalAt: request.latestArrivalAt,
    });
    const selection = selectAllocation(candidates, request.palletCount);

    if (!selection.ok) {
      await recordAuditEntry(tx, {
        category: "rejection",
        entityType: "booking",
        entityId: request.erpOrderReference,
        summary: `Booking rejected for ${request.customerName} (${request.erpOrderReference}): ${selection.reason}`,
        payload: { request, reason: selection.reason },
      });
      return { status: 422, body: { error: selection.reason } };
    }

    const [booking] = await tx
      .insert(bookings)
      .values({
        customerName: request.customerName,
        temperatureClassId: temperatureClass.id,
        palletCount: request.palletCount,
        originHubId: request.originHubId,
        destinationHubId: request.destinationHubId,
        latestArrivalAt: request.latestArrivalAt,
        erpOrderReference: request.erpOrderReference,
      })
      .returning();
    if (!booking) {
      throw new Error("Insert into bookings returned no row");
    }

    await tx.insert(bookingAllocations).values(
      selection.allocations.map((allocation) => ({
        bookingId: booking.id,
        tripId: allocation.tripId,
        zoneId: allocation.zoneId,
        palletCount: allocation.palletCount,
      })),
    );

    for (const allocation of selection.allocations) {
      await increaseBookedSlots(tx, allocation.tripId, allocation.zoneId, allocation.palletCount);
      await publishEvent(tx, {
        entityType: "trip",
        entityId: allocation.tripId,
        payload: { freeSlotsChanged: true },
      });
    }

    await recordAuditEntry(tx, {
      category: "booking",
      entityType: "booking",
      entityId: booking.id,
      summary: `Booking confirmed for ${booking.customerName} (${booking.erpOrderReference}): ${booking.palletCount} pallets across ${selection.allocations.length} trip(s)`,
      payload: { request, allocations: selection.allocations },
    });
    await publishEvent(tx, {
      entityType: "booking",
      entityId: booking.id,
      payload: { status: "confirmed" },
    });

    return { status: 201, body: await toBookingResponse(tx, booking.id) };
  });
}

/**
 * Cancels a booking as a whole (BR-14): blocked if any of its allocated
 * trips has already departed (Q-52); otherwise frees every part's
 * capacity atomically. Not one of BR-38's audit categories.
 */
export async function cancelBooking(
  db: Db,
  idempotencyKey: string,
  bookingId: string,
): Promise<IdempotentResult> {
  return withIdempotency(db, idempotencyKey, { kind: "cancel-booking", bookingId }, async (tx) => {
    const found = await findBookingWithAllocations(tx, bookingId);
    if (!found) {
      return { status: 404, body: { error: "Booking not found" } };
    }
    const { booking, allocations } = found;
    if (booking.status === "cancelled") {
      return { status: 409, body: { error: "Booking is already cancelled" } };
    }

    await lockCapacityRows(
      tx,
      allocations.map((allocation) => ({ tripId: allocation.tripId, zoneId: allocation.zoneId })),
    );

    const tripIds = allocations.map((allocation) => allocation.tripId);
    const tripRows = await tx.select().from(trips).where(inArray(trips.id, tripIds));
    const now = new Date();
    // BR-63
    if (allocations.some((allocation) => allocation.rescueLegId !== null)) {
      return { status: 409, body: { error: "Cannot cancel: this cargo has been rescued" } };
    }
    // BR-82: a trip that took rescue cargo departs when it is marked in transit.
    const hasDeparted = tripRows.some((trip) =>
      trip.rescueAssigned ? trip.status !== "scheduled" : trip.departsAt <= now,
    );
    if (hasDeparted) {
      return {
        status: 409,
        body: { error: "Cannot cancel: a trip in this booking has already departed" },
      };
    }

    await tx
      .update(bookings)
      .set({ status: "cancelled", cancelledAt: now })
      .where(eq(bookings.id, bookingId));

    for (const allocation of allocations) {
      await decreaseBookedSlots(tx, allocation.tripId, allocation.zoneId, allocation.palletCount);
      await publishEvent(tx, {
        entityType: "trip",
        entityId: allocation.tripId,
        payload: { freeSlotsChanged: true },
      });
    }
    await publishEvent(tx, {
      entityType: "booking",
      entityId: bookingId,
      payload: { status: "cancelled" },
    });

    return { status: 200, body: await toBookingResponse(tx, bookingId) };
  });
}
