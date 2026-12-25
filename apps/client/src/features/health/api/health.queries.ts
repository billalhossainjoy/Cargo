import { healthResponseSchema } from "@cargo/shared";
import { queryOptions } from "@tanstack/react-query";
import { rpc } from "@/lib/rpc";
import { healthKeys } from "./health.keys";

export const healthQuery = queryOptions({
  queryKey: healthKeys.all,
  queryFn: async () => {
    // A 503 still carries a valid body; anything else fails to parse and counts as unreachable.
    const response = await rpc.api.health.$get();
    return healthResponseSchema.parse(await response.json());
  },
  refetchInterval: 5000,
  retry: false,
});
