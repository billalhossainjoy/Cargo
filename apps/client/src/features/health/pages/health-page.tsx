import { HealthCard } from "../components/health-card";

export function HealthPage() {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 p-8">
      <h1 className="font-semibold text-2xl">Cargo Operations Console</h1>
      <HealthCard />
    </main>
  );
}
