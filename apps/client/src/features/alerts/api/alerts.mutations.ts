import type {
  CloseCaseRequest,
  IngestBreakdownRequest,
  IngestDelayRequest,
  IngestReadingRequest,
  ResolveBreakdownRequest,
} from "@cargo/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { rpc } from "@/lib/rpc";
import { alertsKeys } from "./alerts.keys";

/** Plain request/response pairs, for the IoT simulator's controls (T33). */
export async function postReading(request: IngestReadingRequest) {
  const response = await rpc.api.iot.readings.$post({ json: request });
  return { status: response.status, body: await response.json() };
}

export async function postBreakdown(request: IngestBreakdownRequest) {
  const response = await rpc.api.iot.breakdowns.$post({ json: request });
  return { status: response.status, body: await response.json() };
}

export async function postDelay(request: IngestDelayRequest) {
  const response = await rpc.api.iot.delays.$post({ json: request });
  return { status: response.status, body: await response.json() };
}

export function useResolveBreakdown() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      caseId,
      request,
    }: {
      caseId: string;
      request: ResolveBreakdownRequest;
    }) => {
      const response = await rpc.api["emergency-cases"][":id"]["resolve-breakdown"].$post({
        param: { id: caseId },
        json: request,
      });
      return { status: response.status, body: await response.json() };
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: alertsKeys.cases }),
  });
}

export function useCloseCase() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ caseId, request }: { caseId: string; request: CloseCaseRequest }) => {
      const response = await rpc.api["emergency-cases"][":id"].close.$post({
        param: { id: caseId },
        json: request,
      });
      return { status: response.status, body: await response.json() };
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: alertsKeys.cases }),
  });
}
