import { emergencyCasesResponseSchema } from "@cargo/shared";
import { queryOptions } from "@tanstack/react-query";
import { rpc } from "@/lib/rpc";
import { alertsKeys } from "./alerts.keys";

export const emergencyCasesQuery = queryOptions({
  queryKey: alertsKeys.cases,
  queryFn: async () =>
    emergencyCasesResponseSchema.parse(await (await rpc.api["emergency-cases"].$get()).json()),
});
