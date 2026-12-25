import {
  closeCaseRequestSchema,
  closeCaseResponseSchema,
  emergencyCasesResponseSchema,
  ingestBreakdownRequestSchema,
  ingestBreakdownResponseSchema,
  ingestDelayRequestSchema,
  ingestDelayResponseSchema,
  ingestReadingRequestSchema,
  ingestReadingResponseSchema,
  resolveBreakdownRequestSchema,
  resolveBreakdownResponseSchema,
} from "@cargo/shared";
import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import type { Db } from "../../lib/db";
import { listEmergencyCases } from "./alerts.repository";
import {
  closeCase,
  ingestBreakdown,
  ingestDelay,
  ingestReading,
  resolveBreakdown,
} from "./alerts.service";

export function alertsRoutes(db: Db) {
  return new Hono()
    .get("/emergency-cases", async (c) =>
      c.json(emergencyCasesResponseSchema.parse(await listEmergencyCases(db)), 200),
    )
    .post("/iot/readings", zValidator("json", ingestReadingRequestSchema), async (c) => {
      const result = await ingestReading(db, c.req.valid("json"));
      return c.json(ingestReadingResponseSchema.parse(result), 200);
    })
    .post("/iot/breakdowns", zValidator("json", ingestBreakdownRequestSchema), async (c) => {
      const result = await ingestBreakdown(db, c.req.valid("json"));
      return c.json(ingestBreakdownResponseSchema.parse(result), 200);
    })
    .post("/iot/delays", zValidator("json", ingestDelayRequestSchema), async (c) => {
      const result = await ingestDelay(db, c.req.valid("json"));
      return c.json(ingestDelayResponseSchema.parse(result), 200);
    })
    .post(
      "/emergency-cases/:id/resolve-breakdown",
      zValidator("json", resolveBreakdownRequestSchema),
      async (c) => {
        const result = await resolveBreakdown(db, c.req.param("id"), c.req.valid("json"));
        return c.json(resolveBreakdownResponseSchema.parse(result), 200);
      },
    )
    .post("/emergency-cases/:id/close", zValidator("json", closeCaseRequestSchema), async (c) => {
      const result = await closeCase(db, c.req.param("id"), c.req.valid("json"));
      return c.json(closeCaseResponseSchema.parse(result), 200);
    });
}
