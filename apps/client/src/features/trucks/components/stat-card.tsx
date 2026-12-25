import { cn } from "cn";
import type { LucideIcon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";

export interface Stat {
  label: string;
  value: number | undefined;
  detail?: string;
  icon: LucideIcon;
  alert?: boolean;
}

export function StatGrid({ stats }: { stats: Stat[] }) {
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
