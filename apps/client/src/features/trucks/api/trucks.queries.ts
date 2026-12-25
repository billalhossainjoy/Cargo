import {
  dispatchersResponseSchema,
  hubsResponseSchema,
  tripsResponseSchema,
  trucksResponseSchema,
} from "@cargo/shared";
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

// BR-37: the seeded list a dispatcher action's form picks a name from.
export const dispatchersQuery = queryOptions({
  queryKey: trucksKeys.dispatchers,
  queryFn: async () =>
    dispatchersResponseSchema.parse(await (await rpc.api.dispatchers.$get()).json()),
});
