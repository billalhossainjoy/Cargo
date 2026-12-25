import { sql } from "drizzle-orm";
import type { DbLike } from "../../lib/db";
import { events } from "./events.schema";
import { EVENTS_CHANNEL, type NewEvent } from "./events.types";

/**
 * Inserts one event and notifies listeners. Call inside the same transaction
 * as the change it records — PostgreSQL defers NOTIFY delivery until commit,
 * so a rolled-back transaction never notifies anyone.
 */
export async function publishEvent(db: DbLike, event: NewEvent): Promise<void> {
  const [row] = await db.insert(events).values(event).returning({ sequence: events.sequence });
  if (!row) {
    throw new Error("Insert into events returned no row");
  }
  await db.execute(sql`select pg_notify(${EVENTS_CHANNEL}, ${row.sequence.toString()})`);
}
