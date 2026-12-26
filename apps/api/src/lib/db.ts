import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { logger } from "./logger";

export function createDb(connectionString: string) {
  // Decision 013: a surge waits for a free connection instead of failing (BR-16).
  const pool = new pg.Pool({ connectionString, connectionTimeoutMillis: 30_000 });
  // Without a listener, a dropped idle connection would crash the process.
  pool.on("error", (error) => logger.error("Idle database connection failed", error));
  return drizzle(pool);
}

export type Db = ReturnType<typeof createDb>;

/**
 * What a writer needs from either the pool or a transaction handle. A
 * transaction client has the same query-builder methods but not `$client`,
 * so this (not `Db`) is what a function takes when a caller may pass its
 * own transaction (as `db.transaction` callbacks do).
 */
export type DbLike = Pick<Db, "insert" | "update" | "select" | "delete" | "execute">;
