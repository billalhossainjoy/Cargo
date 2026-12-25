import type {
  ApproveRescueRequest,
  ConfirmTransferRequest,
  OverrideRescueRequest,
  RejectRescueRequest,
  SetRiskStatusRequest,
} from "@cargo/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { rpc } from "@/lib/rpc";

export type DispatchAction =
  | { type: "approve"; zoneAlertId: string; request: ApproveRescueRequest }
  | { type: "reject"; zoneAlertId: string; request: RejectRescueRequest }
  | { type: "override"; zoneAlertId: string; request: OverrideRescueRequest }
  | { type: "confirm"; legId: string; request: ConfirmTransferRequest }
  | { type: "risk"; allocationId: string; request: SetRiskStatusRequest };

function send(action: DispatchAction) {
  switch (action.type) {
    case "approve":
      return rpc.api["zone-alerts"][":id"].approve.$post({
        param: { id: action.zoneAlertId },
        json: action.request,
      });
    case "reject":
      return rpc.api["zone-alerts"][":id"].reject.$post({
        param: { id: action.zoneAlertId },
        json: action.request,
      });
    case "override":
      return rpc.api["zone-alerts"][":id"].override.$post({
        param: { id: action.zoneAlertId },
        json: action.request,
      });
    case "confirm":
      return rpc.api["rescue-legs"][":id"]["confirm-transfer"].$post({
        param: { id: action.legId },
        json: action.request,
      });
    case "risk":
      return rpc.api["booking-allocations"][":id"]["risk-status"].$post({
        param: { id: action.allocationId },
        json: action.request,
      });
  }
}

/** Sends one dispatcher action and returns a message to show. */
export async function sendDispatchAction(action: DispatchAction) {
  const response = await send(action);
  const body: unknown = await response.json();
  const ok = response.status === 200;
  const error =
    typeof body === "object" && body !== null && "error" in body
      ? String(body.error)
      : "Request failed.";
  return { ok, message: ok ? "Done." : error };
}

export function useDispatchAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: sendDispatchAction,
    // A refused decision also means the view is out of date.
    onSettled: () => queryClient.invalidateQueries(),
  });
}
