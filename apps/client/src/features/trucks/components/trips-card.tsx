import type { TripStatus } from "@cargo/shared";
import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { Badge } from "@/components/ui/badge";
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
import { useSetTripStatus } from "../api/trucks.mutations";
import { tripsQuery } from "../api/trucks.queries";
import { tripStatusVariant } from "../lib/status-variant";

const TRIP_STATUSES: TripStatus[] = ["scheduled", "in_transit", "completed", "broken_down"];

export function TripsCard() {
  const { data, isPending, isError } = useQuery(tripsQuery);
  const setTripStatus = useSetTripStatus();

  return (
    <Card>
      <CardHeader>
        <CardTitle>Trips</CardTitle>
      </CardHeader>
      <CardContent>
        {isPending && <p className="text-muted-foreground">Loading…</p>}
        {isError && <p className="text-destructive">Could not load trips.</p>}
        {data && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Truck</TableHead>
                <TableHead>Route</TableHead>
                <TableHead>Departs</TableHead>
                <TableHead>Arrives</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Free slots</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((trip) => (
                <TableRow key={trip.id}>
                  <TableCell>{trip.truckName}</TableCell>
                  <TableCell>
                    {trip.originHubName} → {trip.destinationHubName}
                  </TableCell>
                  <TableCell>{trip.departsAt.toLocaleString()}</TableCell>
                  <TableCell>{trip.arrivesAt.toLocaleString()}</TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1.5">
                      <Badge variant={tripStatusVariant(trip.status)}>{trip.status}</Badge>
                      <Select
                        value={trip.status}
                        onValueChange={(status) =>
                          setTripStatus.mutate({ id: trip.id, status: status as TripStatus })
                        }
                      >
                        <SelectTrigger
                          size="sm"
                          className={cn(
                            "w-36",
                            trip.status === "broken_down" && "border-destructive/50",
                          )}
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {TRIP_STATUSES.map((status) => (
                            <SelectItem key={status} value={status}>
                              {status}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {trip.zones.map((zone) => (
                        <Badge key={zone.id} variant="secondary">
                          {zone.className}: {zone.freeSlots}/{zone.slotCount}
                        </Badge>
                      ))}
                    </div>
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
