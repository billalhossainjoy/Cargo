import {
  dispatchersResponseSchema,
  hubsResponseSchema,
  setTripStatusRequestSchema,
  setZoneStatusRequestSchema,
  tripsResponseSchema,
  trucksResponseSchema,
} from "@cargo/shared";
import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { AppError } from "../../errors/app-error";
import type { Db } from "../../lib/db";
import { listDispatchers, listHubs, listTrips, listTrucks } from "./trucks.repository";
import { setTripStatus, setZoneStatus } from "./trucks.service";

export function trucksRoutes(db: Db) {
  return new Hono()
    .get("/hubs", async (c) => c.json(hubsResponseSchema.parse(await listHubs(db))))
    .get("/trucks", async (c) => c.json(trucksResponseSchema.parse(await listTrucks(db))))
    .get("/trips", async (c) => c.json(tripsResponseSchema.parse(await listTrips(db))))
    .get("/dispatchers", async (c) =>
      c.json(dispatchersResponseSchema.parse(await listDispatchers(db))),
    )
    .patch("/trips/:id/status", zValidator("json", setTripStatusRequestSchema), async (c) => {
      const trip = await setTripStatus(db, c.req.param("id"), c.req.valid("json").status);
      if (!trip) {
        throw new AppError(404, "Trip not found");
      }
      return c.json(trip);
    })
    .patch("/zones/:id/status", zValidator("json", setZoneStatusRequestSchema), async (c) => {
      const zone = await setZoneStatus(db, c.req.param("id"), c.req.valid("json").status);
      if (!zone) {
        throw new AppError(404, "Zone not found");
      }
      return c.json(zone);
    });
}
