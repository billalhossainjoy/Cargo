import { useLiveTruckEvents } from "../hooks/use-live-truck-events";
import { DashboardStats } from "./dashboard-stats";
import { HubsCard } from "./hubs-card";
import { TripsCard } from "./trips-card";
import { TrucksCard } from "./trucks-card";

export function TrucksOverview() {
  useLiveTruckEvents();

  return (
    <div className="flex flex-col gap-6">
      <DashboardStats />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <TrucksCard />
        </div>
        <HubsCard />
      </div>
      <TripsCard />
    </div>
  );
}
