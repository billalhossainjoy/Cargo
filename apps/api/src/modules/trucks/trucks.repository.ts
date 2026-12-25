import type {
  DispatchersResponse,
  HubsResponse,
  TripsResponse,
  TrucksResponse,
} from "@cargo/shared";
import { eq } from "drizzle-orm";
import type { Db, DbLike } from "../../lib/db";
import { tripZoneCapacity } from "../booking/booking.schema";
import {
  dispatchers,
  hubDriveTimes,
  hubs,
  temperatureClasses,
  trips,
  trucks,
  zones,
} from "./trucks.schema";

/** BR-37: a dispatcher action's name must be one of the seeded list. */
export async function findDispatcherByName(tx: DbLike, name: string) {
  const [row] = await tx.select().from(dispatchers).where(eq(dispatchers.name, name));
  return row;
}

/** BR-37: the seeded list a dispatcher action's console form picks a name from. */
export async function listDispatchers(db: Db): Promise<DispatchersResponse> {
  return db.select().from(dispatchers);
}

export async function listHubs(db: Db): Promise<HubsResponse> {
  const [hubRows, driveTimeRows] = await Promise.all([
    db.select().from(hubs),
    db.select().from(hubDriveTimes),
  ]);
  return { hubs: hubRows, driveTimes: driveTimeRows };
}

export async function listTrucks(db: Db): Promise<TrucksResponse> {
  const [truckRows, zoneRows, classRows] = await Promise.all([
    db.select().from(trucks),
    db.select().from(zones),
    db.select().from(temperatureClasses),
  ]);
  const classNameById = new Map(classRows.map((row) => [row.id, row.name]));
  const zonesByTruck = new Map<string, TrucksResponse[number]["zones"]>();
  for (const zone of zoneRows) {
    const list = zonesByTruck.get(zone.truckId) ?? [];
    list.push({
      id: zone.id,
      temperatureClassId: zone.temperatureClassId,
      className: classNameById.get(zone.temperatureClassId) ?? zone.temperatureClassId,
      slotCount: zone.slotCount,
      status: zone.status,
    });
    zonesByTruck.set(zone.truckId, list);
  }

  return truckRows.map((truck) => ({
    id: truck.id,
    name: truck.name,
    standbyHubId: truck.standbyHubId,
    zones: zonesByTruck.get(truck.id) ?? [],
  }));
}

export async function listTrips(db: Db): Promise<TripsResponse> {
  const [tripRows, truckRows, hubRows, zoneRows, classRows, capacityRows] = await Promise.all([
    db.select().from(trips),
    db.select().from(trucks),
    db.select().from(hubs),
    db.select().from(zones),
    db.select().from(temperatureClasses),
    db.select().from(tripZoneCapacity),
  ]);
  const truckNameById = new Map(truckRows.map((row) => [row.id, row.name]));
  const hubNameById = new Map(hubRows.map((row) => [row.id, row.name]));
  const classNameById = new Map(classRows.map((row) => [row.id, row.name]));
  const zonesByTruck = new Map<string, typeof zoneRows>();
  for (const zone of zoneRows) {
    const list = zonesByTruck.get(zone.truckId) ?? [];
    list.push(zone);
    zonesByTruck.set(zone.truckId, list);
  }
  // BR-4, BR-10: free slots per trip/zone, now that bookings exist (Q-50).
  const bookedSlotsByTripZone = new Map(
    capacityRows.map((row) => [`${row.tripId}:${row.zoneId}`, row.bookedSlots]),
  );

  return tripRows.map((trip) => ({
    id: trip.id,
    truckId: trip.truckId,
    truckName: truckNameById.get(trip.truckId) ?? trip.truckId,
    originHubId: trip.originHubId,
    originHubName: hubNameById.get(trip.originHubId) ?? trip.originHubId,
    destinationHubId: trip.destinationHubId,
    destinationHubName: hubNameById.get(trip.destinationHubId) ?? trip.destinationHubId,
    departsAt: trip.departsAt,
    arrivesAt: trip.arrivesAt,
    status: trip.status,
    zones: (zonesByTruck.get(trip.truckId) ?? []).map((zone) => {
      const bookedSlots = bookedSlotsByTripZone.get(`${trip.id}:${zone.id}`) ?? 0;
      return {
        id: zone.id,
        className: classNameById.get(zone.temperatureClassId) ?? zone.temperatureClassId,
        slotCount: zone.slotCount,
        freeSlots: zone.slotCount - bookedSlots,
        status: zone.status,
      };
    }),
  }));
}
