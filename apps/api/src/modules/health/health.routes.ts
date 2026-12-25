import type { HealthResponse } from "@cargo/shared";
import { Hono } from "hono";
import type { Db } from "../../lib/db";
import { isDatabaseUp } from "./health.repository";

export function healthRoutes(db: Db) {
  return new Hono().get("/", async (c) => {
    if (await isDatabaseUp(db)) {
      return c.json({ status: "ok", database: "up" } satisfies HealthResponse, 200);
    }
    return c.json({ status: "error", database: "down" } satisfies HealthResponse, 503);
  });
}
