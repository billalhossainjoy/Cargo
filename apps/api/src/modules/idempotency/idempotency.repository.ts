import { createHash } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { DbLike } from "../../lib/db";
import { idempotencyKeys } from "./idempotency.schema";
import { IDEMPOTENCY_KEY_HOURS } from "./idempotency.types";

/** A stable hash of a request's content, to detect the same key reused with different content (BR-15). */
export function hashRequestContent(content: unknown): string {
  return createHash("sha256").update(JSON.stringify(content)).digest("hex");
}

export interface IdempotencyKeyRow {
  key: string;
  requestHash: string;
  responseStatus: number;
  responseBody: unknown;
  createdAt: Date;
}

/** The row for `key`, or undefined if there is none or it is older than 24 hours (BR-15). */
export async function findFreshIdempotencyKey(
  db: DbLike,
  key: string,
): Promise<IdempotencyKeyRow | undefined> {
  const [row] = await db
    .select()
    .from(idempotencyKeys)
    .where(
      sql`${idempotencyKeys.key} = ${key} and ${idempotencyKeys.createdAt} > now() - (${IDEMPOTENCY_KEY_HOURS} * interval '1 hour')`,
    );
  return row;
}

/**
 * Stores the result under `key`, in the same transaction as the effect it
 * records (decision 002). Overwrites a row for the same key only if that
 * row is now older than 24 hours; otherwise (a concurrent duplicate request
 * that beat this one to the insert) returns undefined — the caller must
 * then roll back and replay the winner's stored result instead.
 */
export async function storeIdempotencyResult(
  db: DbLike,
  key: string,
  requestHash: string,
  result: { status: number; body: unknown },
): Promise<IdempotencyKeyRow | undefined> {
  const [row] = await db
    .insert(idempotencyKeys)
    .values({
      key,
      requestHash,
      responseStatus: result.status,
      responseBody: result.body as object,
    })
    .onConflictDoUpdate({
      target: idempotencyKeys.key,
      set: {
        requestHash,
        responseStatus: result.status,
        responseBody: result.body as object,
        createdAt: sql`now()`,
      },
      where: sql`${idempotencyKeys.createdAt} <= now() - (${IDEMPOTENCY_KEY_HOURS} * interval '1 hour')`,
    })
    .returning();
  return row;
}

export async function findIdempotencyKey(
  db: DbLike,
  key: string,
): Promise<IdempotencyKeyRow | undefined> {
  const [row] = await db.select().from(idempotencyKeys).where(eq(idempotencyKeys.key, key));
  return row;
}
