import { TripStats } from "../components/trip-stats";
import { TripsCard } from "../components/trips-card";

export function TripsPage() {
  return (
    <div className="flex flex-col gap-6">
      <TripStats />
      <TripsCard />
    </div>
  );
}
