import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createDb } from "./db";

const migrationsFolder = fileURLToPath(new URL("../../drizzle/migrations", import.meta.url));

export async function runMigrations(connectionString: string) {
  const db = createDb(connectionString);
  try {
    await migrate(db, { migrationsFolder });
  } finally {
    await db.$client.end();
  }
}
