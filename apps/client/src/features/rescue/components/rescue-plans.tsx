import type { CaseRescuePlan } from "@cargo/shared";
import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { rescuePlansQuery } from "../api/rescue.queries";
import {
  rescueCoverageLabel,
  rescueCoverageVariant,
  rescueExplanationStatusLabel,
} from "../lib/rescue-variant";
import { DecisionControls } from "./decision-controls";

/**
 * Rescue view for one case (specs 005 and 007): one block per open
 * cooling_failure zone alert, showing coverage, the proposed plan, and the
 * dispatcher's controls.
 *
 * The caller only renders this when the case has at least one open
 * cooling_failure zone alert, so the query isn't fired for every case.
 */
export function RescuePlans({ caseId }: { caseId: string }) {
  const { data, isPending, isError } = useQuery(rescuePlansQuery(caseId));

  return (
    <div className="flex flex-col gap-1.5 border-muted-foreground/20 border-t pt-1.5">
      {isPending && <p className="text-muted-foreground text-xs">Loading rescue plans…</p>}
      {isError && <p className="text-destructive text-xs">Could not load rescue plans.</p>}
      {data?.map((entry) => (
        <RescuePlanBlock key={entry.zoneAlertId} entry={entry} />
      ))}
    </div>
  );
}

function RescuePlanBlock({ entry }: { entry: CaseRescuePlan }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs">rescue — {entry.zoneId}</span>
        <Badge variant={rescueCoverageVariant(entry)}>{rescueCoverageLabel(entry)}</Badge>
        {entry.plan?.rejected && <Badge variant="destructive">rejected</Badge>}
        {entry.plan && (
          <span className="text-muted-foreground text-xs">
            reach {entry.plan.reachMinutes}m · {entry.plan.truckCount} truck
            {entry.plan.truckCount === 1 ? "" : "s"}
          </span>
        )}
      </div>
      {entry.plan && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Truck</TableHead>
              <TableHead>Pallets</TableHead>
              <TableHead>Drive time</TableHead>
              <TableHead>Delivers at</TableHead>
              <TableHead>Late</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {entry.plan.legs.map((leg) => (
              <TableRow key={leg.id}>
                <TableCell>{leg.truckName}</TableCell>
                <TableCell>{leg.palletCount}</TableCell>
                <TableCell>{leg.driveTimeMinutes}m</TableCell>
                <TableCell>{leg.deliversAt.toLocaleString()}</TableCell>
                <TableCell>{leg.late && <Badge variant="destructive">late</Badge>}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {entry.remainingPalletCount > 0 && (
        <RescuePlanExplanationBlock explanation={entry.explanation} />
      )}
      <DecisionControls entry={entry} />
    </div>
  );
}

function RescuePlanExplanationBlock({
  explanation,
}: {
  explanation: CaseRescuePlan["explanation"];
}) {
  const statusLabel = rescueExplanationStatusLabel(explanation);
  // !explanation is unreachable here (statusLabel covers the null case too)
  // but needed for TS to narrow explanation below.
  if (statusLabel || !explanation) {
    return <p className="text-muted-foreground text-xs">{statusLabel}</p>;
  }

  return (
    <div className="flex flex-col gap-0.5">
      <p className="text-xs">{explanation.summary}</p>
      <p className="text-muted-foreground text-xs">Why: {explanation.reason}</p>
    </div>
  );
}
