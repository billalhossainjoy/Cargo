import { z } from "zod";
import { zoneStatusSchema } from "./trucks";

// BR-18, BR-42: a zone's alert sub-state. null means no open alert.
export const zoneAlertTypeSchema = z.enum(["warning", "cooling_failure"]).nullable();
export type ZoneAlertType = z.infer<typeof zoneAlertTypeSchema>;

// BR-17: one reading per zone. The device's own clock is not trusted;
// readings are timed by server receipt.
export const ingestReadingRequestSchema = z.object({
  messageId: z.string().min(1),
  zoneId: z.string().min(1),
  temperature: z.number(),
});
export type IngestReadingRequest = z.infer<typeof ingestReadingRequestSchema>;

export const ingestReadingResponseSchema = z.object({
  zoneId: z.string(),
  inRange: z.boolean(),
  zoneStatus: zoneStatusSchema,
  alertType: zoneAlertTypeSchema,
  caseId: z.string().nullable(),
});
export type IngestReadingResponse = z.infer<typeof ingestReadingResponseSchema>;

// BR-17, BR-41: a breakdown event, by truck — decision 007 finds the
// truck's currently active trip and sets its status directly.
export const ingestBreakdownRequestSchema = z.object({
  messageId: z.string().min(1),
  truckId: z.string().min(1),
});
export type IngestBreakdownRequest = z.infer<typeof ingestBreakdownRequestSchema>;

export const ingestBreakdownResponseSchema = z.object({
  truckId: z.string(),
  tripId: z.string(),
  caseId: z.string(),
});
export type IngestBreakdownResponse = z.infer<typeof ingestBreakdownResponseSchema>;

// BR-20, BR-45, BR-50: a delay event, by trip. Never joins a case — shown
// against the affected bookings directly.
export const ingestDelayRequestSchema = z.object({
  messageId: z.string().min(1),
  tripId: z.string().min(1),
  predictedArrivalAt: z.coerce.date(),
});
export type IngestDelayRequest = z.infer<typeof ingestDelayRequestSchema>;

export const ingestDelayResponseSchema = z.object({
  tripId: z.string(),
  predictedArrivalAt: z.coerce.date(),
  atRiskBookingIds: z.array(z.string()),
});
export type IngestDelayResponse = z.infer<typeof ingestDelayResponseSchema>;

// BR-22: a case's alerts, no-signal warnings, and any broken-down trip,
// for the console's triage view (T30).
const zoneAlertStatusSchema = z.enum(["open", "cleared"]);

export const caseZoneAlertSchema = z.object({
  id: z.string(),
  zoneId: z.string(),
  type: z.enum(["warning", "cooling_failure"]),
  status: zoneAlertStatusSchema,
  openedAt: z.coerce.date(),
  clearedAt: z.coerce.date().nullable(),
  // BR-49, decision 009: for a cooling_failure row, whether its zone's most
  // recent reading was back in range — null for a warning row, which clears
  // itself (BR-42) rather than tracking this.
  recoveredAt: z.coerce.date().nullable(),
  spoilageDeadlineAt: z.coerce.date().nullable(),
});
export type CaseZoneAlert = z.infer<typeof caseZoneAlertSchema>;

export const caseNoSignalWarningSchema = z.object({
  id: z.string(),
  zoneId: z.string(),
  openedAt: z.coerce.date(),
  clearedAt: z.coerce.date().nullable(),
});
export type CaseNoSignalWarning = z.infer<typeof caseNoSignalWarningSchema>;

export const caseBrokenDownTripSchema = z.object({
  tripId: z.string(),
  brokenDownAt: z.coerce.date(),
});
export type CaseBrokenDownTrip = z.infer<typeof caseBrokenDownTripSchema>;

export const emergencyCaseStatusSchema = z.enum(["open", "closed"]);

export const emergencyCaseSchema = z.object({
  id: z.string(),
  truckId: z.string(),
  truckName: z.string(),
  status: emergencyCaseStatusSchema,
  openedAt: z.coerce.date(),
  closedAt: z.coerce.date().nullable(),
  closedBy: z.string().nullable(),
  closeReason: z.string().nullable(),
  zoneAlerts: z.array(caseZoneAlertSchema),
  noSignalWarnings: z.array(caseNoSignalWarningSchema),
  brokenDownTrip: caseBrokenDownTripSchema.nullable(),
  soonestSpoilageDeadlineAt: z.coerce.date().nullable(),
});
export type EmergencyCase = z.infer<typeof emergencyCaseSchema>;

export const emergencyCasesResponseSchema = z.array(emergencyCaseSchema);
export type EmergencyCasesResponse = z.infer<typeof emergencyCasesResponseSchema>;

// BR-47, BR-48: each dispatcher action (T31) takes a name from the seeded
// list (BR-37) and a written reason.
export const resolveBreakdownRequestSchema = z.object({
  dispatcherName: z.string().min(1),
  reason: z.string().min(1),
});
export type ResolveBreakdownRequest = z.infer<typeof resolveBreakdownRequestSchema>;

export const resolveBreakdownResponseSchema = z.object({
  caseId: z.string(),
  tripIds: z.array(z.string()),
});
export type ResolveBreakdownResponse = z.infer<typeof resolveBreakdownResponseSchema>;

export const closeCaseRequestSchema = z.object({
  dispatcherName: z.string().min(1),
  reason: z.string().min(1),
});
export type CloseCaseRequest = z.infer<typeof closeCaseRequestSchema>;

export const closeCaseResponseSchema = z.object({
  caseId: z.string(),
  status: emergencyCaseStatusSchema,
  closedAt: z.coerce.date(),
});
export type CloseCaseResponse = z.infer<typeof closeCaseResponseSchema>;
