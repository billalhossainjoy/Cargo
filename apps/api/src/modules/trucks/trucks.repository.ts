import type { HubsResponse, TripsResponse, TrucksResponse } from "@cargo/shared";
import type { Db } from "../../lib/db";
import { hubDriveTimes, hubs, temperatureClasses, trips, trucks, zones } from "./trucks.schema";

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
  const [tripRows, truckRows, hubRows, zoneRows, classRows] = await Promise.all([
    db.select().from(trips),
    db.select().from(trucks),
    db.select().from(hubs),
    db.select().from(zones),
    db.select().from(temperatureClasses),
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
    zones: (zonesByTruck.get(trip.truckId) ?? []).map((zone) => ({
      id: zone.id,
      className: classNameById.get(zone.temperatureClassId) ?? zone.temperatureClassId,
      slotCount: zone.slotCount,
      // BR-4: free slots per trip/zone; always full in phase 2 (Q-50).
      freeSlots: zone.slotCount,
      status: zone.status,
    })),
  }));
}
