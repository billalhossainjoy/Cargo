import { bookingRejectionSchema, type CreateBookingRequest } from "@cargo/shared";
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
import { hubsQuery, trucksQuery } from "@/features/trucks/api/trucks.queries";
import { postBooking } from "../api/booking.mutations";

// Scaled down for a live, clickable demo; BR-16's exact 500-requests-for-
// 50-slots figure is exercised by the automated surge test, not this UI.
const SURGE_SIZE = 20;

function defaultLatestArrival(): string {
  const inFourHours = new Date(Date.now() + 4 * 60 * 60_000);
  inFourHours.setSeconds(0, 0);
  return inFourHours.toISOString().slice(0, 16);
}

export function ErpSimulator() {
  const { data: hubs } = useQuery(hubsQuery);
  const { data: trucks } = useQuery(trucksQuery);
  const classNames = useMemo(
    () => [...new Set(trucks?.flatMap((truck) => truck.zones.map((zone) => zone.className)) ?? [])],
    [trucks],
  );

  const [customerName, setCustomerName] = useState("Acme Pharma");
  const [temperatureClassName, setTemperatureClassName] = useState("");
  const [originHubId, setOriginHubId] = useState("");
  const [destinationHubId, setDestinationHubId] = useState("");
  const [palletCount, setPalletCount] = useState(5);
  const [latestArrivalAt, setLatestArrivalAt] = useState(defaultLatestArrival);

  const [lastRequest, setLastRequest] = useState<{
    request: CreateBookingRequest;
    idempotencyKey: string;
  } | null>(null);
  const [lastResult, setLastResult] = useState<string | null>(null);
  const [surgeResult, setSurgeResult] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const canSubmit = Boolean(
    temperatureClassName && originHubId && destinationHubId && palletCount > 0,
  );

  function buildRequest(erpOrderReference: string): CreateBookingRequest {
    return {
      customerName,
      temperatureClassName,
      palletCount,
      originHubId,
      destinationHubId,
      latestArrivalAt: new Date(latestArrivalAt),
      erpOrderReference,
    };
  }

  async function placeSingleBooking() {
    setIsBusy(true);
    setSurgeResult(null);
    try {
      const idempotencyKey = crypto.randomUUID();
      const request = buildRequest(`ERP-${idempotencyKey.slice(0, 8)}`);
      const { status, body } = await postBooking(request, idempotencyKey);
      setLastRequest({ request, idempotencyKey });
      setLastResult(
        status === 201
          ? `Confirmed (${status}): ${JSON.stringify(body)}`
          : `Not confirmed (${status}): ${JSON.stringify(body)}`,
      );
    } finally {
      setIsBusy(false);
    }
  }

  async function retryLastBooking() {
    if (!lastRequest) {
      return;
    }
    setIsBusy(true);
    try {
      const { status, body } = await postBooking(lastRequest.request, lastRequest.idempotencyKey);
      setLastResult(`Retried, same key (${status}): ${JSON.stringify(body)}`);
    } finally {
      setIsBusy(false);
    }
  }

  async function simulateSurge() {
    setIsBusy(true);
    setLastResult(null);
    try {
      const results = await Promise.all(
        Array.from({ length: SURGE_SIZE }, (_, i) => {
          const idempotencyKey = crypto.randomUUID();
          const request = buildRequest(`ERP-SURGE-${idempotencyKey.slice(0, 8)}-${i}`);
          return postBooking(request, idempotencyKey);
        }),
      );
      const confirmed = results.filter((result) => result.status === 201).length;
      const reasons = [
        ...new Set(
          results.flatMap(({ body }) => {
            const rejection = bookingRejectionSchema.safeParse(body);
            return rejection.success ? [rejection.data.error] : [];
          }),
        ),
      ];
      setSurgeResult(
        `${confirmed} of ${SURGE_SIZE} confirmed, ${SURGE_SIZE - confirmed} rejected — every request got an answer (BR-16).${
          reasons.length > 0 ? ` Reason: ${reasons.join("; ")}` : ""
        }`,
      );
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>ERP simulator</CardTitle>
        <CardDescription>
          Place a booking, retry it with the same idempotency key, or fire a surge of concurrent
          requests at the same route and class (R-9).
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Input
            placeholder="Customer name"
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
          />
          <Select value={temperatureClassName} onValueChange={setTemperatureClassName}>
            <SelectTrigger>
              <SelectValue placeholder="Temperature class" />
            </SelectTrigger>
            <SelectContent>
              {classNames.map((name) => (
                <SelectItem key={name} value={name}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={originHubId}
            onValueChange={(hubId) => {
              setOriginHubId(hubId);
              if (hubId === destinationHubId) {
                setDestinationHubId("");
              }
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder="Origin hub" />
            </SelectTrigger>
            <SelectContent>
              {hubs?.hubs.map((hub) => (
                <SelectItem key={hub.id} value={hub.id}>
                  {hub.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={destinationHubId} onValueChange={setDestinationHubId}>
            <SelectTrigger>
              <SelectValue placeholder="Destination hub" />
            </SelectTrigger>
            <SelectContent>
              {hubs?.hubs.map((hub) => (
                <SelectItem key={hub.id} value={hub.id} disabled={hub.id === originHubId}>
                  {hub.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            type="number"
            min={1}
            placeholder="Pallet count"
            value={palletCount}
            onChange={(e) => setPalletCount(Number(e.target.value))}
          />
          <Input
            type="datetime-local"
            value={latestArrivalAt}
            onChange={(e) => setLatestArrivalAt(e.target.value)}
          />
        </div>

        <div className="flex flex-wrap gap-2">
          <Button disabled={!canSubmit || isBusy} onClick={placeSingleBooking}>
            Place booking
          </Button>
          <Button variant="outline" disabled={!lastRequest || isBusy} onClick={retryLastBooking}>
            Retry last (same key)
          </Button>
          <Button variant="secondary" disabled={!canSubmit || isBusy} onClick={simulateSurge}>
            Simulate surge ({SURGE_SIZE} requests)
          </Button>
        </div>

        {lastResult && <p className="break-all text-muted-foreground text-xs">{lastResult}</p>}
        {surgeResult && <p className="text-muted-foreground text-xs">{surgeResult}</p>}
      </CardContent>
    </Card>
  );
}
