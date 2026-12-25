import { BookingsCard } from "../components/bookings-card";
import { ErpSimulator } from "../components/erp-simulator";

export function BookingsPage() {
  return (
    <div className="flex flex-col gap-6">
      <ErpSimulator />
      <BookingsCard />
    </div>
  );
}
