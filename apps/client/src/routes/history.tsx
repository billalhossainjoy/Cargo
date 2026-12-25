import { createFileRoute } from "@tanstack/react-router";
import { AuditHistoryPage } from "@/features/audit";

export const Route = createFileRoute("/history")({ component: AuditHistoryPage });
