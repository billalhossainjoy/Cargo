import { createFileRoute } from "@tanstack/react-router";
import { BookingsPage } from "@/features/booking";

export const Route = createFileRoute("/bookings")({ component: BookingsPage });
