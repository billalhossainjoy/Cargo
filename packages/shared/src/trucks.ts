import { z } from "zod";

export const hubSchema = z.object({ id: z.string(), name: z.string() });
export type Hub = z.infer<typeof hubSchema>;

export const hubDriveTimeSchema = z.object({
  fromHubId: z.string(),
  toHubId: z.string(),
  minutes: z.number().int(),
});
export type HubDriveTime = z.infer<typeof hubDriveTimeSchema>;

export const hubsResponseSchema = z.object({
  hubs: z.array(hubSchema),
  driveTimes: z.array(hubDriveTimeSchema),
});
export type HubsResponse = z.infer<typeof hubsResponseSchema>;

// BR-37: the seeded list a dispatcher picks a name from.
export const dispatcherSchema = z.object({ id: z.string(), name: z.string() });
export type Dispatcher = z.infer<typeof dispatcherSchema>;

export const dispatchersResponseSchema = z.array(dispatcherSchema);
export type DispatchersResponse = z.infer<typeof dispatchersResponseSchema>;

// BR-5
export const zoneStatusSchema = z.enum(["ok", "failed"]);
export type ZoneStatus = z.infer<typeof zoneStatusSchema>;

export const tripStatusSchema = z.enum(["scheduled", "in_transit", "completed", "broken_down"]);
export type TripStatus = z.infer<typeof tripStatusSchema>;

export const truckZoneSchema = z.object({
  id: z.string(),
  temperatureClassId: z.string(),
  className: z.string(),
  slotCount: z.number().int(),
  status: zoneStatusSchema,
});
export type TruckZone = z.infer<typeof truckZoneSchema>;

export const truckSchema = z.object({
  id: z.string(),
  name: z.string(),
  standbyHubId: z.string().nullable(),
  zones: z.array(truckZoneSchema),
});
export type Truck = z.infer<typeof truckSchema>;

export const trucksResponseSchema = z.array(truckSchema);
export type TrucksResponse = z.infer<typeof trucksResponseSchema>;

// BR-4: free slots per trip/zone. Always equal to slotCount in phase 2,
// since no booking exists yet to reduce it (Q-50).
export const tripZoneSchema = z.object({
  id: z.string(),
  className: z.string(),
  slotCount: z.number().int(),
  freeSlots: z.number().int(),
  status: zoneStatusSchema,
});
export type TripZone = z.infer<typeof tripZoneSchema>;

export const tripSchema = z.object({
  id: z.string(),
  truckId: z.string(),
  truckName: z.string(),
  originHubId: z.string(),
  originHubName: z.string(),
  destinationHubId: z.string(),
  destinationHubName: z.string(),
  departsAt: z.coerce.date(),
  arrivesAt: z.coerce.date(),
  status: tripStatusSchema,
  zones: z.array(tripZoneSchema),
});
export type Trip = z.infer<typeof tripSchema>;

export const tripsResponseSchema = z.array(tripSchema);
export type TripsResponse = z.infer<typeof tripsResponseSchema>;

// Decision 006: the manual status-change action's request body.
export const setTripStatusRequestSchema = z.object({ status: tripStatusSchema });
export type SetTripStatusRequest = z.infer<typeof setTripStatusRequestSchema>;

export const setZoneStatusRequestSchema = z.object({ status: zoneStatusSchema });
export type SetZoneStatusRequest = z.infer<typeof setZoneStatusRequestSchema>;
