import { EmergencyCasesCard } from "../components/emergency-cases-card";
import { IotSimulator } from "../components/iot-simulator";
import { useLiveCaseEvents } from "../hooks/use-live-case-events";

export function EmergencyCasesPage() {
  useLiveCaseEvents();

  return (
    <div className="flex flex-col gap-6">
      <IotSimulator />
      <EmergencyCasesCard />
    </div>
  );
}
