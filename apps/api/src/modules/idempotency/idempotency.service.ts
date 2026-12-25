import { AppError } from "../../errors/app-error";
import type { Db, DbLike } from "../../lib/db";
import {
  findFreshIdempotencyKey,
  findIdempotencyKey,
  hashRequestContent,
  storeIdempotencyResult,
} from "./idempotency.repository";
import type { IdempotentResult } from "./idempotency.types";

/** Thrown to unwind the transaction when a concurrent duplicate request won the race to store this key. */
class IdempotencyRace extends Error {}

/**
 * Runs `effect` only if `key` has not already been used for the same
 * request content within the last 24 hours (BR-15, decision 002). A repeat
 * with the same content replays the original result, including a
 * rejection; a repeat with different content is an error.
 */
export async function withIdempotency(
  db: Db,
  key: string,
  requestContent: unknown,
  effect: (tx: DbLike) => Promise<IdempotentResult>,
): Promise<IdempotentResult> {
  const requestHash = hashRequestContent(requestContent);

  const existing = await findFreshIdempotencyKey(db, key);
  if (existing) {
    if (existing.requestHash !== requestHash) {
      throw new AppError(409, "Idempotency key already used with different request content");
    }
    return { status: existing.responseStatus, body: existing.responseBody };
  }

  try {
    return await db.transaction(async (tx) => {
      const result = await effect(tx);
      const stored = await storeIdempotencyResult(tx, key, requestHash, result);
      if (!stored) {
        throw new IdempotencyRace();
      }
      return result;
    });
  } catch (error) {
    if (!(error instanceof IdempotencyRace)) {
      throw error;
    }
    const winner = await findIdempotencyKey(db, key);
    if (winner && winner.requestHash === requestHash) {
      return { status: winner.responseStatus, body: winner.responseBody };
    }
    throw new AppError(409, "Idempotency key already used with different request content");
  }
}
