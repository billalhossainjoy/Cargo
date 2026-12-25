import { healthResponseSchema } from "@cargo/shared";
import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { loadEnv } from "../../src/config/env";
import { createDb } from "../../src/lib/db";

const db = createDb(loadEnv().DATABASE_URL);
const unreachable = createDb("postgres://cargo:cargo@127.0.0.1:1/cargo_test");

afterAll(async () => {
  await db.$client.end();
  await unreachable.$client.end();
});

describe("GET /api/health", () => {
  it("runs against the test database", async () => {
    const result = await db.execute(sql`select current_database() as name`);
    expect(result.rows[0]?.name).toBe("cargo_test");
  });

  it("returns 200 when the database is reachable", async () => {
    const response = await createApp(db).request("/api/health");
    expect(response.status).toBe(200);
    expect(healthResponseSchema.parse(await response.json())).toEqual({
      status: "ok",
      database: "up",
    });
  });

  it("returns 503 when the database is unreachable", async () => {
    const response = await createApp(unreachable).request("/api/health");
    expect(response.status).toBe(503);
    expect(healthResponseSchema.parse(await response.json())).toEqual({
      status: "error",
      database: "down",
    });
  });
});
