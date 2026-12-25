import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { loadEnv } from "../../src/config/env";
import { errorHandler } from "../../src/errors/error-handler";

describe("error handling", () => {
  it("hides internal details of unhandled errors", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const app = new Hono().onError(errorHandler).get("/boom", () => {
      throw new Error("secret detail");
    });
    const response = await app.request("/boom");
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Internal Server Error" });
  });
});

describe("environment validation", () => {
  it("names the missing variable", () => {
    expect(() => loadEnv({})).toThrow("DATABASE_URL");
  });

  it("names the invalid variable", () => {
    expect(() => loadEnv({ DATABASE_URL: "postgres://a:b@localhost/c", API_PORT: "x" })).toThrow(
      "API_PORT",
    );
  });
});
