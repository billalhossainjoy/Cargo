import { and, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { loadEnv } from "../../src/config/env";
import { createDb } from "../../src/lib/db";
import { emergencyCases, zoneAlerts } from "../../src/modules/alerts/alerts.schema";
import { auditEntries } from "../../src/modules/audit/audit.schema";
import { bookingAllocations, bookings } from "../../src/modules/booking/booking.schema";
import {
  findCaseRescuePlans,
  generateRescuePlan,
  maybeGenerateExplanation,
  sweepExplanations,
} from "../../src/modules/rescue";
import { rescuePlans } from "../../src/modules/rescue/rescue.schema";
import { rescuePlanExplanations } from "../../src/modules/rescue/rescue-explanation.schema";
import {
  hubDriveTimes,
  hubs,
  temperatureClasses,
  trips,
  trucks,
  zones,
} from "../../src/modules/trucks/trucks.schema";

vi.mock("../../src/modules/rescue/rescue-explanation.ollama", () => ({
  callOllamaExplanation: vi.fn(),
}));
const { callOllamaExplanation } = await import(
  "../../src/modules/rescue/rescue-explanation.ollama"
);
const mockedCallOllamaExplanation = vi.mocked(callOllamaExplanation);

const db = createDb(loadEnv().DATABASE_URL);
const AI_CONFIG = { baseUrl: "http://fake-ollama", model: "fake-model" };

afterAll(async () => {
  await db.$client.end();
});

beforeEach(() => {
  mockedCallOllamaExplanation.mockClear();
});

async function seedHub() {
  const [hub] = await db
    .insert(hubs)
    .values({ name: `hub-${crypto.randomUUID()}` })
    .returning();
  return hub?.id ?? "";
}

async function seedDriveTime(fromHubId: string, toHubId: string, minutes: number) {
  await db.insert(hubDriveTimes).values([
    { fromHubId, toHubId, minutes },
    { fromHubId: toHubId, toHubId: fromHubId, minutes },
  ]);
}

async function seedClass(spoilageLimitMinutes: number) {
  const [row] = await db
    .insert(temperatureClasses)
    .values({ name: `class-${crypto.randomUUID()}`, minTemp: 2, maxTemp: 8, spoilageLimitMinutes })
    .returning();
  return row?.id ?? "";
}

async function seedTruck(standbyHubId: string | null = null) {
  const [truck] = await db
    .insert(trucks)
    .values({ name: `truck-${crypto.randomUUID()}`, standbyHubId })
    .returning();
  return truck?.id ?? "";
}

async function seedZone(truckId: string, temperatureClassId: string, slotCount: number) {
  const [zone] = await db
    .insert(zones)
    .values({ truckId, temperatureClassId, slotCount })
    .returning();
  return zone?.id ?? "";
}

async function seedStranded(temperatureClassId: string, palletCount: number) {
  const originHubId = await seedHub();
  const destinationHubId = await seedHub();
  await seedDriveTime(originHubId, destinationHubId, 60);
  const truckId = await seedTruck();
  const departsAt = new Date(Date.now() - 30 * 60_000);
  const arrivesAt = new Date(departsAt.getTime() + 60 * 60_000);
  const [trip] = await db
    .insert(trips)
    .values({ truckId, originHubId, destinationHubId, departsAt, arrivesAt, status: "in_transit" })
    .returning();
  const tripId = trip?.id ?? "";
  const zoneId = await seedZone(truckId, temperatureClassId, 10);
  const [emergencyCase] = await db.insert(emergencyCases).values({ truckId }).returning();
  const [alert] = await db
    .insert(zoneAlerts)
    .values({ caseId: emergencyCase?.id ?? "", zoneId, type: "cooling_failure", status: "open" })
    .returning();
  const zoneAlertId = alert?.id ?? "";
  const [booking] = await db
    .insert(bookings)
    .values({
      customerName: `Customer ${crypto.randomUUID()}`,
      temperatureClassId,
      palletCount,
      originHubId,
      destinationHubId,
      latestArrivalAt: new Date(Date.now() + 1_000 * 60_000),
      erpOrderReference: `erp-${crypto.randomUUID()}`,
    })
    .returning();
  await db
    .insert(bookingAllocations)
    .values({ bookingId: booking?.id ?? "", tripId, zoneId, palletCount });
  return { originHubId, destinationHubId, truckId, tripId, zoneId, zoneAlertId };
}

async function seedQualifyingCandidate(
  originHubId: string,
  temperatureClassId: string,
  slotCount: number,
) {
  const standbyHubId = await seedHub();
  await seedDriveTime(standbyHubId, originHubId, 20);
  const truckId = await seedTruck(standbyHubId);
  await seedZone(truckId, temperatureClassId, slotCount);
  return truckId;
}

async function currentExplanation(zoneAlertId: string) {
  const [row] = await db
    .select()
    .from(rescuePlanExplanations)
    .where(
      and(
        eq(rescuePlanExplanations.zoneAlertId, zoneAlertId),
        eq(rescuePlanExplanations.status, "current"),
      ),
    );
  return row;
}

async function currentPlan(zoneAlertId: string) {
  const [plan] = await db
    .select()
    .from(rescuePlans)
    .where(and(eq(rescuePlans.zoneAlertId, zoneAlertId), eq(rescuePlans.status, "current")));
  return plan;
}

describe("maybeGenerateExplanation (T46-T48)", () => {
  it("stores a ready explanation and an ai_text audit entry for a full-plan outcome", async () => {
    const classId = await seedClass(500);
    const stranded = await seedStranded(classId, 3);
    await seedQualifyingCandidate(stranded.originHubId, classId, 10);
    await generateRescuePlan(db, stranded.zoneAlertId);
    const plan = await currentPlan(stranded.zoneAlertId);
    expect(plan?.fullyCovered).toBe(true);

    mockedCallOllamaExplanation.mockResolvedValueOnce({
      summary: "Full rescue plan ranks first.",
      reason: "It reaches the cargo soonest with one truck.",
    });

    await maybeGenerateExplanation(db, stranded.zoneAlertId, AI_CONFIG);

    const explanation = await currentExplanation(stranded.zoneAlertId);
    expect(explanation?.outcome).toBe("full");
    expect(explanation?.rescuePlanId).toBe(plan?.id);
    expect(explanation?.textStatus).toBe("ready");
    expect(explanation?.summary).toBe("Full rescue plan ranks first.");
    expect(explanation?.reason).toBe("It reaches the cargo soonest with one truck.");

    const [auditEntry] = await db
      .select()
      .from(auditEntries)
      .where(
        and(eq(auditEntries.entityId, stranded.zoneAlertId), eq(auditEntries.category, "ai_text")),
      );
    expect(auditEntry).toBeDefined();
    expect(auditEntry?.payload).toMatchObject({
      outcome: "full",
      summary: "Full rescue plan ranks first.",
      reason: "It reaches the cargo soonest with one truck.",
    });
  });

  it("marks the explanation unavailable when Ollama is down/times out/returns invalid output, leaving the rescue plan untouched", async () => {
    const classId = await seedClass(500);
    const stranded = await seedStranded(classId, 3);
    await seedQualifyingCandidate(stranded.originHubId, classId, 10);
    await generateRescuePlan(db, stranded.zoneAlertId);
    const planBefore = await currentPlan(stranded.zoneAlertId);

    mockedCallOllamaExplanation.mockResolvedValueOnce(null);

    await maybeGenerateExplanation(db, stranded.zoneAlertId, AI_CONFIG);

    const explanation = await currentExplanation(stranded.zoneAlertId);
    expect(explanation?.textStatus).toBe("unavailable");
    expect(explanation?.summary).toBeNull();
    expect(explanation?.reason).toBeNull();

    const planAfter = await currentPlan(stranded.zoneAlertId);
    expect(planAfter?.id).toBe(planBefore?.id);
    expect(planAfter?.fullyCovered).toBe(true);

    const [auditEntry] = await db
      .select()
      .from(auditEntries)
      .where(
        and(eq(auditEntries.entityId, stranded.zoneAlertId), eq(auditEntries.category, "ai_text")),
      );
    expect(auditEntry).toBeUndefined();
  });

  it("does not call Ollama again when the result is unchanged (BR-59)", async () => {
    const classId = await seedClass(500);
    const stranded = await seedStranded(classId, 3);
    await seedQualifyingCandidate(stranded.originHubId, classId, 10);
    await generateRescuePlan(db, stranded.zoneAlertId);

    mockedCallOllamaExplanation.mockResolvedValue({
      summary: "Full rescue plan ranks first.",
      reason: "It reaches the cargo soonest with one truck.",
    });

    await maybeGenerateExplanation(db, stranded.zoneAlertId, AI_CONFIG);
    expect(mockedCallOllamaExplanation).toHaveBeenCalledTimes(1);
    const first = await currentExplanation(stranded.zoneAlertId);

    // The sweep retries every tick; the outcome hasn't changed.
    await generateRescuePlan(db, stranded.zoneAlertId);
    await maybeGenerateExplanation(db, stranded.zoneAlertId, AI_CONFIG);

    expect(mockedCallOllamaExplanation).toHaveBeenCalledTimes(1);
    const second = await currentExplanation(stranded.zoneAlertId);
    expect(second?.id).toBe(first?.id);
  });

  it("regenerates and supersedes the old row when the outcome changes (truck count differs)", async () => {
    const classId = await seedClass(500);
    const stranded = await seedStranded(classId, 5);
    await seedQualifyingCandidate(stranded.originHubId, classId, 2); // covers only 2 of 5

    await generateRescuePlan(db, stranded.zoneAlertId);
    mockedCallOllamaExplanation.mockResolvedValueOnce({
      summary: "Partial rescue plan.",
      reason: "Only two pallets fit.",
    });
    await maybeGenerateExplanation(db, stranded.zoneAlertId, AI_CONFIG);
    const partialExplanation = await currentExplanation(stranded.zoneAlertId);
    expect(partialExplanation?.outcome).toBe("partial");
    expect(mockedCallOllamaExplanation).toHaveBeenCalledTimes(1);

    // A second qualifying truck now makes the plan fully covered.
    await seedQualifyingCandidate(stranded.originHubId, classId, 10);
    await generateRescuePlan(db, stranded.zoneAlertId);
    mockedCallOllamaExplanation.mockResolvedValueOnce({
      summary: "Full rescue plan.",
      reason: "Both trucks together cover all pallets.",
    });
    await maybeGenerateExplanation(db, stranded.zoneAlertId, AI_CONFIG);

    expect(mockedCallOllamaExplanation).toHaveBeenCalledTimes(2);
    const fullExplanation = await currentExplanation(stranded.zoneAlertId);
    expect(fullExplanation?.outcome).toBe("full");
    expect(fullExplanation?.id).not.toBe(partialExplanation?.id);

    const [supersededRow] = await db
      .select()
      .from(rescuePlanExplanations)
      .where(eq(rescuePlanExplanations.id, partialExplanation?.id ?? ""));
    expect(supersededRow?.status).toBe("superseded");
  });

  it("still attempts an explanation for the 'none' outcome (no rescue_plans row at all)", async () => {
    const classId = await seedClass(500);
    const stranded = await seedStranded(classId, 3);
    // No candidate truck seeded at all.
    await generateRescuePlan(db, stranded.zoneAlertId);
    expect(await currentPlan(stranded.zoneAlertId)).toBeUndefined();

    mockedCallOllamaExplanation.mockResolvedValueOnce({
      summary: "No feasible rescue plan.",
      reason:
        "No candidate truck fit within the spoilage window without delaying its own bookings.",
    });

    await maybeGenerateExplanation(db, stranded.zoneAlertId, AI_CONFIG);

    expect(mockedCallOllamaExplanation).toHaveBeenCalledTimes(1);
    const explanation = await currentExplanation(stranded.zoneAlertId);
    expect(explanation?.outcome).toBe("none");
    expect(explanation?.rescuePlanId).toBeNull();
    expect(explanation?.textStatus).toBe("ready");
  });
});

async function strandedTruckName(truckId: string) {
  const [row] = await db.select().from(trucks).where(eq(trucks.id, truckId));
  return row?.name ?? "";
}

describe("sweepExplanations", () => {
  const text = { summary: "Summary.", reason: "Reason." };

  it("retries a full plan's explanation left pending by a restart", async () => {
    const classId = await seedClass(500);
    const stranded = await seedStranded(classId, 3);
    await seedQualifyingCandidate(stranded.originHubId, classId, 10);
    await generateRescuePlan(db, stranded.zoneAlertId);
    mockedCallOllamaExplanation.mockResolvedValue(text);
    await maybeGenerateExplanation(db, stranded.zoneAlertId, AI_CONFIG);
    await db
      .update(rescuePlanExplanations)
      .set({ textStatus: "pending", summary: null, reason: null })
      .where(eq(rescuePlanExplanations.zoneAlertId, stranded.zoneAlertId));

    // The plan sweep no longer visits a fully covered alert.
    await sweepExplanations(db, [], AI_CONFIG);

    const explanation = await currentExplanation(stranded.zoneAlertId);
    expect(explanation?.textStatus).toBe("ready");
  });

  it("does not restart a call that is still in flight", async () => {
    const classId = await seedClass(500);
    const stranded = await seedStranded(classId, 3);
    await generateRescuePlan(db, stranded.zoneAlertId);
    const name = await strandedTruckName(stranded.truckId);
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let calls = 0;
    mockedCallOllamaExplanation.mockImplementation(async (prompt) => {
      if (prompt.includes(name)) {
        calls += 1;
        await held;
      }
      return text;
    });

    const first = sweepExplanations(db, [stranded.zoneAlertId], AI_CONFIG);
    await vi.waitFor(() => expect(calls).toBe(1), { timeout: 10_000 });
    await sweepExplanations(db, [stranded.zoneAlertId], AI_CONFIG);
    release();
    await first;

    expect(calls).toBe(1);
    expect((await currentExplanation(stranded.zoneAlertId))?.textStatus).toBe("ready");
  });
});

describe("explanations when the plan changes (BR-58, BR-59)", () => {
  it("asks a partial plan's shortfall, and never shows or stores it once the plan changes", async () => {
    const classId = await seedClass(500);
    const stranded = await seedStranded(classId, 5);
    await seedQualifyingCandidate(stranded.originHubId, classId, 2);
    await generateRescuePlan(db, stranded.zoneAlertId);
    const [alert] = await db
      .select()
      .from(zoneAlerts)
      .where(eq(zoneAlerts.id, stranded.zoneAlertId));
    const shown = async () => (await findCaseRescuePlans(db, alert?.caseId ?? ""))[0]?.explanation;

    mockedCallOllamaExplanation.mockImplementationOnce(async (prompt) => {
      expect(prompt).toContain("covers only 2 of the 5 stranded pallet(s)");
      return { summary: "Partial.", reason: "Shortfall." };
    });
    await maybeGenerateExplanation(db, stranded.zoneAlertId, AI_CONFIG);
    expect((await shown())?.summary).toBe("Partial.");

    await seedQualifyingCandidate(stranded.originHubId, classId, 10);
    await generateRescuePlan(db, stranded.zoneAlertId);
    expect(await shown()).toBeNull();

    // The plan changes again while the model is still answering.
    mockedCallOllamaExplanation.mockImplementationOnce(async () => {
      await db
        .update(rescuePlans)
        .set({ late: true })
        .where(
          and(eq(rescuePlans.zoneAlertId, stranded.zoneAlertId), eq(rescuePlans.status, "current")),
        );
      return { summary: "Stale.", reason: "Stale." };
    });
    await maybeGenerateExplanation(db, stranded.zoneAlertId, AI_CONFIG);
    const row = await currentExplanation(stranded.zoneAlertId);
    expect(row?.textStatus).toBe("pending");
    expect(row?.summary).toBeNull();
  });
});
