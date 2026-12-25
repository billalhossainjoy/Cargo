import { desc } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { loadEnv } from "../../src/config/env";
import { createDb } from "../../src/lib/db";
import { publishEvent } from "../../src/modules/events";
import { events } from "../../src/modules/events/events.schema";

const db = createDb(loadEnv().DATABASE_URL);

afterAll(async () => {
  await db.$client.end();
});

async function readUntil(reader: ReadableStreamDefaultReader<Uint8Array>, needle: string) {
  const decoder = new TextDecoder();
  let text = "";
  const deadline = Date.now() + 5000;
  while (!text.includes(needle)) {
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for ${JSON.stringify(needle)}. Got: ${text}`);
    }
    const { value, done } = await reader.read();
    if (done) {
      throw new Error(`Stream closed before ${JSON.stringify(needle)}. Got: ${text}`);
    }
    text += decoder.decode(value);
  }
  return text;
}

async function latestSequence(): Promise<bigint> {
  const [row] = await db.select().from(events).orderBy(desc(events.sequence)).limit(1);
  return row?.sequence ?? 0n;
}

describe("GET /api/events", () => {
  it("streams a newly published event live", async () => {
    const response = await createApp(db).request("/api/events");
    expect(response.status).toBe(200);
    const reader = response.body?.getReader();
    if (!reader) throw new Error("No response body");

    await new Promise((resolve) => setTimeout(resolve, 100));
    const entityId = crypto.randomUUID();
    await publishEvent(db, { entityType: "trip", entityId, payload: { status: "in_transit" } });

    const text = await readUntil(reader, entityId);
    expect(text).toContain("event: trip");
    await reader.cancel();
  });

  it("replays events missed before a reconnect, in order", async () => {
    const baseline = await latestSequence();
    const first = crypto.randomUUID();
    const second = crypto.randomUUID();
    await publishEvent(db, { entityType: "zone", entityId: first, payload: { status: "failed" } });
    await publishEvent(db, { entityType: "zone", entityId: second, payload: { status: "ok" } });

    const response = await createApp(db).request("/api/events", {
      headers: { "Last-Event-ID": baseline.toString() },
    });
    const reader = response.body?.getReader();
    if (!reader) throw new Error("No response body");

    const text = await readUntil(reader, second);
    expect(text.indexOf(first)).toBeLessThan(text.indexOf(second));
    await reader.cancel();
  });

  it("does not replay history on a fresh connect", async () => {
    const entityId = crypto.randomUUID();
    await publishEvent(db, { entityType: "zone", entityId, payload: { status: "failed" } });

    const response = await createApp(db).request("/api/events");
    const reader = response.body?.getReader();
    if (!reader) throw new Error("No response body");

    const fresh = crypto.randomUUID();
    await new Promise((resolve) => setTimeout(resolve, 100));
    await publishEvent(db, { entityType: "zone", entityId: fresh, payload: { status: "ok" } });

    const text = await readUntil(reader, fresh);
    expect(text).not.toContain(entityId);
    await reader.cancel();
  });
});
