import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { trucksKeys } from "../api/trucks.keys";

/**
 * Subscribes to /api/events (decision 003). The browser's EventSource
 * resends Last-Event-ID on reconnect by itself, so a dropped connection
 * replays what it missed without any code here.
 */
export function useLiveTruckEvents() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const source = new EventSource("/api/events");
    const invalidate = () => {
      queryClient.invalidateQueries({ queryKey: trucksKeys.trucks });
      queryClient.invalidateQueries({ queryKey: trucksKeys.trips });
    };
    source.addEventListener("trip", invalidate);
    source.addEventListener("zone", invalidate);
    return () => source.close();
  }, [queryClient]);
}
