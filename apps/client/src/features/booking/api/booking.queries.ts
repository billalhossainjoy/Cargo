import { bookingsResponseSchema } from "@cargo/shared";
import { queryOptions } from "@tanstack/react-query";
import { rpc } from "@/lib/rpc";
import { bookingKeys } from "./booking.keys";

export const bookingsQuery = queryOptions({
  queryKey: bookingKeys.bookings,
  queryFn: async () => bookingsResponseSchema.parse(await (await rpc.api.bookings.$get()).json()),
});
