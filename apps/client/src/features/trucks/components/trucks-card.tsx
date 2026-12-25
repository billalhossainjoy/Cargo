import type { ZoneStatus } from "@cargo/shared";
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
import { useSetZoneStatus } from "../api/trucks.mutations";
import { hubsQuery, trucksQuery } from "../api/trucks.queries";
import { zoneStatusVariant } from "../lib/status-variant";

const ZONE_STATUSES: ZoneStatus[] = ["ok", "failed"];

export function TrucksCard() {
  const { data, isPending, isError } = useQuery(trucksQuery);
  const { data: hubsData } = useQuery(hubsQuery);
  const setZoneStatus = useSetZoneStatus();

  return (
    <Card>
      <CardHeader>
        <CardTitle>Trucks</CardTitle>
      </CardHeader>
      <CardContent>
        {isPending && <p className="text-muted-foreground">Loading…</p>}
        {isError && <p className="text-destructive">Could not load trucks.</p>}
        {data && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Truck</TableHead>
                <TableHead>Standby at</TableHead>
                <TableHead>Zones</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((truck) => (
                <TableRow key={truck.id}>
                  <TableCell>{truck.name}</TableCell>
                  <TableCell>
                    {truck.standbyHubId ? (
                      <Badge variant="outline">
                        {hubsData?.hubs.find((hub) => hub.id === truck.standbyHubId)?.name ??
                          truck.standbyHubId}
                      </Badge>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-3">
                      {truck.zones.map((zone) => (
                        <div key={zone.id} className="flex items-center gap-1.5">
                          <Badge variant="secondary">
                            {zone.className}: {zone.slotCount} slots
                          </Badge>
                          <Badge variant={zoneStatusVariant(zone.status)}>{zone.status}</Badge>
                          <Select
                            value={zone.status}
                            onValueChange={(status) =>
                              setZoneStatus.mutate({ id: zone.id, status: status as ZoneStatus })
                            }
                          >
                            <SelectTrigger
                              size="sm"
                              className={cn(
                                "w-24",
                                zone.status === "failed" && "border-destructive/50",
                              )}
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {ZONE_STATUSES.map((status) => (
                                <SelectItem key={status} value={status}>
                                  {status}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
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
