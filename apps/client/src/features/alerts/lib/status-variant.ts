import type { CaseZoneAlert, EmergencyCase } from "@cargo/shared";

type Variant = "default" | "destructive" | "secondary" | "outline";

export function caseStatusVariant(status: EmergencyCase["status"]): Variant {
  return status === "open" ? "destructive" : "outline";
}

export function zoneAlertTypeVariant(type: CaseZoneAlert["type"]): Variant {
  return type === "cooling_failure" ? "destructive" : "secondary";
}

/**
 * A cooling_failure alert that's open but recoveredAt is set (decision 009)
 * is still an open alert — just no longer actively failing — so it gets its
 * own variant distinct from both "open and failing" and "cleared".
 */
export function zoneAlertStatusVariant(alert: CaseZoneAlert): Variant {
  if (alert.status === "cleared") return "outline";
  if (alert.type === "cooling_failure" && alert.recoveredAt) return "secondary";
  return "destructive";
}

export function zoneAlertStatusLabel(alert: CaseZoneAlert): string {
  if (alert.status === "cleared") return "cleared";
  if (alert.type === "cooling_failure" && alert.recoveredAt)
    return "recovered — awaiting dispatcher";
  return "open";
}

export function noSignalStatusVariant(clearedAt: Date | null): Variant {
  return clearedAt ? "outline" : "destructive";
}
