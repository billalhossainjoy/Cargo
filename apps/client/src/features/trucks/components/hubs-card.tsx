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
import { hubsQuery } from "../api/trucks.queries";

export function HubsCard() {
  const { data, isPending, isError } = useQuery(hubsQuery);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Hubs</CardTitle>
      </CardHeader>
      <CardContent>
        {isPending && <p className="text-muted-foreground">Loading…</p>}
        {isError && <p className="text-destructive">Could not load hubs.</p>}
        {data && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>From</TableHead>
                <TableHead>To</TableHead>
                <TableHead>Drive time</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.driveTimes.map((driveTime) => {
                const fromName =
                  data.hubs.find((hub) => hub.id === driveTime.fromHubId)?.name ??
                  driveTime.fromHubId;
                const toName =
                  data.hubs.find((hub) => hub.id === driveTime.toHubId)?.name ?? driveTime.toHubId;
                return (
                  <TableRow key={`${driveTime.fromHubId}-${driveTime.toHubId}`}>
                    <TableCell>{fromName}</TableCell>
                    <TableCell>{toName}</TableCell>
                    <TableCell>{driveTime.minutes} min</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
