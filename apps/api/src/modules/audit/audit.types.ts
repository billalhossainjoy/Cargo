import type { auditCategoryEnum } from "./audit.schema";

export type AuditCategory = (typeof auditCategoryEnum.enumValues)[number];

export interface NewAuditEntry {
  category: AuditCategory;
  entityType: string;
  entityId: string;
  summary: string;
  payload: unknown;
  actor?: string;
  caseId?: string;
}
