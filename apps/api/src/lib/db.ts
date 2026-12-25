import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { logger } from "./logger";

export function createDb(connectionString: string) {
  const pool = new pg.Pool({ connectionString, connectionTimeoutMillis: 2000 });
  // Without a listener, a dropped idle connection would crash the process.
  pool.on("error", (error) => logger.error("Idle database connection failed", error));
  return drizzle(pool);
}

export type Db = ReturnType<typeof createDb>;
