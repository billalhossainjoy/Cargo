import type { CaseRescuePlan, Dispatcher } from "@cargo/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { dispatchersQuery } from "@/features/trucks/api/trucks.queries";
import { sendDispatchAction, useDispatchAction } from "../api/rescue.mutations";
import { overrideCandidatesQuery } from "../api/rescue.queries";

function DispatcherSelect({
  dispatchers,
  value,
  onChange,
}: {
  dispatchers: Dispatcher[] | undefined;
  value: string;
  onChange: (name: string) => void;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger size="sm">
        <SelectValue placeholder="Dispatcher" />
      </SelectTrigger>
      <SelectContent>
        {dispatchers?.map((dispatcher) => (
          <SelectItem key={dispatcher.id} value={dispatcher.name}>
            {dispatcher.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Approve, reject, override, transfer confirmation and risk status for one zone alert. */
export function DecisionControls({ entry }: { entry: CaseRescuePlan }) {
  const { data: dispatchers } = useQuery(dispatchersQuery);
  const action = useDispatchAction();
  const [dispatcherName, setDispatcherName] = useState("");
  const [reason, setReason] = useState("");
  const [overriding, setOverriding] = useState(false);
  const [simulation, setSimulation] = useState<string[]>([]);

  const { zoneAlertId, version } = entry;
  const decidable = entry.plan !== null && !entry.plan.rejected;
  const idle = !dispatcherName || action.isPending;

  // BR-75: two approvals of the same plan version, sent at once.
  const simulateConflict = async () => {
    const [first, second] = dispatchers ?? [];
    if (!first || !second) return;
    const results = await Promise.all(
      [first.name, second.name].map(async (name) => {
        const result = await sendDispatchAction({
          type: "approve",
          zoneAlertId,
          request: { dispatcherName: name, version },
        });
        return `${name}: ${result.message}`;
      }),
    );
    setSimulation(results);
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <DispatcherSelect
          dispatchers={dispatchers}
          value={dispatcherName}
          onChange={setDispatcherName}
        />
        <Input
          className="h-8 w-48"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder="Reason"
        />
      </div>

      {entry.remainingPalletCount > 0 && (
        <div className="flex flex-wrap gap-1.5">
          <Button
            size="sm"
            disabled={idle || !decidable}
            onClick={() =>
              action.mutate({
                type: "approve",
                zoneAlertId,
                request: { dispatcherName, version },
              })
            }
          >
            Approve
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={idle || !decidable || !reason.trim()}
            onClick={() =>
              action.mutate({
                type: "reject",
                zoneAlertId,
                request: { dispatcherName, version, reason },
              })
            }
          >
            Reject
          </Button>
          <Button size="sm" variant="outline" onClick={() => setOverriding(!overriding)}>
            Override…
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={!decidable || action.isPending}
            onClick={simulateConflict}
          >
            Simulate conflict
          </Button>
        </div>
      )}

      {overriding && entry.remainingPalletCount > 0 && (
        <OverrideForm
          entry={entry}
          disabled={idle}
          onSubmit={(legs) =>
            action.mutate({
              type: "override",
              zoneAlertId,
              request: { dispatcherName, version, reason: reason.trim() || undefined, legs },
            })
          }
        />
      )}

      {entry.rescueLegs.map((leg) => (
        <div key={leg.id} className="flex flex-wrap items-center gap-1.5 text-xs">
          <span>
            {leg.truckName}: {leg.palletCount} pallet(s), trip {leg.tripStatus}
          </span>
          {leg.transferConfirmedAt ? (
            <span className="text-muted-foreground">
              transfer confirmed by {leg.transferConfirmedBy}
            </span>
          ) : (
            <Button
              size="sm"
              variant="outline"
              disabled={idle}
              onClick={() =>
                action.mutate({ type: "confirm", legId: leg.id, request: { dispatcherName } })
              }
            >
              Confirm transfer
            </Button>
          )}
        </div>
      ))}

      {entry.cargo.map((cargo) => (
        <div key={cargo.allocationId} className="flex flex-wrap items-center gap-1.5 text-xs">
          <span>
            {cargo.customerName}: {cargo.palletCount} pallet(s), {cargo.riskStatus}
          </span>
          {(["at_risk", "lost", "normal"] as const)
            .filter((status) => status !== cargo.riskStatus)
            .map((status) => (
              <Button
                key={status}
                size="sm"
                variant="ghost"
                disabled={idle || !reason.trim()}
                onClick={() =>
                  action.mutate({
                    type: "risk",
                    allocationId: cargo.allocationId,
                    request: { dispatcherName, riskStatus: status, reason },
                  })
                }
              >
                Mark {status.replace("_", " ")}
              </Button>
            ))}
        </div>
      ))}

      {action.data && (
        <p
          className={action.data.ok ? "text-muted-foreground text-xs" : "text-destructive text-xs"}
        >
          {action.data.message}
        </p>
      )}
      {simulation.map((line) => (
        <p key={line} className="text-muted-foreground text-xs">
          {line}
        </p>
      ))}
    </div>
  );
}

function OverrideForm({
  entry,
  disabled,
  onSubmit,
}: {
  entry: CaseRescuePlan;
  disabled: boolean;
  onSubmit: (legs: { tripId: string | null; zoneId: string; palletCount: number }[]) => void;
}) {
  const { data: candidates } = useQuery(overrideCandidatesQuery(entry.zoneAlertId));
  const [pallets, setPallets] = useState<Record<string, string>>({});
  const keyOf = (tripId: string | null, zoneId: string) => `${tripId}:${zoneId}`;
  const legs = (candidates ?? []).flatMap((candidate) => {
    const palletCount = Number(pallets[keyOf(candidate.tripId, candidate.zoneId)]);
    return Number.isInteger(palletCount) && palletCount > 0
      ? [{ tripId: candidate.tripId, zoneId: candidate.zoneId, palletCount }]
      : [];
  });

  return (
    <div className="flex flex-col gap-1">
      {candidates?.length === 0 && (
        <p className="text-muted-foreground text-xs">No eligible truck.</p>
      )}
      {candidates?.map((candidate) => {
        const key = keyOf(candidate.tripId, candidate.zoneId);
        return (
          <div key={key} className="flex items-center gap-1.5 text-xs">
            <Input
              className="h-8 w-20"
              type="number"
              min={0}
              value={pallets[key] ?? ""}
              onChange={(event) => setPallets({ ...pallets, [key]: event.target.value })}
            />
            <span>
              {candidate.truckName} ({candidate.tripId ? "on a trip" : "standby"},{" "}
              {candidate.freeSlots} free)
            </span>
          </div>
        );
      })}
      <p className="text-muted-foreground text-xs">
        A reason is needed only to go past the spoilage limit.
      </p>
      <Button size="sm" disabled={disabled || legs.length === 0} onClick={() => onSubmit(legs)}>
        Submit override
      </Button>
    </div>
  );
}
