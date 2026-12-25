import {
  hubsResponseSchema,
  setTripStatusRequestSchema,
  setZoneStatusRequestSchema,
  tripsResponseSchema,
  trucksResponseSchema,
} from "@cargo/shared";
import { Hono } from "hono";
import { AppError } from "../../errors/app-error";
import type { Db } from "../../lib/db";
import { listHubs, listTrips, listTrucks } from "./trucks.repository";
import { setTripStatus, setZoneStatus } from "./trucks.service";

export function trucksRoutes(db: Db) {
  return new Hono()
    .get("/hubs", async (c) => c.json(hubsResponseSchema.parse(await listHubs(db))))
    .get("/trucks", async (c) => c.json(trucksResponseSchema.parse(await listTrucks(db))))
    .get("/trips", async (c) => c.json(tripsResponseSchema.parse(await listTrips(db))))
    .patch("/trips/:id/status", async (c) => {
      const body = setTripStatusRequestSchema.safeParse(await c.req.json().catch(() => null));
      if (!body.success) {
        throw new AppError(400, "Invalid request body");
      }
      const trip = await setTripStatus(db, c.req.param("id"), body.data.status);
      if (!trip) {
        throw new AppError(404, "Trip not found");
      }
      return c.json(trip);
    })
    .patch("/zones/:id/status", async (c) => {
      const body = setZoneStatusRequestSchema.safeParse(await c.req.json().catch(() => null));
      if (!body.success) {
        throw new AppError(400, "Invalid request body");
      }
      const zone = await setZoneStatus(db, c.req.param("id"), body.data.status);
      if (!zone) {
        throw new AppError(404, "Zone not found");
      }
      return c.json(zone);
    });
}
