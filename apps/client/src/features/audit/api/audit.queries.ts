import { type AuditQuery, auditEntriesResponseSchema } from "@cargo/shared";
import { queryOptions } from "@tanstack/react-query";
import { rpc } from "@/lib/rpc";

export const auditEntriesQuery = (filter: AuditQuery) =>
  queryOptions({
    queryKey: ["audit-entries", filter] as const,
    queryFn: async () =>
      auditEntriesResponseSchema.parse(
        await (await rpc.api["audit-entries"].$get({ query: filter })).json(),
      ),
    // Entries are written by many actions; re-read while the page is open.
    refetchInterval: 5_000,
  });
