import type { BookingStatus } from "@cargo/shared";

type Variant = "default" | "destructive" | "secondary" | "outline";

export function bookingStatusVariant(status: BookingStatus): Variant {
  switch (status) {
    case "cancelled":
      return "destructive";
    case "in_transit":
      return "default";
    case "delivered":
      return "outline";
    default:
      return "secondary";
  }
}
