import { useLiveTruckEvents } from "../hooks/use-live-truck-events";
import { HubsCard } from "./hubs-card";
import { TripsCard } from "./trips-card";
import { TrucksCard } from "./trucks-card";

export function TrucksOverview() {
  useLiveTruckEvents();

  return (
    <div className="flex flex-col gap-6">
      <HubsCard />
      <TrucksCard />
      <TripsCard />
    </div>
  );
}
