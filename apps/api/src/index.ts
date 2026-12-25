import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { loadEnv } from "./config/env";
import { createDb } from "./lib/db";
import { logger } from "./lib/logger";
import { sweepNoSignalWarnings } from "./modules/alerts";
import { sweepExplanations, sweepRescuePlans } from "./modules/rescue";
import { RESCUE_SWEEP_INTERVAL_MS } from "./modules/rescue/rescue.config";

const env = loadEnv();
const db = createDb(env.DATABASE_URL);
const app = createApp(db);

// BR-19, decision 008: no other event ever arrives to trigger this check —
// only a periodic sweep can notice a zone's silence.
const NO_SIGNAL_SWEEP_INTERVAL_MS = 5_000;
setInterval(() => {
  sweepNoSignalWarnings(db).catch((error) => logger.error("No-signal sweep failed", error));
}, NO_SIGNAL_SWEEP_INTERVAL_MS);

// BR-51, BR-55, decision 010: the same sweep both generates a critical
// zone's first plan and recomputes a still-partial one as trucks change.
// Explanations follow the plans and never hold up a later plan tick (BR-40).
const aiConfig = { baseUrl: env.OLLAMA_BASE_URL, model: env.OLLAMA_MODEL };
setInterval(() => {
  sweepRescuePlans(db)
    .then((attempted) => sweepExplanations(db, attempted, aiConfig))
    .catch((error) => logger.error("Rescue-plan or explanation sweep failed", error));
}, RESCUE_SWEEP_INTERVAL_MS);

serve({ fetch: app.fetch, port: env.API_PORT }, ({ port }) => {
  logger.info(`API listening on port ${port}`);
});
