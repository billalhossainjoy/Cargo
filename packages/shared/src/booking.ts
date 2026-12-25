import { z } from "zod";

// BR-12: confirmed/cancelled are reached directly; in_transit/delivered
// follow the trip's own status (decision 006, Q-53).
export const bookingStatusSchema = z.enum(["confirmed", "in_transit", "delivered", "cancelled"]);
export type BookingStatus = z.infer<typeof bookingStatusSchema>;

// BR-8: a booking request's fields. One temperature class per booking,
// named rather than by id since there is no classes list endpoint; hubs by
// id, since GET /api/hubs already exposes those.
export const createBookingRequestSchema = z.object({
  customerName: z.string().min(1),
  temperatureClassName: z.string().min(1),
  palletCount: z.number().int().positive(),
  originHubId: z.string().min(1),
  destinationHubId: z.string().min(1),
  latestArrivalAt: z.coerce.date(),
  erpOrderReference: z.string().min(1),
});
export type CreateBookingRequest = z.infer<typeof createBookingRequestSchema>;

// BR-10: one row per trip a booking's pallets were allocated to.
export const riskStatusSchema = z.enum(["normal", "at_risk", "lost"]);
export type RiskStatus = z.infer<typeof riskStatusSchema>;

export const bookingAllocationSchema = z.object({
  id: z.string(),
  // BR-81
  riskStatus: riskStatusSchema,
  // BR-63: true once a rescue has moved this cargo.
  rescued: z.boolean(),
  tripId: z.string(),
  zoneId: z.string(),
  palletCount: z.number().int(),
});
export type BookingAllocation = z.infer<typeof bookingAllocationSchema>;

export const bookingSchema = z.object({
  id: z.string(),
  customerName: z.string(),
  temperatureClassName: z.string(),
  palletCount: z.number().int(),
  originHubId: z.string(),
  destinationHubId: z.string(),
  latestArrivalAt: z.coerce.date(),
  erpOrderReference: z.string(),
  status: bookingStatusSchema,
  // BR-81: the worst status among the allocations.
  riskStatus: riskStatusSchema,
  createdAt: z.coerce.date(),
  cancelledAt: z.coerce.date().nullable(),
  allocations: z.array(bookingAllocationSchema),
});
export type Booking = z.infer<typeof bookingSchema>;

export const bookingsResponseSchema = z.array(bookingSchema);
export type BookingsResponse = z.infer<typeof bookingsResponseSchema>;

// BR-11: a rejection is a decided result too — replayed by idempotency like
// a confirmation (BR-15).
export const bookingRejectionSchema = z.object({ error: z.string() });
export type BookingRejection = z.infer<typeof bookingRejectionSchema>;
