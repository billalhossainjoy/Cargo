import { rescuePlansResponseSchema } from "@cargo/shared";
import { queryOptions } from "@tanstack/react-query";
import { rpc } from "@/lib/rpc";
import { rescueKeys } from "./rescue.keys";

/**
 * GET /api/emergency-cases/:id/rescue-plans (spec 005, T41): one entry per
 * open cooling_failure zone alert on the case, read-only (console approval
 * is phase 7). Parameterized by case ID, so this is a factory rather than a
 * plain queryOptions object (cf. emergencyCasesQuery in alerts.queries.ts).
 */
export const rescuePlansQuery = (caseId: string) =>
  queryOptions({
    queryKey: rescueKeys.plans(caseId),
    queryFn: async () =>
      rescuePlansResponseSchema.parse(
        await (
          await rpc.api["emergency-cases"][":id"]["rescue-plans"].$get({
            param: { id: caseId },
          })
        ).json(),
      ),
  });
