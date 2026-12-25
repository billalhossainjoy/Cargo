import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import type { Db } from "../../lib/db";
import { events } from "./events.schema";
import { EVENTS_CHANNEL } from "./events.types";

function parseLastEventId(header: string | undefined): bigint | null {
  if (!header) {
    return null;
  }
  try {
    const value = BigInt(header);
    return value >= 0n ? value : null;
  } catch {
    return null;
  }
}

async function currentSequence(db: Db): Promise<bigint> {
  const [row] = await db
    .select({ max: sql<string>`coalesce(max(${events.sequence}), 0)` })
    .from(events);
  return BigInt(row?.max ?? 0);
}

export function eventsRoutes(db: Db) {
  return new Hono().get("/", (c) => {
    const reconnectFrom = parseLastEventId(c.req.header("Last-Event-ID"));

    return streamSSE(c, async (stream) => {
      // Registered before any `await`, so a client that disconnects
      // immediately can never abort before this is listening for it —
      // StreamingApi.onAbort() never calls a listener added after abort()
      // already ran, which would otherwise leak the connection below.
      let aborted = stream.aborted;
      const whenAborted = new Promise<void>((resolve) => {
        stream.onAbort(() => {
          aborted = true;
          resolve();
        });
      });

      let lastSent = reconnectFrom ?? (await currentSequence(db));

      const flush = async () => {
        const rows = await db
          .select()
          .from(events)
          .where(sql`${events.sequence} > ${lastSent}`)
          .orderBy(events.sequence);
        for (const row of rows) {
          if (aborted) {
            return;
          }
          await stream.writeSSE({
            id: row.sequence.toString(),
            event: row.entityType,
            data: JSON.stringify({ entityId: row.entityId, payload: row.payload }),
          });
          lastSent = row.sequence;
        }
      };

      // Replays missed events on reconnect (decision 003); on a fresh
      // connect, lastSent already equals the latest sequence, so this
      // sends nothing until the next event arrives.
      await flush();
      if (aborted) {
        return;
      }

      // LISTEN is per-connection, so a client is held for the stream's
      // whole life instead of going through the pool per query.
      const listener = await db.$client.connect();
      const onNotification = (message: { channel: string }) => {
        if (message.channel === EVENTS_CHANNEL) {
          void flush();
        }
      };
      try {
        if (aborted) {
          return;
        }
        listener.on("notification", onNotification);
        await listener.query(`LISTEN ${EVENTS_CHANNEL}`);
        // A commit between the initial flush and LISTEN taking effect
        // would otherwise be missed.
        await flush();

        await whenAborted;
      } finally {
        listener.removeListener("notification", onNotification);
        await listener.query(`UNLISTEN ${EVENTS_CHANNEL}`).catch(() => {});
        listener.release();
      }
    });
  });
}
