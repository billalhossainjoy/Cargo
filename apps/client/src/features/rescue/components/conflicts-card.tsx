import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { dispatcherConflictsQuery } from "../api/rescue.queries";

/** BR-75: decisions refused because another dispatcher decided first. */
export function ConflictsCard() {
  const { data, isPending, isError } = useQuery(dispatcherConflictsQuery);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Decision conflicts</CardTitle>
      </CardHeader>
      <CardContent>
        {isPending && <p className="text-muted-foreground">Loading…</p>}
        {isError && <p className="text-destructive">Could not load conflicts.</p>}
        {data?.length === 0 && <p className="text-muted-foreground">No conflicts yet.</p>}
        {data && data.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Truck</TableHead>
                <TableHead>Dispatcher</TableHead>
                <TableHead>Tried to</TableHead>
                <TableHead>Refused because</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((conflict) => (
                <TableRow key={conflict.id}>
                  <TableCell>{conflict.decidedAt.toLocaleString()}</TableCell>
                  <TableCell>{conflict.truckName}</TableCell>
                  <TableCell>{conflict.dispatcherName}</TableCell>
                  <TableCell>{conflict.action}</TableCell>
                  <TableCell>{conflict.conflictReason}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
