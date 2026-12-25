import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

/**
 * Subscribes to /api/events (decision 003) for rescue-plan updates, same
 * pattern as useLiveCaseEvents/useLiveBookingEvents/useLiveTruckEvents.
 *
 * A sibling hook rather than an addition to useLiveCaseEvents because it
 * invalidates a different, per-case-parameterized key (rescueKeys.plans)
 * instead of the single alertsKeys.cases key. Invalidating by the
 * ["rescue-plans"] prefix matches every case's query, the same
 * coarse-grained "any event invalidates the whole list" approach the other
 * live-event hooks use (they don't inspect event payloads either).
 *
 * Listens for the single "rescue-plan" event the rescue module publishes
 * (one entityType covers both a fresh/regenerated and a critical plan —
 * see rescue.service.ts and the spec's "API and events" section).
 */
export function useLiveRescuePlanEvents() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const source = new EventSource("/api/events");
    const invalidate = () => queryClient.invalidateQueries({ queryKey: ["rescue-plans"] });
    source.addEventListener("rescue-plan", invalidate);
    return () => source.close();
  }, [queryClient]);
}
