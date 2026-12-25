import { hubsResponseSchema, tripsResponseSchema, trucksResponseSchema } from "@cargo/shared";
import { Hono } from "hono";
import type { Db } from "../../lib/db";
import { listHubs, listTrips, listTrucks } from "./trucks.repository";

export function trucksRoutes(db: Db) {
  return new Hono()
    .get("/hubs", async (c) => c.json(hubsResponseSchema.parse(await listHubs(db))))
    .get("/trucks", async (c) => c.json(trucksResponseSchema.parse(await listTrucks(db))))
    .get("/trips", async (c) => c.json(tripsResponseSchema.parse(await listTrips(db))));
}
