import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { loadEnv } from "../../src/config/env";
import { createDb } from "../../src/lib/db";
import {
  emergencyCases,
  zoneAlerts,
  zoneNoSignalWarnings,
} from "../../src/modules/alerts/alerts.schema";
import { auditEntries } from "../../src/modules/audit/audit.schema";
import { worstRiskStatus } from "../../src/modules/booking/booking.repository";
import {
  bookingAllocations,
  bookings,
  tripZoneCapacity,
} from "../../src/modules/booking/booking.schema";
import { generateRescuePlan } from "../../src/modules/rescue";
import { rescuePlans } from "../../src/modules/rescue/rescue.schema";
import { rescueDecisions, rescueLegs } from "../../src/modules/rescue/rescue-decision.schema";
import {
  dispatchers,
  hubDriveTimes,
  hubs,
  temperatureClasses,
  trips,
  trucks,
  zones,
} from "../../src/modules/trucks/trucks.schema";

const db = createDb(loadEnv().DATABASE_URL);
const app = createApp(db);
const ALICE = `alice-${crypto.randomUUID()}`;
const BOB = `bob-${crypto.randomUUID()}`;

beforeAll(async () => {
  await db.insert(dispatchers).values([{ name: ALICE }, { name: BOB }]);
});
afterAll(async () => {
  await db.$client.end();
});

async function one<T>(rows: Promise<T[]>): Promise<T> {
  const [row] = await rows;
  if (!row) {
    throw new Error("Expected a row");
  }
  return row;
}

const newHub = () =>
  one(
    db
      .insert(hubs)
      .values({ name: `hub-${crypto.randomUUID()}` })
      .returning(),
  );

async function link(a: string, b: string, minutes: number) {
  await db.insert(hubDriveTimes).values([
    { fromHubId: a, toHubId: b, minutes },
    { fromHubId: b, toHubId: a, minutes },
  ]);
}

/** A failed zone on an in-transit truck, its bookings, and helpers to add rescue trucks. */
async function world(options: { bookings?: number[]; spoilageMinutes?: number } = {}) {
  const origin = await newHub();
  const destination = await newHub();
  await link(origin.id, destination.id, 60);
  const temperatureClass = await one(
    db
      .insert(temperatureClasses)
      .values({
        name: `class-${crypto.randomUUID()}`,
        minTemp: 2,
        maxTemp: 8,
        spoilageLimitMinutes: options.spoilageMinutes ?? 500,
      })
      .returning(),
  );
  const newTruck = async (standbyHubId: string | null, slots: number) => {
    const truck = await one(
      db
        .insert(trucks)
        .values({ name: `truck-${crypto.randomUUID()}`, standbyHubId })
        .returning(),
    );
    const zone = await one(
      db
        .insert(zones)
        .values({ truckId: truck.id, temperatureClassId: temperatureClass.id, slotCount: slots })
        .returning(),
    );
    return { truckId: truck.id, zoneId: zone.id };
  };
  const newTrip = async (
    truck: { truckId: string; zoneId: string },
    status: "scheduled" | "in_transit",
    departsInMinutes: number,
    bookedSlots: number,
  ) => {
    const departsAt = new Date(Date.now() + departsInMinutes * 60_000);
    const trip = await one(
      db
        .insert(trips)
        .values({
          truckId: truck.truckId,
          originHubId: origin.id,
          destinationHubId: destination.id,
          departsAt,
          arrivesAt: new Date(departsAt.getTime() + 60 * 60_000),
          status,
        })
        .returning(),
    );
    await db
      .insert(tripZoneCapacity)
      .values({ tripId: trip.id, zoneId: truck.zoneId, slotCount: 20, bookedSlots });
    return trip.id;
  };

  const sizes = options.bookings ?? [4];
  const stranded = await newTruck(null, 20);
  const strandedTripId = await newTrip(
    stranded,
    "in_transit",
    -30,
    sizes.reduce((a, b) => a + b, 0),
  );
  await db.update(zones).set({ status: "failed" }).where(eq(zones.id, stranded.zoneId));
  const emergencyCase = await one(
    db.insert(emergencyCases).values({ truckId: stranded.truckId }).returning(),
  );
  const alert = await one(
    db
      .insert(zoneAlerts)
      .values({
        caseId: emergencyCase.id,
        zoneId: stranded.zoneId,
        type: "cooling_failure",
        openedAt: new Date(),
      })
      .returning(),
  );

  const bookingIds: string[] = [];
  for (const [index, palletCount] of sizes.entries()) {
    const booking = await one(
      db
        .insert(bookings)
        .values({
          customerName: `customer-${index}`,
          temperatureClassId: temperatureClass.id,
          palletCount,
          originHubId: origin.id,
          destinationHubId: destination.id,
          // Later entries have earlier deadlines.
          latestArrivalAt: new Date(Date.now() + (2_000 - index * 100) * 60_000),
          erpOrderReference: `erp-${index}`,
          status: "in_transit",
        })
        .returning(),
    );
    await db.insert(bookingAllocations).values({
      bookingId: booking.id,
      tripId: strandedTripId,
      zoneId: stranded.zoneId,
      palletCount,
    });
    bookingIds.push(booking.id);
  }

  return {
    origin,
    destination,
    caseId: emergencyCase.id,
    zoneAlertId: alert.id,
    stranded,
    strandedTripId,
    bookingIds,
    newTrip,
    newTruck,
    async standby(slots: number, minutesAway = 10) {
      const hub = await newHub();
      await link(hub.id, origin.id, minutesAway);
      return { ...(await newTruck(hub.id, slots)), hubId: hub.id };
    },
    plan: () => generateRescuePlan(db, alert.id),
  };
}

