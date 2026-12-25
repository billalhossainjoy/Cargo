import { createFileRoute } from "@tanstack/react-router";
import { DashboardPage } from "@/features/trucks";

export const Route = createFileRoute("/")({ component: DashboardPage });
