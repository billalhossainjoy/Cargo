import { HubsCard } from "../components/hubs-card";
import { TruckStats } from "../components/truck-stats";
import { TrucksCard } from "../components/trucks-card";

export function TrucksPage() {
  return (
    <div className="flex flex-col gap-6">
      <TruckStats />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <TrucksCard />
        </div>
        <HubsCard />
      </div>
    </div>
  );
}
