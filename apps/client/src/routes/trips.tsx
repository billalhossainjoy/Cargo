import { createFileRoute } from "@tanstack/react-router";
import { TripsPage } from "@/features/trucks";

export const Route = createFileRoute("/trips")({ component: TripsPage });
