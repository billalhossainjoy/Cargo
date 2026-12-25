import type { CreateBookingRequest } from "@cargo/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { rpc } from "@/lib/rpc";
import { bookingKeys } from "./booking.keys";

/** A plain request/response pair, for the ERP simulator's surge and retry controls as well as the mutation hooks below. */
export async function postBooking(request: CreateBookingRequest, idempotencyKey: string) {
  const response = await rpc.api.bookings.$post(
    { json: request },
    { headers: { "Idempotency-Key": idempotencyKey } },
  );
  return { status: response.status, body: await response.json() };
}

export async function postCancelBooking(id: string, idempotencyKey: string) {
  const response = await rpc.api.bookings[":id"].cancel.$post(
    { param: { id } },
    { headers: { "Idempotency-Key": idempotencyKey } },
  );
  return { status: response.status, body: await response.json() };
}

export function useCreateBooking() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (vars: { request: CreateBookingRequest; idempotencyKey: string }) =>
      postBooking(vars.request, vars.idempotencyKey),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: bookingKeys.bookings }),
  });
}

export function useCancelBooking() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (vars: { id: string; idempotencyKey: string }) =>
      postCancelBooking(vars.id, vars.idempotencyKey),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: bookingKeys.bookings }),
  });
}
