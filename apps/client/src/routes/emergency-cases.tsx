import { createFileRoute } from "@tanstack/react-router";
import { EmergencyCasesPage } from "@/features/alerts";

export const Route = createFileRoute("/emergency-cases")({ component: EmergencyCasesPage });
