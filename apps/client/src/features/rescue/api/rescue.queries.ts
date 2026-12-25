import {
  dispatcherConflictsResponseSchema,
  overrideCandidatesResponseSchema,
  rescuePlansResponseSchema,
} from "@cargo/shared";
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

export const overrideCandidatesQuery = (zoneAlertId: string) =>
  queryOptions({
    queryKey: rescueKeys.candidates(zoneAlertId),
    queryFn: async () =>
      overrideCandidatesResponseSchema.parse(
        await (
          await rpc.api["zone-alerts"][":id"]["override-candidates"].$get({
            param: { id: zoneAlertId },
          })
        ).json(),
      ),
  });

export const dispatcherConflictsQuery = queryOptions({
  queryKey: rescueKeys.conflicts,
  queryFn: async () =>
    dispatcherConflictsResponseSchema.parse(
      await (await rpc.api["dispatcher-conflicts"].$get()).json(),
    ),
});
