import { eq } from "drizzle-orm";
import { AppError } from "../../errors/app-error";
import type { DbLike } from "../../lib/db";
import { hashRequestContent } from "../idempotency";
import { iotMessages } from "./alerts.schema";

/** The three kinds of IoT message this phase ingests (BR-17, BR-20, BR-50). */
export type IotMessageType = "reading" | "breakdown" | "delay";

/** Exactly one of these identifies the message's target, matching its type (BR-17). */
export interface IotMessageTarget {
  zoneId?: string;
  truckId?: string;
  tripId?: string;
}

/**
 * Records a message as processed before any effect runs (BR-17, BR-50,
 * R-3). Call this first, inside the same transaction as the effect it
 * guards: a genuinely new message ID proceeds (`isDuplicate: false`); the
 * same ID with the same content is skipped (`isDuplicate: true`, run no
 * effect); the same ID with different content is an error.
 *
 * Unlike booking's idempotency keys (decision 002), there is no response to
 * replay and no 24-hour expiry — a message ID is never legitimately reused,
 * so `onConflictDoNothing` on its unique constraint is enough to make this
 * race-safe under concurrent retries, with no retry dance needed.
 */
export async function recordIotMessage(
  tx: DbLike,
  messageId: string,
  messageType: IotMessageType,
  target: IotMessageTarget,
  payload: unknown,
): Promise<{ isDuplicate: boolean }> {
  const payloadHash = hashRequestContent(payload);
  const [inserted] = await tx
    .insert(iotMessages)
    .values({ messageId, messageType, payloadHash, ...target })
    .onConflictDoNothing({ target: iotMessages.messageId })
    .returning();
  if (inserted) {
    return { isDuplicate: false };
  }

  const [existing] = await tx
    .select()
    .from(iotMessages)
    .where(eq(iotMessages.messageId, messageId));
  if (!existing || existing.payloadHash !== payloadHash) {
    throw new AppError(409, "Message ID already used with different content");
  }
  return { isDuplicate: true };
}
