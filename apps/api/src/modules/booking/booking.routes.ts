import { bookingsResponseSchema, createBookingRequestSchema } from "@cargo/shared";
import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { AppError } from "../../errors/app-error";
import type { Db } from "../../lib/db";
import { listBookings } from "./booking.repository";
import { cancelBooking, createBooking } from "./booking.service";

function requireIdempotencyKey(headerValue: string | undefined): string {
  if (!headerValue || headerValue.trim().length === 0) {
    throw new AppError(400, "Missing Idempotency-Key header");
  }
  return headerValue;
}

export function bookingRoutes(db: Db) {
  return new Hono()
    .get("/bookings", async (c) => c.json(bookingsResponseSchema.parse(await listBookings(db))))
    .post("/bookings", zValidator("json", createBookingRequestSchema), async (c) => {
      const idempotencyKey = requireIdempotencyKey(c.req.header("Idempotency-Key"));
      const result = await createBooking(db, idempotencyKey, c.req.valid("json"));
      return c.json(result.body, result.status as 201 | 422);
    })
    .post("/bookings/:id/cancel", async (c) => {
      const idempotencyKey = requireIdempotencyKey(c.req.header("Idempotency-Key"));
      const result = await cancelBooking(db, idempotencyKey, c.req.param("id"));
      return c.json(result.body, result.status as 200 | 404 | 409);
    });
}
