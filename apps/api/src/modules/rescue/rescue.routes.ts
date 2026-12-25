import { rescuePlansResponseSchema } from "@cargo/shared";
import { Hono } from "hono";
import type { Db } from "../../lib/db";
import { findCaseRescuePlans } from "./rescue.repository";

export function rescueRoutes(db: Db) {
  return new Hono().get("/emergency-cases/:id/rescue-plans", async (c) =>
    c.json(rescuePlansResponseSchema.parse(await findCaseRescuePlans(db, c.req.param("id"))), 200),
  );
}
