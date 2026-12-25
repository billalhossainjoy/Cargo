import type {
  IngestBreakdownRequest,
  IngestDelayRequest,
  IngestReadingRequest,
} from "@cargo/shared";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { tripsQuery, trucksQuery } from "@/features/trucks/api/trucks.queries";
import { postBreakdown, postDelay, postReading } from "../api/alerts.mutations";

// Scaled down for a live, clickable demo; the automated tests exercise the
// real BR-17/BR-20 figures, not this UI.
function defaultPredictedArrival(): string {
  const inTwoHours = new Date(Date.now() + 2 * 60 * 60_000);
  inTwoHours.setSeconds(0, 0);
  return inTwoHours.toISOString().slice(0, 16);
}

export function IotSimulator() {
  const { data: trucks } = useQuery(trucksQuery);
  const { data: trips } = useQuery(tripsQuery);

  const zoneOptions = useMemo(
    () =>
      trucks?.flatMap((truck) =>
        truck.zones.map((zone) => ({
          id: zone.id,
          label: `${truck.name} — ${zone.className} (${zone.status})`,
        })),
      ) ?? [],
    [trucks],
  );

  // --- Readings (BR-17, BR-18) ---
  const [readingZoneId, setReadingZoneId] = useState("");
  const [readingTemperature, setReadingTemperature] = useState(2);
  const [lastReadingRequest, setLastReadingRequest] = useState<IngestReadingRequest | null>(null);
  const [readingResult, setReadingResult] = useState<string | null>(null);
  const [readingBusy, setReadingBusy] = useState(false);

  async function sendReading() {
    setReadingBusy(true);
    try {
      const request: IngestReadingRequest = {
        messageId: crypto.randomUUID(),
        zoneId: readingZoneId,
        temperature: readingTemperature,
      };
      const { status, body } = await postReading(request);
      setLastReadingRequest(request);
      setReadingResult(
        status === 200
          ? `Ingested (${status}): ${JSON.stringify(body)}`
          : `Rejected (${status}): ${JSON.stringify(body)}`,
      );
    } finally {
      setReadingBusy(false);
    }
  }

  async function retryLastReading() {
    if (!lastReadingRequest) {
      return;
    }
    setReadingBusy(true);
    try {
      const { status, body } = await postReading(lastReadingRequest);
      setReadingResult(`Retried, same message id (${status}): ${JSON.stringify(body)}`);
    } finally {
      setReadingBusy(false);
    }
  }

  // --- Breakdowns (BR-17, R-9) ---
  const [breakdownTruckId, setBreakdownTruckId] = useState("");
  const [lastBreakdownRequest, setLastBreakdownRequest] = useState<IngestBreakdownRequest | null>(
    null,
  );
  const [breakdownResult, setBreakdownResult] = useState<string | null>(null);
  const [breakdownBusy, setBreakdownBusy] = useState(false);

  async function sendBreakdown() {
    setBreakdownBusy(true);
    try {
      const request: IngestBreakdownRequest = {
        messageId: crypto.randomUUID(),
        truckId: breakdownTruckId,
      };
      const { status, body } = await postBreakdown(request);
      setLastBreakdownRequest(request);
      setBreakdownResult(
        status === 200
          ? `Ingested (${status}): ${JSON.stringify(body)}`
          : `Rejected (${status}): ${JSON.stringify(body)}`,
      );
    } finally {
      setBreakdownBusy(false);
    }
  }

  async function retryLastBreakdown() {
    if (!lastBreakdownRequest) {
      return;
    }
    setBreakdownBusy(true);
    try {
      const { status, body } = await postBreakdown(lastBreakdownRequest);
      setBreakdownResult(`Retried, same message id (${status}): ${JSON.stringify(body)}`);
    } finally {
      setBreakdownBusy(false);
    }
  }

  // --- Delays (BR-20, BR-45, BR-50) ---
  const [delayTripId, setDelayTripId] = useState("");
  const [delayPredictedArrivalAt, setDelayPredictedArrivalAt] = useState(defaultPredictedArrival);
  const [lastDelayRequest, setLastDelayRequest] = useState<IngestDelayRequest | null>(null);
  const [delayResult, setDelayResult] = useState<string | null>(null);
  const [delayBusy, setDelayBusy] = useState(false);

  function formatDelayResult(status: number, body: unknown, prefix: string): string {
    if (status === 200 && body && typeof body === "object" && "atRiskBookingIds" in body) {
      const atRiskBookingIds = (body as { atRiskBookingIds: string[] }).atRiskBookingIds;
      const riskLine =
        atRiskBookingIds.length > 0
          ? `${atRiskBookingIds.length} booking(s) now at risk of a missed delivery: ${atRiskBookingIds.join(", ")}`
          : "No bookings at risk of a missed delivery.";
      return `${prefix} (${status}): ${JSON.stringify(body)}\n${riskLine}`;
    }
    return `${prefix} (${status}): ${JSON.stringify(body)}`;
  }

  async function sendDelay() {
    setDelayBusy(true);
    try {
      const request: IngestDelayRequest = {
        messageId: crypto.randomUUID(),
        tripId: delayTripId,
        predictedArrivalAt: new Date(delayPredictedArrivalAt),
      };
      const { status, body } = await postDelay(request);
      setLastDelayRequest(request);
      setDelayResult(formatDelayResult(status, body, status === 200 ? "Ingested" : "Rejected"));
    } finally {
      setDelayBusy(false);
    }
  }

  async function retryLastDelay() {
    if (!lastDelayRequest) {
      return;
    }
    setDelayBusy(true);
    try {
      const { status, body } = await postDelay(lastDelayRequest);
      setDelayResult(formatDelayResult(status, body, "Retried, same message id"));
    } finally {
      setDelayBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>IoT simulator</CardTitle>
        <CardDescription>
          Send readings, breakdowns, and delay events as if from the fleet's devices, then retry the
          same message with its original message id to demonstrate dedup (R-9).
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <div className="flex flex-col gap-3">
          <h3 className="font-medium text-sm">Temperature reading</h3>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Select value={readingZoneId} onValueChange={setReadingZoneId}>
              <SelectTrigger>
                <SelectValue placeholder="Zone" />
              </SelectTrigger>
              <SelectContent>
                {zoneOptions.map((zone) => (
                  <SelectItem key={zone.id} value={zone.id}>
                    {zone.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              type="number"
              step="0.1"
              placeholder="Temperature (°C)"
              value={readingTemperature}
              onChange={(e) => setReadingTemperature(Number(e.target.value))}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button disabled={!readingZoneId || readingBusy} onClick={sendReading}>
              Send reading
            </Button>
            <Button
              variant="outline"
              disabled={!lastReadingRequest || readingBusy}
              onClick={retryLastReading}
            >
              Retry last (same message id)
            </Button>
          </div>
          {readingResult && (
            <p className="whitespace-pre-line break-all text-muted-foreground text-xs">
              {readingResult}
            </p>
          )}
        </div>

        <Separator />

        <div className="flex flex-col gap-3">
          <h3 className="font-medium text-sm">Breakdown event</h3>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Select value={breakdownTruckId} onValueChange={setBreakdownTruckId}>
              <SelectTrigger>
                <SelectValue placeholder="Truck" />
              </SelectTrigger>
              <SelectContent>
                {trucks?.map((truck) => (
                  <SelectItem key={truck.id} value={truck.id}>
                    {truck.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button disabled={!breakdownTruckId || breakdownBusy} onClick={sendBreakdown}>
              Send breakdown
            </Button>
            <Button
              variant="outline"
              disabled={!lastBreakdownRequest || breakdownBusy}
              onClick={retryLastBreakdown}
            >
              Retry last (same message id)
            </Button>
          </div>
          {breakdownResult && (
            <p className="whitespace-pre-line break-all text-muted-foreground text-xs">
              {breakdownResult}
            </p>
          )}
        </div>

        <Separator />

        <div className="flex flex-col gap-3">
          <h3 className="font-medium text-sm">Delay event</h3>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Select value={delayTripId} onValueChange={setDelayTripId}>
              <SelectTrigger>
                <SelectValue placeholder="Trip" />
              </SelectTrigger>
              <SelectContent>
                {trips?.map((trip) => (
                  <SelectItem key={trip.id} value={trip.id}>
                    {trip.truckName} — {trip.originHubName} to {trip.destinationHubName} (
                    {trip.status})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              type="datetime-local"
              value={delayPredictedArrivalAt}
              onChange={(e) => setDelayPredictedArrivalAt(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button disabled={!delayTripId || delayBusy} onClick={sendDelay}>
              Send delay
            </Button>
            <Button
              variant="outline"
              disabled={!lastDelayRequest || delayBusy}
              onClick={retryLastDelay}
            >
              Retry last (same message id)
            </Button>
          </div>
          {delayResult && (
            <p className="whitespace-pre-line break-all text-muted-foreground text-xs">
              {delayResult}
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
