import { createFileRoute } from "@tanstack/react-router";
import { TrucksPage } from "@/features/trucks";

export const Route = createFileRoute("/trucks")({ component: TrucksPage });
