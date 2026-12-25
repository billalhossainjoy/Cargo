import { Hono } from "hono";
import { errorHandler } from "./errors/error-handler";
import type { Db } from "./lib/db";
import { bookingRoutes } from "./modules/booking";
import { eventsRoutes } from "./modules/events";
import { healthRoutes } from "./modules/health";
import { trucksRoutes } from "./modules/trucks";

export function createApp(db: Db) {
  return new Hono()
    .onError(errorHandler)
    .basePath("/api")
    .route("/health", healthRoutes(db))
    .route("/events", eventsRoutes(db))
    .route("/", trucksRoutes(db))
    .route("/", bookingRoutes(db));
}

export type AppType = ReturnType<typeof createApp>;
