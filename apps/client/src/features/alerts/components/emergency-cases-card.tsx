import type { Dispatcher, EmergencyCase } from "@cargo/shared";
import { type UseMutationResult, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { RescuePlans } from "@/features/rescue";
import { dispatchersQuery } from "@/features/trucks/api/trucks.queries";
import { useCloseCase, useResolveBreakdown } from "../api/alerts.mutations";
import { emergencyCasesQuery } from "../api/alerts.queries";
import {
  caseStatusVariant,
  noSignalStatusVariant,
  zoneAlertStatusLabel,
  zoneAlertStatusVariant,
  zoneAlertTypeVariant,
} from "../lib/status-variant";

type CaseActionMutation = UseMutationResult<
  { status: number; body: unknown },
  Error,
  { caseId: string; request: { dispatcherName: string; reason: string } }
>;

export function EmergencyCasesCard() {
  const { data, isPending, isError } = useQuery(emergencyCasesQuery);
  const { data: dispatchers } = useQuery(dispatchersQuery);
  const resolveBreakdown = useResolveBreakdown();
  const closeCase = useCloseCase();

  return (
    <Card>
      <CardHeader>
        <CardTitle>Emergency cases</CardTitle>
      </CardHeader>
      <CardContent>
        {isPending && <p className="text-muted-foreground">Loading…</p>}
        {isError && <p className="text-destructive">Could not load emergency cases.</p>}
        {data && data.length === 0 && (
          <p className="text-muted-foreground">No emergency cases yet.</p>
        )}
        {data && data.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Truck</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Zone alerts</TableHead>
                <TableHead>No-signal</TableHead>
                <TableHead>Breakdown</TableHead>
                <TableHead>Soonest deadline</TableHead>
                <TableHead>History</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((emergencyCase) => (
                <CaseRow
                  key={emergencyCase.id}
                  emergencyCase={emergencyCase}
                  dispatchers={dispatchers}
                  resolveBreakdown={resolveBreakdown}
                  closeCase={closeCase}
                />
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

function CaseRow({
  emergencyCase,
  dispatchers,
  resolveBreakdown,
  closeCase,
}: {
  emergencyCase: EmergencyCase;
  dispatchers: Dispatcher[] | undefined;
  resolveBreakdown: CaseActionMutation;
  closeCase: CaseActionMutation;
}) {
  return (
    <TableRow>
      <TableCell>{emergencyCase.truckName}</TableCell>
      <TableCell>
        <Badge variant={caseStatusVariant(emergencyCase.status)}>{emergencyCase.status}</Badge>
      </TableCell>
      <TableCell>
        <div className="flex flex-col gap-1">
          {emergencyCase.zoneAlerts.length === 0 && (
            <span className="text-muted-foreground">—</span>
          )}
          {emergencyCase.zoneAlerts.map((alert) => (
            <div key={alert.id} className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs">{alert.zoneId}</span>
              <Badge variant={zoneAlertTypeVariant(alert.type)}>{alert.type}</Badge>
              <Badge variant={zoneAlertStatusVariant(alert)}>{zoneAlertStatusLabel(alert)}</Badge>
              {alert.spoilageDeadlineAt && (
                <span className="text-muted-foreground text-xs">
                  spoils {alert.spoilageDeadlineAt.toLocaleString()}
                </span>
              )}
            </div>
          ))}
          {emergencyCase.zoneAlerts.some(
            (alert) => alert.type === "cooling_failure" && alert.status === "open",
          ) && <RescuePlans caseId={emergencyCase.id} />}
        </div>
      </TableCell>
      <TableCell>
        <div className="flex flex-col gap-1">
          {emergencyCase.noSignalWarnings.length === 0 && (
            <span className="text-muted-foreground">—</span>
          )}
          {emergencyCase.noSignalWarnings.map((warning) => (
            <div key={warning.id} className="flex items-center gap-1.5">
              <span className="text-xs">{warning.zoneId}</span>
              <Badge variant={noSignalStatusVariant(warning.clearedAt)}>
                {warning.clearedAt ? "cleared" : "open"}
              </Badge>
            </div>
          ))}
        </div>
      </TableCell>
      <TableCell>
        {emergencyCase.brokenDownTrip ? (
          <span className="text-xs">
            trip {emergencyCase.brokenDownTrip.tripId} at{" "}
            {emergencyCase.brokenDownTrip.brokenDownAt.toLocaleString()}
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </TableCell>
      <TableCell>
        {emergencyCase.soonestSpoilageDeadlineAt ? (
          emergencyCase.soonestSpoilageDeadlineAt.toLocaleString()
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </TableCell>
      <TableCell>
        {emergencyCase.status === "closed" ? (
          <span className="text-xs text-muted-foreground">
            {emergencyCase.closedBy} at {emergencyCase.closedAt?.toLocaleString()}
            {emergencyCase.closeReason ? ` — ${emergencyCase.closeReason}` : ""}
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </TableCell>
      <TableCell>
        {emergencyCase.status === "open" && (
          <div className="flex flex-col items-start gap-1.5">
            {emergencyCase.brokenDownTrip && (
              <CaseActionSheet
                caseId={emergencyCase.id}
                triggerLabel="Resolve breakdown"
                title="Resolve breakdown"
                description="Marks the broken-down trip resolved (BR-48)."
                dispatchers={dispatchers}
                mutation={resolveBreakdown}
              />
            )}
            <CaseActionSheet
              caseId={emergencyCase.id}
              triggerLabel="Close case"
              title="Close case"
              description="Closes the case. The server requires every zone alert to have recovered, no broken-down trip and no unfinished rescue (BR-49)."
              dispatchers={dispatchers}
              mutation={closeCase}
            />
          </div>
        )}
      </TableCell>
    </TableRow>
  );
}

function CaseActionSheet({
  caseId,
  triggerLabel,
  title,
  description,
  dispatchers,
  mutation,
}: {
  caseId: string;
  triggerLabel: string;
  title: string;
  description: string;
  dispatchers: Dispatcher[] | undefined;
  mutation: CaseActionMutation;
}) {
  const [open, setOpen] = useState(false);
  const [dispatcherName, setDispatcherName] = useState("");
  const [reason, setReason] = useState("");
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  const handleSubmit = async () => {
    setResult(null);
    const { status, body } = await mutation.mutateAsync({
      caseId,
      request: { dispatcherName, reason },
    });
    if (status === 200) {
      setResult({ ok: true, message: "Done." });
      setDispatcherName("");
      setReason("");
    } else {
      const message =
        typeof body === "object" && body !== null && "error" in body
          ? String((body as { error: unknown }).error)
          : "Request failed.";
      setResult({ ok: false, message });
    }
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setResult(null);
      }}
    >
      <SheetTrigger asChild>
        <Button size="sm" variant="outline">
          {triggerLabel}
        </Button>
      </SheetTrigger>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>{description}</SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-3 px-4">
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Dispatcher</span>
            <Select value={dispatcherName} onValueChange={setDispatcherName}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Select a dispatcher" />
              </SelectTrigger>
              <SelectContent>
                {dispatchers?.map((dispatcher) => (
                  <SelectItem key={dispatcher.id} value={dispatcher.name}>
                    {dispatcher.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Reason</span>
            <Input
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Reason for this action"
            />
          </div>
          {result && (
            <p className={result.ok ? "text-sm text-muted-foreground" : "text-sm text-destructive"}>
              {result.message}
            </p>
          )}
        </div>
        <SheetFooter>
          <Button
            disabled={!dispatcherName || !reason || mutation.isPending}
            onClick={handleSubmit}
          >
            Submit
          </Button>
          <SheetClose asChild>
            <Button variant="outline">Close</Button>
          </SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
