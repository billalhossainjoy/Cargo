import { defineConfig } from "vitest/config";

const testDatabaseUrl =
  process.env.TEST_DATABASE_URL ?? "postgres://cargo:cargo@localhost:5432/cargo_test";

export default defineConfig({
  test: {
    // Tests never touch the development database.
    env: { DATABASE_URL: testDatabaseUrl },
    globalSetup: "./tests/global-setup.ts",
    fileParallelism: false,
  },
});
