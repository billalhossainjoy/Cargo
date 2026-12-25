import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { alertsKeys } from "../api/alerts.keys";

/**
 * Subscribes to /api/events (decision 003), same pattern as
 * useLiveBookingEvents/useLiveTruckEvents, for every event type the alerts
 * module publishes (spec's Behaviour section).
 */
export function useLiveCaseEvents() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const source = new EventSource("/api/events");
    const invalidate = () => queryClient.invalidateQueries({ queryKey: alertsKeys.cases });
    source.addEventListener("case", invalidate);
    source.addEventListener("zone-alert", invalidate);
    source.addEventListener("zone-no-signal", invalidate);
    source.addEventListener("breakdown", invalidate);
    return () => source.close();
  }, [queryClient]);
}
