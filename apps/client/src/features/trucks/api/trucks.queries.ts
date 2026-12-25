import { hubsResponseSchema, tripsResponseSchema, trucksResponseSchema } from "@cargo/shared";
import { queryOptions } from "@tanstack/react-query";
import { rpc } from "@/lib/rpc";
import { trucksKeys } from "./trucks.keys";

export const hubsQuery = queryOptions({
  queryKey: trucksKeys.hubs,
  queryFn: async () => hubsResponseSchema.parse(await (await rpc.api.hubs.$get()).json()),
});

export const trucksQuery = queryOptions({
  queryKey: trucksKeys.trucks,
  queryFn: async () => trucksResponseSchema.parse(await (await rpc.api.trucks.$get()).json()),
});

export const tripsQuery = queryOptions({
  queryKey: trucksKeys.trips,
  queryFn: async () => tripsResponseSchema.parse(await (await rpc.api.trips.$get()).json()),
});
