import type { EmergencyCasesResponse } from "@cargo/shared";
import { and, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import type { Db, DbLike } from "../../lib/db";
import { bookingAllocations, bookings } from "../booking/booking.schema";
import { temperatureClasses, trips, trucks, zones } from "../trucks/trucks.schema";
import { emergencyCases, zoneAlerts, zoneNoSignalWarnings } from "./alerts.schema";

/**
 * The truck's one currently active trip, if any — `in_transit` or already
 * `broken_down` (decision 007). A truck has at most one of these at a time.
 */
export async function findActiveTripForTruck(tx: DbLike, truckId: string) {
  const [row] = await tx
    .select()
    .from(trips)
    .where(and(eq(trips.truckId, truckId), inArray(trips.status, ["in_transit", "broken_down"])));
  return row;
}

export async function findZoneWithClass(tx: DbLike, zoneId: string) {
  const [row] = await tx
    .select({
      id: zones.id,
      truckId: zones.truckId,
      status: zones.status,
      minTemp: temperatureClasses.minTemp,
      maxTemp: temperatureClasses.maxTemp,
      spoilageLimitMinutes: temperatureClasses.spoilageLimitMinutes,
    })
    .from(zones)
    .innerJoin(temperatureClasses, eq(temperatureClasses.id, zones.temperatureClassId))
    .where(eq(zones.id, zoneId));
  return row;
}

export async function findOpenZoneAlert(tx: DbLike, zoneId: string) {
  const [row] = await tx
    .select()
    .from(zoneAlerts)
    .where(and(eq(zoneAlerts.zoneId, zoneId), eq(zoneAlerts.status, "open")));
  return row;
}

export async function findOpenCaseForTruck(tx: DbLike, truckId: string) {
  const [row] = await tx
    .select()
    .from(emergencyCases)
    .where(and(eq(emergencyCases.truckId, truckId), eq(emergencyCases.status, "open")));
  return row;
}

export async function findCaseById(tx: DbLike, caseId: string) {
  const [row] = await tx.select().from(emergencyCases).where(eq(emergencyCases.id, caseId));
  return row;
}

/**
 * The case's truck's broken-down trip(s) (decision 007: at most one, since
 * a truck has at most one active trip) — used by both T31 actions.
 */
export async function findBrokenDownTripsForTruck(tx: DbLike, truckId: string) {
  return tx
    .select()
    .from(trips)
    .where(and(eq(trips.truckId, truckId), eq(trips.status, "broken_down")));
}

/**
 * Zone alerts on `caseId` that block closing it (BR-49, decision 009): an
 * open `warning` row always blocks (a recovered one clears itself, BR-42);
 * an open `cooling_failure` row blocks unless its zone's most recent
 * reading was back in range.
 */
export async function findZoneAlertsBlockingClose(tx: DbLike, caseId: string) {
  return tx
    .select()
    .from(zoneAlerts)
    .where(
      and(
        eq(zoneAlerts.caseId, caseId),
        eq(zoneAlerts.status, "open"),
        or(eq(zoneAlerts.type, "warning"), isNull(zoneAlerts.recoveredAt)),
      ),
    );
}

/** Every cooling-failure alert on the case, to clear and revert on close. */
export async function findCoolingFailureAlertsForCase(tx: DbLike, caseId: string) {
  return tx
    .select()
    .from(zoneAlerts)
    .where(and(eq(zoneAlerts.caseId, caseId), eq(zoneAlerts.type, "cooling_failure")));
}

/**
 * Bookings on `tripId` whose latest acceptable arrival is now later than
 * `predictedArrivalAt` (BR-20, BR-45) — computed on read, not stored. Only
 * active bookings matter; a cancelled one has nothing left to deliver.
 */
export async function findAtRiskBookingIds(
  tx: DbLike,
  tripId: string,
  predictedArrivalAt: Date,
): Promise<string[]> {
  const rows = await tx
    .select({ bookingId: bookingAllocations.bookingId })
    .from(bookingAllocations)
    .innerJoin(bookings, eq(bookings.id, bookingAllocations.bookingId))
    .where(
      and(
        eq(bookingAllocations.tripId, tripId),
        lt(bookings.latestArrivalAt, predictedArrivalAt),
        inArray(bookings.status, ["confirmed", "in_transit"]),
      ),
    );
  return [...new Set(rows.map((row) => row.bookingId))];
}

export async function findOpenNoSignalWarning(tx: DbLike, zoneId: string) {
  const [row] = await tx
    .select()
    .from(zoneNoSignalWarnings)
    .where(and(eq(zoneNoSignalWarnings.zoneId, zoneId), isNull(zoneNoSignalWarnings.clearedAt)));
  return row;
}

/**
 * Zones silent longer than `thresholdSeconds` (BR-19) with no open
 * no-signal warning yet — candidates for {@link sweepNoSignalWarnings}'s
 * next tick (decision 008). A zone that has never received a reading
 * (`lastReadingAt` null) has no baseline yet and is not "gone" silent.
 */
export async function findZonesSilentLongerThan(db: Db, thresholdSeconds: number) {
  return db
    .select({ id: zones.id, truckId: zones.truckId })
    .from(zones)
    .leftJoin(
      zoneNoSignalWarnings,
      and(eq(zoneNoSignalWarnings.zoneId, zones.id), isNull(zoneNoSignalWarnings.clearedAt)),
    )
    .where(
      and(
        sql`${zones.lastReadingAt} is not null`,
        lt(zones.lastReadingAt, sql`now() - (${thresholdSeconds} * interval '1 second')`),
        isNull(zoneNoSignalWarnings.id),
      ),
    );
}

/**
 * Serializes concurrent callers for the same zone's alert state for the
 * rest of the transaction, via an advisory lock rather than `FOR UPDATE`
 * (decision 002's usual technique) — the first out-of-range reading has no
 * existing `zone_alerts` row yet to lock. Covers `zone_no_signal_warnings`
 * too: both tables' writes for a zone take this same lock, so they never
 * race each other. Callers that also need {@link lockTruckForCase} must call
 * this first: zone, then truck, always in that order, so the two never
 * deadlock against each other.
 */
export async function lockZoneForAlerts(tx: DbLike, zoneId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${zoneId}))`);
}

/** Same technique as {@link lockZoneForAlerts}, for a truck's one open case (BR-22). */
export async function lockTruckForCase(tx: DbLike, truckId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${truckId}))`);
}

