import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { bookingKeys } from "../api/booking.keys";

/** Subscribes to /api/events for booking events (decision 003), same pattern as useLiveTruckEvents. */
export function useLiveBookingEvents() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const source = new EventSource("/api/events");
    const invalidate = () => queryClient.invalidateQueries({ queryKey: bookingKeys.bookings });
    source.addEventListener("booking", invalidate);
    return () => source.close();
  }, [queryClient]);
}
