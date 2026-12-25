import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { loadEnv } from "../../src/config/env";
import { createDb } from "../../src/lib/db";
import { publishEvent } from "../../src/modules/events";
import { events } from "../../src/modules/events/events.schema";

const db = createDb(loadEnv().DATABASE_URL);

afterAll(async () => {
  await db.$client.end();
});

describe("events", () => {
  it("records an event with an increasing sequence", async () => {
    const entityId = crypto.randomUUID();

    await publishEvent(db, { entityType: "zone", entityId, payload: { status: "failed" } });
    await publishEvent(db, { entityType: "zone", entityId, payload: { status: "ok" } });

    const rows = await db
      .select()
      .from(events)
      .where(sql`${events.entityId} = ${entityId}`)
      .orderBy(events.sequence);

    expect(rows).toHaveLength(2);
    expect(rows[0]?.payload).toEqual({ status: "failed" });
    expect(rows[1]?.payload).toEqual({ status: "ok" });
    expect(rows[1]?.sequence).toBeGreaterThan(rows[0]?.sequence ?? 0n);
  });

  it("notifies listeners on commit", async () => {
    const client = await db.$client.connect();
    try {
      await client.query("listen events");
      const notified = new Promise<string>((resolve) => {
        client.once("notification", (message) => resolve(message.payload ?? ""));
      });

      await publishEvent(db, {
        entityType: "trip",
        entityId: crypto.randomUUID(),
        payload: { status: "in_transit" },
      });

      const payload = await notified;
      expect(Number(payload)).toBeGreaterThan(0);
    } finally {
      client.release();
    }
  });
});
