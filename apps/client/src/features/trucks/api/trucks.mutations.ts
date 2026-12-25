import type { TripStatus, ZoneStatus } from "@cargo/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { rpc } from "@/lib/rpc";
import { trucksKeys } from "./trucks.keys";

export function useSetTripStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, status }: { id: string; status: TripStatus }) =>
      rpc.api.trips[":id"].status.$patch({ param: { id }, json: { status } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: trucksKeys.trips }),
  });
}

export function useSetZoneStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, status }: { id: string; status: ZoneStatus }) =>
      rpc.api.zones[":id"].status.$patch({ param: { id }, json: { status } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: trucksKeys.trucks }),
  });
}
