import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { loadEnv } from "./config/env";
import { createDb } from "./lib/db";
import { logger } from "./lib/logger";
import { sweepNoSignalWarnings } from "./modules/alerts";

const env = loadEnv();
const db = createDb(env.DATABASE_URL);
const app = createApp(db);

// BR-19, decision 008: no other event ever arrives to trigger this check —
// only a periodic sweep can notice a zone's silence.
const NO_SIGNAL_SWEEP_INTERVAL_MS = 5_000;
setInterval(() => {
  sweepNoSignalWarnings(db).catch((error) => logger.error("No-signal sweep failed", error));
}, NO_SIGNAL_SWEEP_INTERVAL_MS);

serve({ fetch: app.fetch, port: env.API_PORT }, ({ port }) => {
  logger.info(`API listening on port ${port}`);
});