function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return app.request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

async function view(caseId: string) {
  const response = await app.request(`/api/emergency-cases/${caseId}/rescue-plans`);
  const entries = (await response.json()) as {
    version: number;
    critical: boolean;
    remainingPalletCount: number;
    plan: { rejected: boolean } | null;
    rescueLegs: { id: string; palletCount: number }[];
    cargo: { allocationId: string; palletCount: number }[];
  }[];
  const [entry] = entries;
  if (!entry) {
    throw new Error("No zone alert on the case");
  }
  return entry;
}

const allocationsOf = (bookingId: string) =>
  db.select().from(bookingAllocations).where(eq(bookingAllocations.bookingId, bookingId));

async function approve(w: Awaited<ReturnType<typeof world>>, dispatcherName = ALICE) {
  const { version } = await view(w.caseId);
  return post(`/api/zone-alerts/${w.zoneAlertId}/approve`, { dispatcherName, version });
}

describe("approval", () => {
  it("lets exactly one of competing decisions take effect and records the loser (BR-36, BR-75)", async () => {
    const w = await world();
    await w.standby(10);
    await w.plan();
    const { version } = await view(w.caseId);
    const url = `/api/zone-alerts/${w.zoneAlertId}/approve`;
    const [first, second] = await Promise.all([
      post(url, { dispatcherName: ALICE, version }),
      post(url, { dispatcherName: BOB, version }),
    ]);
    expect([first.status, second.status].sort()).toEqual([200, 409]);
    const loser = first.status === 409 ? first : second;
    const body = (await loser.json()) as { winner: { action: string; dispatcherName: string } };
    expect(body.winner.action).toBe("approve");

    expect((await view(w.caseId)).rescueLegs).toHaveLength(1);
    const audit = await db.select().from(auditEntries).where(eq(auditEntries.caseId, w.caseId));
    expect(audit.filter((row) => row.category === "decision")).toHaveLength(1);
    expect(audit.filter((row) => row.category === "losing_attempt")).toHaveLength(1);
    const conflicts = (await (await app.request("/api/dispatcher-conflicts")).json()) as {
      zoneAlertId: string;
    }[];
    expect(conflicts.filter((row) => row.zoneAlertId === w.zoneAlertId)).toHaveLength(1);
  });

  it("moves cargo to a dedicated trip for a standby truck (BR-56, BR-61, BR-79, BR-80)", async () => {
    const w = await world();
    const rescue = await w.standby(10);
    await w.plan();
    expect((await approve(w)).status).toBe(200);

    const [allocation] = await allocationsOf(w.bookingIds[0] ?? "");
    const trip = await one(
      db
        .select()
        .from(trips)
        .where(eq(trips.id, allocation?.tripId ?? "")),
    );
    expect(trip).toMatchObject({
      truckId: rescue.truckId,
      destinationHubId: w.destination.id,
      isRescueTrip: true,
      status: "scheduled",
    });
    expect(Math.abs(Date.now() - trip.departsAt.getTime())).toBeLessThan(10_000);
    // 10 min to the origin hub + 30 min along the leg, 20 transfer, 30 remaining.
    const driveMinutes = (trip.arrivesAt.getTime() - trip.departsAt.getTime()) / 60_000;
    expect(driveMinutes).toBeGreaterThan(88);
    expect(driveMinutes).toBeLessThan(92);
    const [booking] = await db
      .select()
      .from(bookings)
      .where(eq(bookings.id, w.bookingIds[0] ?? ""));
    expect(booking?.status).toBe("in_transit");
    const [emptied] = await db
      .select()
      .from(tripZoneCapacity)
      .where(eq(tripZoneCapacity.tripId, w.strandedTripId));
    expect(emptied?.bookedSlots).toBe(0);
    expect((await view(w.caseId)).critical).toBe(false);

    // Customers cannot book the dedicated trip.
    const booked = await post(
      "/api/bookings",
      {
        customerName: "new",
        temperatureClassName: (
          await one(
            db
              .select({ name: temperatureClasses.name })
              .from(temperatureClasses)
              .innerJoin(zones, eq(zones.temperatureClassId, temperatureClasses.id))
              .where(eq(zones.id, rescue.zoneId)),
          )
        ).name,
        palletCount: 1,
        originHubId: rescue.hubId,
        destinationHubId: w.destination.id,
        latestArrivalAt: new Date(Date.now() + 3_000 * 60_000),
        erpOrderReference: "erp-new",
      },
      { "Idempotency-Key": crypto.randomUUID() },
    );
    expect(booked.status).toBe(422);

    // BR-63
    const cancel = await post(
      `/api/bookings/${w.bookingIds[0]}/cancel`,
      {},
      { "Idempotency-Key": crypto.randomUUID() },
    );
    expect(cancel.status).toBe(409);
  });

  it("fills pallets by earliest deadline, splits, and replans the rest (BR-64, BR-65)", async () => {
    const w = await world({ bookings: [4, 3] });
    await w.standby(5);
    await w.plan();
    expect((await approve(w)).status).toBe(200);

    // The second booking has the earlier deadline, so all 3 of its pallets move first.
    const urgent = await allocationsOf(w.bookingIds[1] ?? "");
    expect(urgent).toHaveLength(1);
    expect(urgent[0]?.tripId).not.toBe(w.strandedTripId);
    const split = await allocationsOf(w.bookingIds[0] ?? "");
    expect(split.map((row) => row.palletCount).sort()).toEqual([2, 2]);
    expect(split.filter((row) => row.tripId === w.strandedTripId)).toHaveLength(1);
    expect((await view(w.caseId)).remainingPalletCount).toBe(2);

    await w.standby(5, 20);
    await w.plan();
    expect((await approve(w)).status).toBe(200);
    expect((await view(w.caseId)).remainingPalletCount).toBe(0);
  });

  it("moves nothing and makes a new plan when the re-check fails (BR-31)", async () => {
    const w = await world();
    const taken = await w.standby(10);
    await w.plan();
    await db.update(zones).set({ status: "failed" }).where(eq(zones.id, taken.zoneId));
    const backup = await w.standby(10, 20);

    expect((await approve(w)).status).toBe(409);
    const [allocation] = await allocationsOf(w.bookingIds[0] ?? "");
    expect(allocation?.tripId).toBe(w.strandedTripId);
    const decisions = await db
      .select()
      .from(rescueDecisions)
      .where(eq(rescueDecisions.zoneAlertId, w.zoneAlertId));
    expect(decisions).toHaveLength(0);
    expect((await approve(w)).status).toBe(200);
    const [moved] = await db.select().from(rescueLegs).where(eq(rescueLegs.zoneId, backup.zoneId));
    expect(moved?.palletCount).toBe(4);
  });

  it("keeps the version for an unchanged recompute and changes it with the result (BR-66)", async () => {
    const w = await world();
    await w.standby(2);
    await w.plan();
    const first = await view(w.caseId);
    await w.plan();
    expect((await view(w.caseId)).version).toBe(first.version);
    await w.standby(10, 5);
    await w.plan();
    const stale = await post(`/api/zone-alerts/${w.zoneAlertId}/approve`, {
      dispatcherName: ALICE,
      version: first.version,
    });
    expect(stale.status).toBe(409);
    expect((await view(w.caseId)).rescueLegs).toHaveLength(0);
  });

  it("keeps a scheduled rescue truck bookable until it is in transit (BR-62, BR-82)", async () => {
    const w = await world();
    const truck = await w.newTruck(null, 20);
    const tripId = await w.newTrip(truck, "scheduled", 120, 0);
    await w.plan();
    expect((await approve(w)).status).toBe(200);
    const trip = await one(db.select().from(trips).where(eq(trips.id, tripId)));
    expect(trip.departsAt.getTime()).toBeLessThanOrEqual(Date.now());
    expect(trip.rescueAssigned).toBe(true);

    const [booking] = await db
      .select()
      .from(bookings)
      .where(eq(bookings.id, w.bookingIds[0] ?? ""));
    const temperatureClass = await one(
      db
        .select()
        .from(temperatureClasses)
        .where(eq(temperatureClasses.id, booking?.temperatureClassId ?? "")),
    );
    const response = await post(
      "/api/bookings",
      {
        customerName: "late customer",
        temperatureClassName: temperatureClass.name,
        palletCount: 1,
        originHubId: w.origin.id,
        destinationHubId: w.destination.id,
        latestArrivalAt: new Date(Date.now() + 3_000 * 60_000),
        erpOrderReference: "erp-late",
      },
      { "Idempotency-Key": crypto.randomUUID() },
    );
    expect(response.status).toBe(201);
    const created = (await response.json()) as { id: string };
    const cancel = await post(
      `/api/bookings/${created.id}/cancel`,
      {},
      { "Idempotency-Key": crypto.randomUUID() },
    );
    expect(cancel.status).toBe(200);
  });
});

