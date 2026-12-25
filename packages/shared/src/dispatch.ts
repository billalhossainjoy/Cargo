import { z } from "zod";
import { riskStatusSchema } from "./booking";

// BR-34, BR-37: every decision names a seeded dispatcher and the plan version seen.
const decisionBase = {
  dispatcherName: z.string().min(1),
  version: z.number().int().min(0),
};

// BR-67: a standard approval needs no reason.
export const approveRescueRequestSchema = z.object(decisionBase);
export type ApproveRescueRequest = z.infer<typeof approveRescueRequestSchema>;

export const rejectRescueRequestSchema = z.object({
  ...decisionBase,
  reason: z.string().trim().min(1),
});
export type RejectRescueRequest = z.infer<typeof rejectRescueRequestSchema>;

// BR-70: trucks and pallet quantities. tripId null means a standby truck;
// the zone identifies the truck. A reason is needed to break the spoilage limit (BR-68).
export const overrideRescueRequestSchema = z.object({
  ...decisionBase,
  reason: z.string().trim().min(1).optional(),
  legs: z
    .array(
      z.object({
        tripId: z.uuid().nullable(),
        zoneId: z.uuid(),
        palletCount: z.number().int().positive(),
      }),
    )
    .min(1),
});
export type OverrideRescueRequest = z.infer<typeof overrideRescueRequestSchema>;

export const decisionActionSchema = z.enum(["approve", "reject", "override"]);

export const decisionSummarySchema = z.object({
  dispatcherName: z.string(),
  action: decisionActionSchema,
  decidedAt: z.coerce.date(),
});
export type DecisionSummary = z.infer<typeof decisionSummarySchema>;

// BR-36: the answer to the dispatcher who decided second.
export const decisionConflictSchema = z.object({
  error: z.string(),
  winner: decisionSummarySchema,
});
export type DecisionConflict = z.infer<typeof decisionConflictSchema>;

export const overrideCandidateSchema = z.object({
  tripId: z.string().nullable(),
  zoneId: z.string(),
  truckName: z.string(),
  freeSlots: z.number().int(),
});
export type OverrideCandidate = z.infer<typeof overrideCandidateSchema>;
export const overrideCandidatesResponseSchema = z.array(overrideCandidateSchema);

// BR-77
export const confirmTransferRequestSchema = z.object({ dispatcherName: z.string().min(1) });
export type ConfirmTransferRequest = z.infer<typeof confirmTransferRequestSchema>;

// BR-72, BR-73
export const setRiskStatusRequestSchema = z.object({
  dispatcherName: z.string().min(1),
  riskStatus: riskStatusSchema,
  reason: z.string().trim().min(1),
});
export type SetRiskStatusRequest = z.infer<typeof setRiskStatusRequestSchema>;

// BR-75
export const dispatcherConflictSchema = z.object({
  id: z.string(),
  zoneAlertId: z.string(),
  truckName: z.string(),
  action: decisionActionSchema,
  dispatcherName: z.string(),
  conflictReason: z.string(),
  decidedAt: z.coerce.date(),
});
export type DispatcherConflict = z.infer<typeof dispatcherConflictSchema>;
export const dispatcherConflictsResponseSchema = z.array(dispatcherConflictSchema);

// BR-38, BR-76
export const auditCategorySchema = z.enum([
  "booking",
  "rejection",
  "alert",
  "fault",
  "rescue_plan",
  "ai_text",
  "decision",
  "losing_attempt",
]);
export type AuditCategoryName = z.infer<typeof auditCategorySchema>;

export const auditQuerySchema = z.object({
  category: auditCategorySchema.optional(),
  caseId: z.uuid().optional(),
});
export type AuditQuery = z.infer<typeof auditQuerySchema>;

export const auditEntrySchema = z.object({
  id: z.string(),
  occurredAt: z.coerce.date(),
  category: auditCategorySchema,
  entityType: z.string(),
  entityId: z.string(),
  caseId: z.string().nullable(),
  summary: z.string(),
  payload: z.unknown(),
  actor: z.string().nullable(),
});
export type AuditEntry = z.infer<typeof auditEntrySchema>;
export const auditEntriesResponseSchema = z.array(auditEntrySchema);
