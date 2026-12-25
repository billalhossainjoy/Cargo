import { Hono } from "hono";
import { errorHandler } from "./errors/error-handler";
import type { Db } from "./lib/db";
import { alertsRoutes } from "./modules/alerts";
import { auditRoutes } from "./modules/audit";
import { bookingRoutes } from "./modules/booking";
import { eventsRoutes } from "./modules/events";
import { healthRoutes } from "./modules/health";
import { rescueRoutes } from "./modules/rescue";
import { trucksRoutes } from "./modules/trucks";

export function createApp(db: Db) {
  return new Hono()
    .onError(errorHandler)
    .basePath("/api")
    .route("/health", healthRoutes(db))
    .route("/events", eventsRoutes(db))
    .route("/", trucksRoutes(db))
    .route("/", bookingRoutes(db))
    .route("/", alertsRoutes(db))
    .route("/", rescueRoutes(db))
    .route("/", auditRoutes(db));
}

export type AppType = ReturnType<typeof createApp>;