describe("reject and override", () => {
  it("needs a reason, suppresses the rejected result, and offers a changed one (BR-34, BR-71)", async () => {
    const w = await world();
    await w.standby(10);
    await w.plan();
    const { version } = await view(w.caseId);
    const url = `/api/zone-alerts/${w.zoneAlertId}/reject`;
    expect((await post(url, { dispatcherName: ALICE, version })).status).toBe(400);
    expect((await post(url, { dispatcherName: ALICE, version, reason: "no" })).status).toBe(200);
    await w.plan();
    expect((await view(w.caseId)).plan?.rejected).toBe(true);
    expect((await approve(w)).status).toBe(409);

    await w.standby(10, 5);
    await w.plan();
    expect((await view(w.caseId)).plan?.rejected).toBe(false);
  });

  it("breaks only the spoilage limit, and only with a reason (BR-67, BR-68, BR-70)", async () => {
    const w = await world({ spoilageMinutes: 60 });
    const far = await w.standby(10, 300);
    await w.plan();
    expect((await view(w.caseId)).plan).toBeNull();
    const { version } = await view(w.caseId);
    const url = `/api/zone-alerts/${w.zoneAlertId}/override`;
    const legs = [{ tripId: null, zoneId: far.zoneId, palletCount: 3 }];
    expect((await post(url, { dispatcherName: ALICE, version, legs })).status).toBe(409);
    const tooMany = [{ tripId: null, zoneId: far.zoneId, palletCount: 11 }];
    expect(
      (await post(url, { dispatcherName: ALICE, version, legs: tooMany, reason: "x" })).status,
    ).toBe(409);
    const ineligible = [{ tripId: null, zoneId: w.stranded.zoneId, palletCount: 1 }];
    expect(
      (await post(url, { dispatcherName: ALICE, version, legs: ineligible, reason: "x" })).status,
    ).toBe(409);
    expect((await post(url, { dispatcherName: ALICE, version, legs, reason: "x" })).status).toBe(
      200,
    );
    // Partial: one pallet is still to rescue.
    expect((await view(w.caseId)).remainingPalletCount).toBe(1);
  });

  it("never lets an override make another customer's cargo late (BR-68)", async () => {
    const w = await world();
    const truck = await w.newTruck(null, 20);
    const tripId = await w.newTrip(truck, "scheduled", 10, 1);
    const [existing] = await db
      .select()
      .from(bookings)
      .where(eq(bookings.id, w.bookingIds[0] ?? ""));
    const other = await one(
      db
        .insert(bookings)
        .values({
          customerName: "other",
          temperatureClassId: existing?.temperatureClassId ?? "",
          palletCount: 1,
          originHubId: w.origin.id,
          destinationHubId: w.destination.id,
          latestArrivalAt: new Date(Date.now() + 75 * 60_000),
          erpOrderReference: "erp-other",
        })
        .returning(),
    );
    await db
      .insert(bookingAllocations)
      .values({ bookingId: other.id, tripId, zoneId: truck.zoneId, palletCount: 1 });
    const response = await post(`/api/zone-alerts/${w.zoneAlertId}/override`, {
      dispatcherName: ALICE,
      version: 0,
      reason: "x",
      legs: [{ tripId, zoneId: truck.zoneId, palletCount: 1 }],
    });
    expect(response.status).toBe(409);
  });
});

