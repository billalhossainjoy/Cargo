import {
  approveRescueRequestSchema,
  confirmTransferRequestSchema,
  dispatcherConflictsResponseSchema,
  overrideCandidatesResponseSchema,
  overrideRescueRequestSchema,
  rejectRescueRequestSchema,
  rescuePlansResponseSchema,
  setRiskStatusRequestSchema,
} from "@cargo/shared";
import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import type { Db } from "../../lib/db";
import { findCaseRescuePlans } from "./rescue.repository";
import { listConflicts, listOverrideCandidates } from "./rescue-decision.repository";
import { decideRescue } from "./rescue-decision.service";
import { setRiskStatus } from "./rescue-risk.service";
import { confirmTransfer } from "./rescue-transfer.service";

const idParam = zValidator("param", z.object({ id: z.uuid() }));

export function rescueRoutes(db: Db) {
  return new Hono()
    .get("/emergency-cases/:id/rescue-plans", async (c) =>
      c.json(
        rescuePlansResponseSchema.parse(await findCaseRescuePlans(db, c.req.param("id"))),
        200,
      ),
    )
    .post(
      "/zone-alerts/:id/approve",
      idParam,
      zValidator("json", approveRescueRequestSchema),
      async (c) => {
        const result = await decideRescue(db, c.req.valid("param").id, {
          action: "approve",
          ...c.req.valid("json"),
        });
        return "conflict" in result ? c.json(result.conflict, 409) : c.json(result, 200);
      },
    )
    .post(
      "/zone-alerts/:id/reject",
      idParam,
      zValidator("json", rejectRescueRequestSchema),
      async (c) => {
        const result = await decideRescue(db, c.req.valid("param").id, {
          action: "reject",
          ...c.req.valid("json"),
        });
        return "conflict" in result ? c.json(result.conflict, 409) : c.json(result, 200);
      },
    )
    .post(
      "/zone-alerts/:id/override",
      idParam,
      zValidator("json", overrideRescueRequestSchema),
      async (c) => {
        const result = await decideRescue(db, c.req.valid("param").id, {
          action: "override",
          ...c.req.valid("json"),
        });
        return "conflict" in result ? c.json(result.conflict, 409) : c.json(result, 200);
      },
    )
    .get("/zone-alerts/:id/override-candidates", idParam, async (c) =>
      c.json(
        overrideCandidatesResponseSchema.parse(
          await listOverrideCandidates(db, c.req.valid("param").id),
        ),
        200,
      ),
    )
    .post(
      "/rescue-legs/:id/confirm-transfer",
      idParam,
      zValidator("json", confirmTransferRequestSchema),
      async (c) =>
        c.json(await confirmTransfer(db, c.req.valid("param").id, c.req.valid("json")), 200),
    )
    .post(
      "/booking-allocations/:id/risk-status",
      idParam,
      zValidator("json", setRiskStatusRequestSchema),
      async (c) =>
        c.json(await setRiskStatus(db, c.req.valid("param").id, c.req.valid("json")), 200),
    )
    .get("/dispatcher-conflicts", async (c) =>
      c.json(dispatcherConflictsResponseSchema.parse(await listConflicts(db)), 200),
    );
}
