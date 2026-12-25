CREATE TYPE "public"."booking_status" AS ENUM('confirmed', 'in_transit', 'delivered', 'cancelled');--> statement-breakpoint
CREATE TABLE "booking_allocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"bookingId" uuid NOT NULL,
	"tripId" uuid NOT NULL,
	"zoneId" uuid NOT NULL,
	"palletCount" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bookings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customerName" text NOT NULL,
	"temperatureClassId" uuid NOT NULL,
	"palletCount" integer NOT NULL,
	"originHubId" uuid NOT NULL,
	"destinationHubId" uuid NOT NULL,
	"latestArrivalAt" timestamp with time zone NOT NULL,
	"erpOrderReference" text NOT NULL,
	"status" "booking_status" DEFAULT 'confirmed' NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"cancelledAt" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "trip_zone_capacity" (
	"tripId" uuid NOT NULL,
	"zoneId" uuid NOT NULL,
	"slotCount" integer NOT NULL,
	"bookedSlots" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "trip_zone_capacity_tripId_zoneId_pk" PRIMARY KEY("tripId","zoneId"),
	CONSTRAINT "trip_zone_capacity_within_bounds" CHECK ("trip_zone_capacity"."bookedSlots" >= 0 and "trip_zone_capacity"."bookedSlots" <= "trip_zone_capacity"."slotCount")
);
--> statement-breakpoint
CREATE TABLE "idempotency_keys" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"requestHash" text NOT NULL,
	"responseStatus" integer NOT NULL,
	"responseBody" jsonb NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "idempotency_keys_key_unique" UNIQUE("key")
);
--> statement-breakpoint
ALTER TABLE "booking_allocations" ADD CONSTRAINT "booking_allocations_bookingId_bookings_id_fk" FOREIGN KEY ("bookingId") REFERENCES "public"."bookings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_allocations" ADD CONSTRAINT "booking_allocations_tripId_trips_id_fk" FOREIGN KEY ("tripId") REFERENCES "public"."trips"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_allocations" ADD CONSTRAINT "booking_allocations_zoneId_zones_id_fk" FOREIGN KEY ("zoneId") REFERENCES "public"."zones"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_temperatureClassId_temperature_classes_id_fk" FOREIGN KEY ("temperatureClassId") REFERENCES "public"."temperature_classes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_originHubId_hubs_id_fk" FOREIGN KEY ("originHubId") REFERENCES "public"."hubs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_destinationHubId_hubs_id_fk" FOREIGN KEY ("destinationHubId") REFERENCES "public"."hubs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_zone_capacity" ADD CONSTRAINT "trip_zone_capacity_tripId_trips_id_fk" FOREIGN KEY ("tripId") REFERENCES "public"."trips"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_zone_capacity" ADD CONSTRAINT "trip_zone_capacity_zoneId_zones_id_fk" FOREIGN KEY ("zoneId") REFERENCES "public"."zones"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Backfills a full-capacity row for every trip/zone pair that was seeded
-- before this table existed (phase 2 databases). A no-op on a fresh
-- database, where no trips exist yet at migration time; seed.ts inserts
-- these rows itself for trips it creates afterward.
INSERT INTO "trip_zone_capacity" ("tripId", "zoneId", "slotCount", "bookedSlots")
SELECT "t"."id", "z"."id", "z"."slotCount", 0
FROM "trips" "t"
JOIN "zones" "z" ON "z"."truckId" = "t"."truckId"
ON CONFLICT ("tripId", "zoneId") DO NOTHING;