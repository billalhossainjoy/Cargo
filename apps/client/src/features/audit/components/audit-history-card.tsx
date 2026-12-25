import { type AuditCategoryName, auditCategorySchema } from "@cargo/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { emergencyCasesQuery } from "@/features/alerts/api/alerts.queries";
import { auditEntriesQuery } from "../api/audit.queries";

const ALL = "all";

/** BR-76: every audit entry, filtered by case and category, with expandable details. */
export function AuditHistoryCard() {
  const [caseId, setCaseId] = useState(ALL);
  const [category, setCategory] = useState(ALL);
  const { data: cases } = useQuery(emergencyCasesQuery);
  const { data, isPending, isError } = useQuery(
    auditEntriesQuery({
      caseId: caseId === ALL ? undefined : caseId,
      category: category === ALL ? undefined : (category as AuditCategoryName),
    }),
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>Audit history</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-2">
          <Select value={caseId} onValueChange={setCaseId}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All cases</SelectItem>
              {cases?.map((emergencyCase) => (
                <SelectItem key={emergencyCase.id} value={emergencyCase.id}>
                  {emergencyCase.truckName} — {emergencyCase.openedAt.toLocaleString()}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All categories</SelectItem>
              {auditCategorySchema.options.map((option) => (
                <SelectItem key={option} value={option}>
                  {option.replace("_", " ")}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {isPending && <p className="text-muted-foreground">Loading…</p>}
        {isError && <p className="text-destructive">Could not load the audit history.</p>}
        {data?.length === 0 && <p className="text-muted-foreground">No entries.</p>}
        {data && data.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Dispatcher</TableHead>
                <TableHead>What happened</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((entry) => (
                <TableRow key={entry.id}>
                  <TableCell>{entry.occurredAt.toLocaleString()}</TableCell>
                  <TableCell>{entry.category.replace("_", " ")}</TableCell>
                  <TableCell>{entry.actor ?? "—"}</TableCell>
                  <TableCell className="whitespace-normal">
                    <details>
                      <summary className="cursor-pointer">{entry.summary}</summary>
                      <pre className="whitespace-pre-wrap text-muted-foreground text-xs">
                        {JSON.stringify(entry.payload, null, 2)}
                      </pre>
                    </details>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
