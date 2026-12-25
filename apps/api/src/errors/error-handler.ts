import type { ErrorHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import { logger } from "../lib/logger";
import { AppError } from "./app-error";

export const errorHandler: ErrorHandler = (error, c) => {
  if (error instanceof AppError) {
    return c.json({ error: error.message }, error.status);
  }
  if (error instanceof HTTPException) {
    return error.getResponse();
  }
  logger.error(`Unhandled error on ${c.req.method} ${c.req.path}`, error);
  return c.json({ error: "Internal Server Error" }, 500);
};