describe("ending a rescue", () => {
  it("keeps the case open until every transfer is confirmed and trip completed (BR-49, BR-60, BR-77, BR-80)", async () => {
    const w = await world();
    const rescue = await w.standby(10);
    await w.plan();
    await approve(w);
    await db
      .update(zoneAlerts)
      .set({ recoveredAt: new Date() })
      .where(eq(zoneAlerts.id, w.zoneAlertId));
    const close = () =>
      post(`/api/emergency-cases/${w.caseId}/close`, { dispatcherName: ALICE, reason: "done" });
    expect((await close()).status).toBe(409);

    const [leg] = (await view(w.caseId)).rescueLegs;
    const confirm = () =>
      post(`/api/rescue-legs/${leg?.id}/confirm-transfer`, { dispatcherName: BOB });
    expect((await confirm()).status).toBe(200);
    expect((await confirm()).status).toBe(409);
    expect((await close()).status).toBe(409);

    const [allocation] = await allocationsOf(w.bookingIds[0] ?? "");
    await app.request(`/api/trips/${allocation?.tripId}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "completed" }),
    });
    const [truck] = await db.select().from(trucks).where(eq(trucks.id, rescue.truckId));
    expect(truck?.standbyHubId).toBe(w.destination.id);
    expect((await close()).status).toBe(200);
  });
});

describe("risk status", () => {
  it("needs a reason, makes lost final, and keeps lost pallets' slots (BR-72 to BR-74, BR-81)", async () => {
    const w = await world({ bookings: [4, 3] });
    await w.standby(10);
    await w.plan();
    const { cargo } = await view(w.caseId);
    const target = cargo.find((row) => row.palletCount === 4);
    const url = `/api/booking-allocations/${target?.allocationId}/risk-status`;
    const set = (riskStatus: string, reason = "why") =>
      post(url, { dispatcherName: ALICE, riskStatus, reason });

    expect((await set("at_risk", " ")).status).toBe(400);
    expect((await set("at_risk")).status).toBe(200);
    expect((await set("normal")).status).toBe(200);
    expect((await set("lost")).status).toBe(200);
    expect((await set("normal")).status).toBe(409);

    expect((await view(w.caseId)).remainingPalletCount).toBe(3);
    const [capacity] = await db
      .select()
      .from(tripZoneCapacity)
      .where(eq(tripZoneCapacity.tripId, w.strandedTripId));
    expect(capacity?.bookedSlots).toBe(7);
    const listed = (await (await app.request("/api/bookings")).json()) as {
      id: string;
      riskStatus: string;
    }[];
    expect(listed.find((row) => row.id === w.bookingIds[0])?.riskStatus).toBe("lost");

    // The plan now covers only the 3 pallets left.
    expect((await approve(w)).status).toBe(200);
    const [kept] = await allocationsOf(w.bookingIds[0] ?? "");
    expect(kept?.tripId).toBe(w.strandedTripId);
  });

  it("refuses to mark cargo outside a failed zone (BR-72)", async () => {
    const w = await world();
    await db.update(zones).set({ status: "ok" }).where(eq(zones.id, w.stranded.zoneId));
    const [allocation] = await allocationsOf(w.bookingIds[0] ?? "");
    const response = await post(`/api/booking-allocations/${allocation?.id}/risk-status`, {
      dispatcherName: ALICE,
      riskStatus: "at_risk",
      reason: "why",
    });
    expect(response.status).toBe(409);
  });
});

describe("lost cargo", () => {
  it("never moves a booking with lost pallets to delivered (BR-83)", async () => {
    const w = await world({ bookings: [4, 3] });
    const [lost] = await allocationsOf(w.bookingIds[0] ?? "");
    await post(`/api/booking-allocations/${lost?.id}/risk-status`, {
      dispatcherName: ALICE,
      riskStatus: "lost",
      reason: "spoiled",
    });
    await app.request(`/api/trips/${w.strandedTripId}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "completed" }),
    });
    const statuses = await Promise.all(
      w.bookingIds.map(async (id) => {
        const [row] = await db.select().from(bookings).where(eq(bookings.id, id));
        return row?.status;
      }),
    );
    expect(statuses).toEqual(["in_transit", "delivered"]);
  });
});

