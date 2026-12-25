import { and, eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { loadEnv } from "../../src/config/env";
import { createDb } from "../../src/lib/db";
import { emergencyCases, zoneAlerts } from "../../src/modules/alerts/alerts.schema";
import { auditEntries } from "../../src/modules/audit/audit.schema";
import {
  dispatchers,
  hubs,
  temperatureClasses,
  trips,
  trucks,
  zones,
} from "../../src/modules/trucks/trucks.schema";

const db = createDb(loadEnv().DATABASE_URL);

afterAll(async () => {
  await db.$client.end();
});

async function seedDispatcher() {
  const [dispatcher] = await db
    .insert(dispatchers)
    .values({ name: `Dispatcher ${crypto.randomUUID()}` })
    .returning();
  return dispatcher?.name ?? "";
}

async function seedTruckWithZone() {
  const suffix = crypto.randomUUID();
  const [truck] = await db
    .insert(trucks)
    .values({ name: `truck-${suffix}` })
    .returning();
  const [temperatureClass] = await db
    .insert(temperatureClasses)
    .values({ name: `chilled-${suffix}`, minTemp: 2, maxTemp: 8, spoilageLimitMinutes: 60 })
    .returning();
  const [zone] = await db
    .insert(zones)
    .values({
      truckId: truck?.id ?? "",
      temperatureClassId: temperatureClass?.id ?? "",
      slotCount: 10,
    })
    .returning();
  return { truckId: truck?.id ?? "", zoneId: zone?.id ?? "" };
}

async function seedBrokenDownTrip(truckId: string) {
  const suffix = crypto.randomUUID();
  const [originHub] = await db
    .insert(hubs)
    .values({ name: `origin-${suffix}` })
    .returning();
  const [destinationHub] = await db
    .insert(hubs)
    .values({ name: `destination-${suffix}` })
    .returning();
  const [trip] = await db
    .insert(trips)
    .values({
      truckId,
      originHubId: originHub?.id ?? "",
      destinationHubId: destinationHub?.id ?? "",
      departsAt: new Date(Date.now() - 60_000),
      arrivesAt: new Date(Date.now() + 60_000),
      status: "broken_down",
      brokenDownAt: new Date(),
    })
    .returning();
  return trip?.id ?? "";
}

async function post(path: string, body: unknown) {
  const response = await createApp(db).request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

describe("POST /api/emergency-cases/:id/resolve-breakdown", () => {
  it("sets the case's broken-down trip back to in_transit, recording who and why (BR-48)", async () => {
    const { truckId } = await seedTruckWithZone();
    const [emergencyCase] = await db.insert(emergencyCases).values({ truckId }).returning();
    const tripId = await seedBrokenDownTrip(truckId);
    const dispatcherName = await seedDispatcher();

    const { status, body } = await post(
      `/api/emergency-cases/${emergencyCase?.id}/resolve-breakdown`,
      { dispatcherName, reason: "Truck restarted and cooling confirmed" },
    );
    expect(status).toBe(200);
    expect(body).toMatchObject({ caseId: emergencyCase?.id, tripIds: [tripId] });

    const [trip] = await db.select().from(trips).where(eq(trips.id, tripId));
    expect(trip?.status).toBe("in_transit");
    expect(trip?.resolvedBy).toBe(dispatcherName);
    expect(trip?.resolveReason).toBe("Truck restarted and cooling confirmed");

    const audits = await db
      .select()
      .from(auditEntries)
      .where(
        and(
          eq(auditEntries.entityType, "case"),
          eq(auditEntries.entityId, emergencyCase?.id ?? ""),
        ),
      );
    expect(audits).toHaveLength(1);
    expect(audits[0]?.category).toBe("fault");
    expect(audits[0]?.actor).toBe(dispatcherName);
  });

  it("rejects resolving a case with no broken-down trip (BR-48)", async () => {
    const { truckId } = await seedTruckWithZone();
    const [emergencyCase] = await db.insert(emergencyCases).values({ truckId }).returning();
    const dispatcherName = await seedDispatcher();

    const { status } = await post(`/api/emergency-cases/${emergencyCase?.id}/resolve-breakdown`, {
      dispatcherName,
      reason: "No fault here",
    });
    expect(status).toBe(409);
  });

  it("rejects a dispatcher name that is not on the seeded list (BR-37)", async () => {
    const { truckId } = await seedTruckWithZone();
    const [emergencyCase] = await db.insert(emergencyCases).values({ truckId }).returning();
    await seedBrokenDownTrip(truckId);

    const { status } = await post(`/api/emergency-cases/${emergencyCase?.id}/resolve-breakdown`, {
      dispatcherName: "Nobody On The List",
      reason: "Attempting anyway",
    });
    expect(status).toBe(400);
  });

  it("rejects an unknown case", async () => {
    const dispatcherName = await seedDispatcher();
    const { status } = await post(`/api/emergency-cases/${crypto.randomUUID()}/resolve-breakdown`, {
      dispatcherName,
      reason: "Doesn't matter",
    });
    expect(status).toBe(404);
  });
});

describe("POST /api/emergency-cases/:id/close", () => {
  it("rejects closing while a trip on the case is still broken down, even with a recovered cooling failure (BR-49)", async () => {
    const { truckId, zoneId } = await seedTruckWithZone();
    const [emergencyCase] = await db.insert(emergencyCases).values({ truckId }).returning();
    await db.insert(zoneAlerts).values({
      caseId: emergencyCase?.id ?? "",
      zoneId,
      type: "cooling_failure",
      openedAt: new Date(Date.now() - 10 * 60_000),
      recoveredAt: new Date(),
    });
    await seedBrokenDownTrip(truckId);
    const dispatcherName = await seedDispatcher();

    const { status } = await post(`/api/emergency-cases/${emergencyCase?.id}/close`, {
      dispatcherName,
      reason: "Looks fine now",
    });
    expect(status).toBe(409);
  });

  it("rejects closing while a cooling failure has not recovered (recoveredAt still null, BR-49, decision 009)", async () => {
    const { truckId, zoneId } = await seedTruckWithZone();
    const [emergencyCase] = await db.insert(emergencyCases).values({ truckId }).returning();
    await db.insert(zoneAlerts).values({
      caseId: emergencyCase?.id ?? "",
      zoneId,
      type: "cooling_failure",
      openedAt: new Date(Date.now() - 10 * 60_000),
    });
    const dispatcherName = await seedDispatcher();

    const { status } = await post(`/api/emergency-cases/${emergencyCase?.id}/close`, {
      dispatcherName,
      reason: "Attempting anyway",
    });
    expect(status).toBe(409);
  });

  it("rejects closing while a plain warning is still open", async () => {
    const { truckId, zoneId } = await seedTruckWithZone();
    const [emergencyCase] = await db.insert(emergencyCases).values({ truckId }).returning();
    await db.insert(zoneAlerts).values({
      caseId: emergencyCase?.id ?? "",
      zoneId,
      type: "warning",
      openedAt: new Date(),
    });
    const dispatcherName = await seedDispatcher();

    const { status } = await post(`/api/emergency-cases/${emergencyCase?.id}/close`, {
      dispatcherName,
      reason: "Attempting anyway",
    });
    expect(status).toBe(409);
  });

  it("closes a case once every zone alert has recovered and no trip is broken down, reverting the zone and clearing the alert (BR-47, BR-49, BR-38)", async () => {
    const { truckId, zoneId } = await seedTruckWithZone();
    const [emergencyCase] = await db.insert(emergencyCases).values({ truckId }).returning();
    const [alert] = await db
      .insert(zoneAlerts)
      .values({
        caseId: emergencyCase?.id ?? "",
        zoneId,
        type: "cooling_failure",
        openedAt: new Date(Date.now() - 10 * 60_000),
        recoveredAt: new Date(),
      })
      .returning();
    await db.update(zones).set({ status: "failed" }).where(eq(zones.id, zoneId));
    const dispatcherName = await seedDispatcher();

    const { status, body } = await post(`/api/emergency-cases/${emergencyCase?.id}/close`, {
      dispatcherName,
      reason: "Cooling confirmed restored",
    });
    expect(status).toBe(200);
    expect(body).toMatchObject({ caseId: emergencyCase?.id, status: "closed" });

    const [closedCase] = await db
      .select()
      .from(emergencyCases)
      .where(eq(emergencyCases.id, emergencyCase?.id ?? ""));
    expect(closedCase?.closedBy).toBe(dispatcherName);
    expect(closedCase?.closeReason).toBe("Cooling confirmed restored");

    const [zone] = await db.select().from(zones).where(eq(zones.id, zoneId));
    expect(zone?.status).toBe("ok");

    const [clearedAlert] = await db
      .select()
      .from(zoneAlerts)
      .where(eq(zoneAlerts.id, alert?.id ?? ""));
    expect(clearedAlert?.status).toBe("cleared");
    expect(clearedAlert?.clearedAt).not.toBeNull();

    const audits = await db
      .select()
      .from(auditEntries)
      .where(
        and(
          eq(auditEntries.entityType, "case"),
          eq(auditEntries.entityId, emergencyCase?.id ?? ""),
        ),
      );
    expect(audits).toHaveLength(1);
    expect(audits[0]?.category).toBe("alert");
    expect(audits[0]?.actor).toBe(dispatcherName);
  });

  it("rejects a dispatcher name that is not on the seeded list (BR-37)", async () => {
    const { truckId } = await seedTruckWithZone();
    const [emergencyCase] = await db.insert(emergencyCases).values({ truckId }).returning();

    const { status } = await post(`/api/emergency-cases/${emergencyCase?.id}/close`, {
      dispatcherName: "Nobody On The List",
      reason: "Attempting anyway",
    });
    expect(status).toBe(400);
  });
});
