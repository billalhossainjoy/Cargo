import { runMigrations } from "../src/lib/migrations";

export default async function setup() {
  await runMigrations(
    process.env.TEST_DATABASE_URL ?? "postgres://cargo:cargo@localhost:5432/cargo_test",
  );
}
