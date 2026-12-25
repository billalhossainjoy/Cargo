import { auditEntriesResponseSchema, auditQuerySchema } from "@cargo/shared";
import { zValidator } from "@hono/zod-validator";
import { and, desc, eq } from "drizzle-orm";
import { Hono } from "hono";
import type { Db } from "../../lib/db";
import { auditEntries } from "./audit.schema";

/** BR-76: every audit entry, newest first, optionally by case and category. */
export function auditRoutes(db: Db) {
  return new Hono().get("/audit-entries", zValidator("query", auditQuerySchema), async (c) => {
    const { caseId, category } = c.req.valid("query");
    const rows = await db
      .select()
      .from(auditEntries)
      .where(
        and(
          caseId ? eq(auditEntries.caseId, caseId) : undefined,
          category ? eq(auditEntries.category, category) : undefined,
        ),
      )
      .orderBy(desc(auditEntries.occurredAt));
    return c.json(auditEntriesResponseSchema.parse(rows), 200);
  });
}
