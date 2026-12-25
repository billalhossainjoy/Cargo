import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { Building2, PackageSearch, Snowflake, Truck } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { hubsQuery, tripsQuery, trucksQuery } from "../api/trucks.queries";

export function DashboardStats() {
  const { data: hubsData } = useQuery(hubsQuery);
  const { data: trucksData } = useQuery(trucksQuery);
  const { data: tripsData } = useQuery(tripsQuery);

  const standbyCount = trucksData?.filter((truck) => truck.standbyHubId).length;
  const inTransitCount = tripsData?.filter((trip) => trip.status === "in_transit").length;
  const failedZoneCount = trucksData
    ?.flatMap((truck) => truck.zones)
    .filter((zone) => zone.status === "failed").length;

  const stats: Array<{
    label: string;
    value: number | undefined;
    detail?: string;
    icon: typeof Building2;
    alert?: boolean;
  }> = [
    { label: "Hubs", value: hubsData?.hubs.length, icon: Building2 },
    {
      label: "Trucks",
      value: trucksData?.length,
      detail: standbyCount === undefined ? undefined : `${standbyCount} standing by`,
      icon: Truck,
    },
    {
      label: "Trips",
      value: tripsData?.length,
      detail: inTransitCount === undefined ? undefined : `${inTransitCount} in transit`,
      icon: PackageSearch,
    },
    {
      label: "Zones failed",
      value: failedZoneCount,
      icon: Snowflake,
      alert: Boolean(failedZoneCount),
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      {stats.map(({ label, value, detail, icon: Icon, alert }) => (
        <Card key={label}>
          <CardContent className="flex items-center gap-4">
            <div
              className={cn(
                "rounded-full p-2",
                alert ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground",
              )}
            >
              <Icon className="size-5" />
            </div>
            <div>
              <p className={cn("font-semibold text-2xl", alert && "text-destructive")}>
                {value ?? "—"}
              </p>
              <p className="text-muted-foreground text-xs">{label}</p>
              {detail && <p className="text-muted-foreground text-xs">{detail}</p>}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
