import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { healthQuery } from "../api/health.queries";

function StatusRow({ label, up }: { label: string; up: boolean }) {
  return (
    <div className="flex items-center justify-between">
      <span>{label}</span>
      <Badge variant={up ? "secondary" : "destructive"}>{up ? "Healthy" : "Down"}</Badge>
    </div>
  );
}

export function HealthCard() {
  const { data, isPending, isError } = useQuery(healthQuery);

  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>System health</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {isPending && <p className="text-muted-foreground">Checking…</p>}
        {isError && <p className="text-destructive">The API is unreachable.</p>}
        {!isError && data && (
          <>
            <StatusRow label="API" up />
            <StatusRow label="Database" up={data.database === "up"} />
          </>
        )}
      </CardContent>
    </Card>
  );
}
