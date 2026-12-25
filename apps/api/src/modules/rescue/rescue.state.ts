import { eq, sql } from "drizzle-orm";
import type { DbLike } from "../../lib/db";
import { rescueStates } from "./rescue-decision.schema";

export async function findRescueState(tx: DbLike, zoneAlertId: string) {
  const [row] = await tx
    .select()
    .from(rescueStates)
    .where(eq(rescueStates.zoneAlertId, zoneAlertId));
  return { version: row?.version ?? 0, resultKey: row?.resultKey ?? null };
}

/** Records the current result and bumps the version (BR-66). Call under {@link lockRescue}. */
export async function bumpRescueVersion(
  tx: DbLike,
  zoneAlertId: string,
  resultKey: string | null,
): Promise<void> {
  await tx
    .insert(rescueStates)
    .values({ zoneAlertId, version: 1, resultKey })
    .onConflictDoUpdate({
      target: rescueStates.zoneAlertId,
      set: { version: sql`${rescueStates.version} + 1`, resultKey },
    });
}
