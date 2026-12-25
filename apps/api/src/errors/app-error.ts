import type { ContentfulStatusCode } from "hono/utils/http-status";

/** An error whose message is safe to show to the caller. */
export class AppError extends Error {
  constructor(
    readonly status: ContentfulStatusCode,
    message: string,
  ) {
    super(message);
    this.name = "AppError";
  }
}
