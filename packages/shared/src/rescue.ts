import { z } from "zod";

// BR-25, BR-52: one truck's leg of a plan. tripId is null for a standby
// candidate (BR-25(b)), which has none yet.
export const rescuePlanLegSchema = z.object({
  id: z.string(),
  truckId: z.string(),
  truckName: z.string(),
  tripId: z.string().nullable(),
  zoneId: z.string(),
  palletCount: z.number(),
  driveTimeMinutes: z.number(),
  deliversAt: z.coerce.date(),
  late: z.boolean(),
});
export type RescuePlanLeg = z.infer<typeof rescuePlanLegSchema>;

// BR-28, BR-30, BR-32: fullyCovered false marks a partial (best-effort)
// plan; reachMinutes is the plan's slowest leg (BR-30's first ranking
// criterion); late is true if any leg delivers after the cargo's original
// latestArrivalAt (BR-29).
export const rescuePlanSchema = z.object({
  id: z.string(),
  zoneAlertId: z.string(),
  generatedAt: z.coerce.date(),
  fullyCovered: z.boolean(),
  reachMinutes: z.number(),
  truckCount: z.number(),
  late: z.boolean(),
  legs: z.array(rescuePlanLegSchema),
});
export type RescuePlan = z.infer<typeof rescuePlanSchema>;

// BR-57 to BR-59: one explanation per zone alert's current rescue-plan
// result. outcome mirrors which of BR-58's three cases this is ("none" has
// no rescue plan row at all, BR-32). status is BR-40's pending/ready/
// unavailable; summary/reason are null until status is "ready".
export const rescuePlanExplanationSchema = z.object({
  outcome: z.enum(["full", "partial", "none"]),
  status: z.enum(["pending", "ready", "unavailable"]),
  summary: z.string().nullable(),
  reason: z.string().nullable(),
  generatedAt: z.coerce.date(),
});
export type RescuePlanExplanation = z.infer<typeof rescuePlanExplanationSchema>;

// GET /api/emergency-cases/:id/rescue-plans: one entry per open
// cooling_failure zone alert on the case (BR-51). plan is null when no
// candidate at all qualifies (BR-32: critical, with nothing to show yet).
// explanation is null only before the first sweep tick has attempted one
// for this zone alert yet (BR-57 to BR-59).
export const caseRescuePlanSchema = z.object({
  zoneAlertId: z.string(),
  zoneId: z.string(),
  critical: z.boolean(),
  plan: rescuePlanSchema.nullable(),
  explanation: rescuePlanExplanationSchema.nullable(),
});
export type CaseRescuePlan = z.infer<typeof caseRescuePlanSchema>;

export const rescuePlansResponseSchema = z.array(caseRescuePlanSchema);
export type RescuePlansResponse = z.infer<typeof rescuePlansResponseSchema>;
