import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useCancelBooking } from "../api/booking.mutations";
import { bookingsQuery } from "../api/booking.queries";
import { bookingStatusVariant } from "../lib/status-variant";

export function BookingsCard() {
  const { data, isPending, isError } = useQuery(bookingsQuery);
  const cancelBooking = useCancelBooking();

  return (
    <Card>
      <CardHeader>
        <CardTitle>Bookings</CardTitle>
      </CardHeader>
      <CardContent>
        {isPending && <p className="text-muted-foreground">Loading…</p>}
        {isError && <p className="text-destructive">Could not load bookings.</p>}
        {data && data.length === 0 && (
          <p className="text-muted-foreground">No bookings yet — place one below.</p>
        )}
        {data && data.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Customer</TableHead>
                <TableHead>ERP ref</TableHead>
                <TableHead>Class</TableHead>
                <TableHead>Pallets</TableHead>
                <TableHead>Allocations</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Latest arrival</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((booking) => (
                <TableRow key={booking.id}>
                  <TableCell>{booking.customerName}</TableCell>
                  <TableCell className="font-mono text-xs">{booking.erpOrderReference}</TableCell>
                  <TableCell>{booking.temperatureClassName}</TableCell>
                  <TableCell>{booking.palletCount}</TableCell>
                  <TableCell>{booking.allocations.length} trip(s)</TableCell>
                  <TableCell>
                    <Badge variant={bookingStatusVariant(booking.status)}>{booking.status}</Badge>
                    {booking.riskStatus !== "normal" && (
                      <Badge variant="destructive">{booking.riskStatus.replace("_", " ")}</Badge>
                    )}
                  </TableCell>
                  <TableCell>{booking.latestArrivalAt.toLocaleString()}</TableCell>
                  <TableCell>
                    {booking.status !== "cancelled" &&
                      booking.status !== "delivered" &&
                      !booking.allocations.some((allocation) => allocation.rescued) && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={cancelBooking.isPending}
                          onClick={() =>
                            cancelBooking.mutate({
                              id: booking.id,
                              idempotencyKey: crypto.randomUUID(),
                            })
                          }
                        >
                          Cancel
                        </Button>
                      )}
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
