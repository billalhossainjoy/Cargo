import { loadEnv } from "../config/env";
import { logger } from "./logger";
import { runMigrations } from "./migrations";

await runMigrations(loadEnv().DATABASE_URL);
logger.info("Migrations applied");
