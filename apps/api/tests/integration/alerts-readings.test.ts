import { and, eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { loadEnv } from "../../src/config/env";
import { createDb } from "../../src/lib/db";
import { emergencyCases, zoneAlerts } from "../../src/modules/alerts/alerts.schema";
import { auditEntries } from "../../src/modules/audit/audit.schema";
import { temperatureClasses, trucks, zones } from "../../src/modules/trucks/trucks.schema";

const db = createDb(loadEnv().DATABASE_URL);

afterAll(async () => {
  await db.$client.end();
});

async function seedZone(options: { spoilageLimitMinutes?: number } = {}) {
  const suffix = crypto.randomUUID();
  const [truck] = await db
    .insert(trucks)
    .values({ name: `truck-${suffix}` })
    .returning();
  const [temperatureClass] = await db
    .insert(temperatureClasses)
    .values({
      name: `chilled-${suffix}`,
      minTemp: 2,
      maxTemp: 8,
      spoilageLimitMinutes: options.spoilageLimitMinutes ?? 60,
    })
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

async function postReading(body: { messageId: string; zoneId: string; temperature: number }) {
  const response = await createApp(db).request("/api/iot/readings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

describe("POST /api/iot/readings", () => {
  it("opens a warning and the truck's case on the first out-of-range reading (BR-18, BR-22, BR-43)", async () => {
    const { zoneId, truckId } = await seedZone();
    const { status, body } = await postReading({
      messageId: crypto.randomUUID(),
      zoneId,
      temperature: 15,
    });
    expect(status).toBe(200);
    expect(body).toMatchObject({ inRange: false, alertType: "warning", zoneStatus: "ok" });

    const [emergencyCase] = await db
      .select()
      .from(emergencyCases)
      .where(eq(emergencyCases.truckId, truckId));
    expect(emergencyCase?.status).toBe("open");
    const [alert] = await db.select().from(zoneAlerts).where(eq(zoneAlerts.zoneId, zoneId));
    expect(alert?.type).toBe("warning");
    expect(alert?.status).toBe("open");
  });

  it("clears a plain warning on the next in-range reading (BR-42)", async () => {
    const { zoneId } = await seedZone();
    await postReading({ messageId: crypto.randomUUID(), zoneId, temperature: 15 });
    const { body } = await postReading({ messageId: crypto.randomUUID(), zoneId, temperature: 5 });
    expect(body).toMatchObject({ inRange: true, alertType: null });

    const [alert] = await db.select().from(zoneAlerts).where(eq(zoneAlerts.zoneId, zoneId));
    expect(alert?.status).toBe("cleared");
  });

  it("escalates to a cooling failure once continuously out of range for 2 minutes, keeping the original clock start (BR-18, BR-21)", async () => {
    const { zoneId } = await seedZone();
    const openedAt = new Date(Date.now() - 3 * 60_000);
    const [emergencyCase] = await db
      .insert(emergencyCases)
      .values({
        truckId: (await db.select().from(zones).where(eq(zones.id, zoneId)))[0]?.truckId ?? "",
      })
      .returning();
    await db
      .insert(zoneAlerts)
      .values({ caseId: emergencyCase?.id ?? "", zoneId, type: "warning", openedAt });

    const { body } = await postReading({ messageId: crypto.randomUUID(), zoneId, temperature: 15 });
    expect(body).toMatchObject({
      inRange: false,
      alertType: "cooling_failure",
      zoneStatus: "failed",
    });

    const [alert] = await db.select().from(zoneAlerts).where(eq(zoneAlerts.zoneId, zoneId));
    expect(alert?.type).toBe("cooling_failure");
    expect(alert?.openedAt.getTime()).toBe(openedAt.getTime());
    const [zone] = await db.select().from(zones).where(eq(zones.id, zoneId));
    expect(zone?.status).toBe("failed");
  });

  it("does not clear a declared cooling failure on a later in-range reading, but marks it recovered (BR-42, BR-49, decision 009)", async () => {
    const { zoneId, truckId } = await seedZone();
    const [emergencyCase] = await db.insert(emergencyCases).values({ truckId }).returning();
    await db.insert(zoneAlerts).values({
      caseId: emergencyCase?.id ?? "",
      zoneId,
      type: "cooling_failure",
      openedAt: new Date(Date.now() - 10 * 60_000),
    });
    await db.update(zones).set({ status: "failed" }).where(eq(zones.id, zoneId));

    const { body } = await postReading({ messageId: crypto.randomUUID(), zoneId, temperature: 5 });
    expect(body).toMatchObject({
      inRange: true,
      alertType: "cooling_failure",
      zoneStatus: "failed",
    });

    const [alert] = await db.select().from(zoneAlerts).where(eq(zoneAlerts.zoneId, zoneId));
    expect(alert?.status).toBe("open");
    expect(alert?.type).toBe("cooling_failure");
    expect(alert?.recoveredAt).not.toBeNull();
  });

  it("clears a cooling failure's recovered mark on a later out-of-range reading (BR-49, decision 009)", async () => {
    const { zoneId, truckId } = await seedZone();
    const [emergencyCase] = await db.insert(emergencyCases).values({ truckId }).returning();
    await db.insert(zoneAlerts).values({
      caseId: emergencyCase?.id ?? "",
      zoneId,
      type: "cooling_failure",
      openedAt: new Date(Date.now() - 10 * 60_000),
      recoveredAt: new Date(),
    });
    await db.update(zones).set({ status: "failed" }).where(eq(zones.id, zoneId));

    await postReading({ messageId: crypto.randomUUID(), zoneId, temperature: 15 });

    const [alert] = await db.select().from(zoneAlerts).where(eq(zoneAlerts.zoneId, zoneId));
    expect(alert?.status).toBe("open");
    expect(alert?.type).toBe("cooling_failure");
    expect(alert?.recoveredAt).toBeNull();
  });

  it("has no second effect on a repeated message (BR-17, R-3)", async () => {
    const { zoneId } = await seedZone();
    const messageId = crypto.randomUUID();
    await postReading({ messageId, zoneId, temperature: 15 });
    await postReading({ messageId, zoneId, temperature: 15 });

    const alerts = await db.select().from(zoneAlerts).where(eq(zoneAlerts.zoneId, zoneId));
    expect(alerts).toHaveLength(1);
    const audits = await db
      .select()
      .from(auditEntries)
      .where(and(eq(auditEntries.entityType, "zone"), eq(auditEntries.entityId, zoneId)));
    expect(audits).toHaveLength(1);
  });

  it("rejects the same message ID reused with different content (BR-17, R-3)", async () => {
    const { zoneId } = await seedZone();
    const messageId = crypto.randomUUID();
    await postReading({ messageId, zoneId, temperature: 15 });
    const { status } = await postReading({ messageId, zoneId, temperature: 5 });
    expect(status).toBe(409);
  });
});
