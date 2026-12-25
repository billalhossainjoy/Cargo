import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { loadEnv } from "../../src/config/env";
import { createDb } from "../../src/lib/db";
import { recordAuditEntry } from "../../src/modules/audit";
import { auditEntries } from "../../src/modules/audit/audit.schema";

const db = createDb(loadEnv().DATABASE_URL);

afterAll(async () => {
  await db.$client.end();
});

describe("audit_entries", () => {
  it("records an entry", async () => {
    const entityId = crypto.randomUUID();
    await recordAuditEntry(db, {
      category: "fault",
      entityType: "zone",
      entityId,
      summary: "test entry",
      payload: { note: "test" },
    });

    const rows = await db
      .select()
      .from(auditEntries)
      .where(sql`${auditEntries.entityId} = ${entityId}`);

    expect(rows).toHaveLength(1);
    expect(rows[0]?.summary).toBe("test entry");
  });

  it("rejects an update", async () => {
    await expect(
      db.execute(sql`update audit_entries set summary = 'changed'`),
    ).rejects.toMatchObject({ cause: { message: expect.stringMatching(/append-only/) } });
  });

  it("rejects a delete", async () => {
    await expect(db.execute(sql`delete from audit_entries`)).rejects.toMatchObject({
      cause: { message: expect.stringMatching(/append-only/) },
    });
  });
});
