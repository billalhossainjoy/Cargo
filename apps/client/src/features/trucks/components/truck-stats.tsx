import { useQuery } from "@tanstack/react-query";
import { Building2, Snowflake, Truck } from "lucide-react";
import { hubsQuery, trucksQuery } from "../api/trucks.queries";
import { type Stat, StatGrid } from "./stat-card";

export function TruckStats() {
  const { data: hubsData } = useQuery(hubsQuery);
  const { data: trucksData } = useQuery(trucksQuery);

  const standbyCount = trucksData?.filter((truck) => truck.standbyHubId).length;
  const failedZoneCount = trucksData
    ?.flatMap((truck) => truck.zones)
    .filter((zone) => zone.status === "failed").length;

  const stats: Stat[] = [
    { label: "Hubs", value: hubsData?.hubs.length, icon: Building2 },
    {
      label: "Trucks",
      value: trucksData?.length,
      detail: standbyCount === undefined ? undefined : `${standbyCount} standing by`,
      icon: Truck,
    },
    {
      label: "Zones failed",
      value: failedZoneCount,
      icon: Snowflake,
      alert: Boolean(failedZoneCount),
    },
  ];

  return <StatGrid stats={stats} />;
}
