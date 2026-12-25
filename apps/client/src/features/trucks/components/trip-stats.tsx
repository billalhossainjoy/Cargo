import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, PackageSearch, Route } from "lucide-react";
import { tripsQuery } from "../api/trucks.queries";
import { type Stat, StatGrid } from "./stat-card";

export function TripStats() {
  const { data: tripsData } = useQuery(tripsQuery);

  const inTransitCount = tripsData?.filter((trip) => trip.status === "in_transit").length;
  const brokenDownCount = tripsData?.filter((trip) => trip.status === "broken_down").length;

  const stats: Stat[] = [
    { label: "Trips", value: tripsData?.length, icon: Route },
    { label: "In transit", value: inTransitCount, icon: PackageSearch },
    {
      label: "Broken down",
      value: brokenDownCount,
      icon: AlertTriangle,
      alert: Boolean(brokenDownCount),
    },
  ];

  return <StatGrid stats={stats} />;
}
