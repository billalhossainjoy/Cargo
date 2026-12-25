import { ConflictsCard, useLiveRescuePlanEvents } from "@/features/rescue";
import { EmergencyCasesCard } from "../components/emergency-cases-card";
import { IotSimulator } from "../components/iot-simulator";
import { useLiveCaseEvents } from "../hooks/use-live-case-events";

export function EmergencyCasesPage() {
  useLiveCaseEvents();
  useLiveRescuePlanEvents();

  return (
    <div className="flex flex-col gap-6">
      <IotSimulator />
      <EmergencyCasesCard />
      <ConflictsCard />
    </div>
  );
}
