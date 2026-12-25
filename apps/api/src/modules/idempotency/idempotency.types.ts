/** A result to store under an idempotency key and replay verbatim on retry. */
export interface IdempotentResult {
  status: number;
  body: unknown;
}

/** Hours an idempotency key keeps matching a retried request (BR-15). */
export const IDEMPOTENCY_KEY_HOURS = 24;