/**
 * Finds the truck's one open case (BR-22), or opens one. Call
 * {@link lockTruckForCase} first.
 */
export async function findOrOpenCaseForTruck(
  tx: DbLike,
  truckId: string,
): Promise<{ caseId: string; isNew: boolean }> {
  const existing = await findOpenCaseForTruck(tx, truckId);
  if (existing) {
    return { caseId: existing.id, isNew: false };
  }
  const [created] = await tx.insert(emergencyCases).values({ truckId }).returning();
  if (!created) {
    throw new Error("Insert into emergency_cases returned no row");
  }
  return { caseId: created.id, isNew: true };
}

/**
 * All cases with their alerts, no-signal warnings, and broken-down trip
 * (BR-22, T30), sorted open-first by least time left before spoilage, then
 * closed cases most-recently-closed first. A case with no clock running
 * (no open zone alert with a spoilage limit) sorts after every open case
 * that still has one, per the spec's Behaviour section.
 */
export async function listEmergencyCases(db: Db): Promise<EmergencyCasesResponse> {
  const [caseRows, alertRows, noSignalRows, brokenDownTripRows] = await Promise.all([
    db
      .select({
        id: emergencyCases.id,
        truckId: emergencyCases.truckId,
        truckName: trucks.name,
        status: emergencyCases.status,
        openedAt: emergencyCases.openedAt,
        closedAt: emergencyCases.closedAt,
        closedBy: emergencyCases.closedBy,
        closeReason: emergencyCases.closeReason,
      })
      .from(emergencyCases)
      .innerJoin(trucks, eq(trucks.id, emergencyCases.truckId)),
    db
      .select({
        id: zoneAlerts.id,
        caseId: zoneAlerts.caseId,
        zoneId: zoneAlerts.zoneId,
        type: zoneAlerts.type,
        status: zoneAlerts.status,
        openedAt: zoneAlerts.openedAt,
        clearedAt: zoneAlerts.clearedAt,
        recoveredAt: zoneAlerts.recoveredAt,
        spoilageLimitMinutes: temperatureClasses.spoilageLimitMinutes,
      })
      .from(zoneAlerts)
      .innerJoin(zones, eq(zones.id, zoneAlerts.zoneId))
      .innerJoin(temperatureClasses, eq(temperatureClasses.id, zones.temperatureClassId)),
    db.select().from(zoneNoSignalWarnings),
    db
      .select({ truckId: trips.truckId, tripId: trips.id, brokenDownAt: trips.brokenDownAt })
      .from(trips)
      .where(eq(trips.status, "broken_down")),
  ]);

  const alertsByCase = new Map<string, typeof alertRows>();
  for (const alert of alertRows) {
    const list = alertsByCase.get(alert.caseId) ?? [];
    list.push(alert);
    alertsByCase.set(alert.caseId, list);
  }
  const noSignalByCase = new Map<string, typeof noSignalRows>();
  for (const warning of noSignalRows) {
    const list = noSignalByCase.get(warning.caseId) ?? [];
    list.push(warning);
    noSignalByCase.set(warning.caseId, list);
  }
  const brokenDownTripByTruck = new Map(brokenDownTripRows.map((row) => [row.truckId, row]));

  const result = caseRows.map((row) => {
    const zoneAlertsOut = (alertsByCase.get(row.id) ?? []).map((alert) => ({
      id: alert.id,
      zoneId: alert.zoneId,
      type: alert.type,
      status: alert.status,
      openedAt: alert.openedAt,
      clearedAt: alert.clearedAt,
      recoveredAt: alert.recoveredAt,
      spoilageDeadlineAt:
        alert.spoilageLimitMinutes === null
          ? null
          : new Date(alert.openedAt.getTime() + alert.spoilageLimitMinutes * 60_000),
    }));
    // A clock still counts toward the case's soonest deadline only while its
    // alert is open and, for a cooling failure, not yet recovered (decision
    // 009) — an escalated-and-recovered clock has stopped per the spec.
    const openDeadlines = zoneAlertsOut
      .filter(
        (alert) =>
          alert.status === "open" &&
          alert.spoilageDeadlineAt !== null &&
          !(alert.type === "cooling_failure" && alert.recoveredAt !== null),
      )
      .map((alert) => (alert.spoilageDeadlineAt as Date).getTime());
    const soonestSpoilageDeadlineAt =
      openDeadlines.length === 0 ? null : new Date(Math.min(...openDeadlines));
    const brokenDownTrip = brokenDownTripByTruck.get(row.truckId);

    return {
      id: row.id,
      truckId: row.truckId,
      truckName: row.truckName,
      status: row.status,
      openedAt: row.openedAt,
      closedAt: row.closedAt,
      closedBy: row.closedBy,
      closeReason: row.closeReason,
      zoneAlerts: zoneAlertsOut,
      noSignalWarnings: (noSignalByCase.get(row.id) ?? []).map((warning) => ({
        id: warning.id,
        zoneId: warning.zoneId,
        openedAt: warning.openedAt,
        clearedAt: warning.clearedAt,
      })),
      brokenDownTrip:
        brokenDownTrip?.brokenDownAt == null
          ? null
          : { tripId: brokenDownTrip.tripId, brokenDownAt: brokenDownTrip.brokenDownAt },
      soonestSpoilageDeadlineAt,
    };
  });

  return result.sort((a, b) => {
    if (a.status !== b.status) {
      return a.status === "open" ? -1 : 1;
    }
    if (a.status === "open") {
      if (a.soonestSpoilageDeadlineAt === null) {
        return b.soonestSpoilageDeadlineAt === null ? 0 : 1;
      }
      if (b.soonestSpoilageDeadlineAt === null) {
        return -1;
      }
      return a.soonestSpoilageDeadlineAt.getTime() - b.soonestSpoilageDeadlineAt.getTime();
    }
    return (b.closedAt?.getTime() ?? 0) - (a.closedAt?.getTime() ?? 0);
  });
}
