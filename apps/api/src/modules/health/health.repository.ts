import { sql } from "drizzle-orm";
import type { Db } from "../../lib/db";
import { logger } from "../../lib/logger";

export async function isDatabaseUp(db: Db): Promise<boolean> {
  try {
    await db.execute(sql`select 1`);
    return true;
  } catch (error) {
    logger.error("Database health check failed", error);
    return false;
  }
}
