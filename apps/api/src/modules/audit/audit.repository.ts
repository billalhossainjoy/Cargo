import type { DbLike } from "../../lib/db";
import { auditEntries } from "./audit.schema";
import type { NewAuditEntry } from "./audit.types";

/** Inserts one audit row. Call inside the same transaction as the change it records. */
export async function recordAuditEntry(db: DbLike, entry: NewAuditEntry): Promise<void> {
  await db.insert(auditEntries).values(entry);
}