describe("audit history", () => {
  it("filters by case and category (BR-76)", async () => {
    const w = await world();
    await w.standby(10);
    await w.plan();
    await approve(w);
    const response = await app.request(`/api/audit-entries?caseId=${w.caseId}&category=decision`);
    const rows = (await response.json()) as { actor: string; category: string }[];
    expect(rows).toEqual([expect.objectContaining({ actor: ALICE, category: "decision" })]);
    const [current] = await db
      .select()
      .from(rescuePlans)
      .where(and(eq(rescuePlans.zoneAlertId, w.zoneAlertId), eq(rescuePlans.status, "current")));
    expect(current).toBeUndefined();
  });
});

describe("re-checks and eligibility", () => {
  it("changes nothing when one leg of a split rescue has lost its slots (BR-28, BR-31)", async () => {
    const w = await world({ bookings: [8] });
    await w.standby(5);
    const truck = await w.newTruck(null, 20);
    const tripId = await w.newTrip(truck, "scheduled", 10, 15);
    await w.plan();
    await db
      .update(tripZoneCapacity)
      .set({ bookedSlots: 20 })
      .where(eq(tripZoneCapacity.tripId, tripId));

    expect((await approve(w)).status).toBe(409);
    const allocations = await allocationsOf(w.bookingIds[0] ?? "");
    expect(allocations).toEqual([
      expect.objectContaining({ tripId: w.strandedTripId, palletCount: 8, rescueLegId: null }),
    ]);
    const [capacity] = await db
      .select()
      .from(tripZoneCapacity)
      .where(eq(tripZoneCapacity.tripId, w.strandedTripId));
    expect(capacity?.bookedSlots).toBe(8);
  });

  it("offers no unhealthy truck or wrong class to a plan or override (BR-68, BR-78)", async () => {
    const w = await world();
    const broken = await w.newTruck(null, 20);
    await w.newTrip(broken, "scheduled", 10, 0);
    await w.newTrip(broken, "in_transit", -10, 0);
    await db.update(trips).set({ status: "broken_down" }).where(eq(trips.truckId, broken.truckId));
    const warned = await w.standby(10);
    const silent = await w.standby(10);
    await db.insert(zoneAlerts).values({ caseId: w.caseId, zoneId: warned.zoneId });
    await db.insert(zoneNoSignalWarnings).values({ caseId: w.caseId, zoneId: silent.zoneId });
    const otherClass = await world();
    const wrong = await otherClass.standby(10);

    await w.plan();
    const candidates = await (
      await app.request(`/api/zone-alerts/${w.zoneAlertId}/override-candidates`)
    ).json();
    expect(candidates).toEqual([]);
    const { version } = await view(w.caseId);
    for (const zoneId of [warned.zoneId, silent.zoneId, wrong.zoneId]) {
      const response = await post(`/api/zone-alerts/${w.zoneAlertId}/override`, {
        dispatcherName: ALICE,
        version,
        reason: "x",
        legs: [{ tripId: null, zoneId, palletCount: 1 }],
      });
      expect(response.status).toBe(409);
    }
  });

  it("shows the worst risk status among a booking's allocations (BR-81)", () => {
    expect(worstRiskStatus([{ riskStatus: "normal" }, { riskStatus: "at_risk" }])).toBe("at_risk");
    expect(worstRiskStatus([{ riskStatus: "at_risk" }, { riskStatus: "lost" }])).toBe("lost");
  });
});
