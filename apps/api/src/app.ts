import { Hono } from "hono";
import { errorHandler } from "./errors/error-handler";
import type { Db } from "./lib/db";
import { healthRoutes } from "./modules/health";

export function createApp(db: Db) {
  return new Hono().onError(errorHandler).basePath("/api").route("/health", healthRoutes(db));
}

export type AppType = ReturnType<typeof createApp>;
