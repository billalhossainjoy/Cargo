import type { TripStatus, ZoneStatus } from "@cargo/shared";

type Variant = "default" | "destructive" | "secondary";

export function tripStatusVariant(status: TripStatus): Variant {
  switch (status) {
    case "broken_down":
      return "destructive";
    case "in_transit":
      return "default";
    default:
      return "secondary";
  }
}

export function zoneStatusVariant(status: ZoneStatus): Variant {
  return status === "failed" ? "destructive" : "secondary";
}
