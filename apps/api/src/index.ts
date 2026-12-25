import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { loadEnv } from "./config/env";
import { createDb } from "./lib/db";
import { logger } from "./lib/logger";

const env = loadEnv();
const app = createApp(createDb(env.DATABASE_URL));

serve({ fetch: app.fetch, port: env.API_PORT }, ({ port }) => {
  logger.info(`API listening on port ${port}`);
});
