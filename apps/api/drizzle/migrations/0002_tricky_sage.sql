CREATE TYPE "public"."trip_status" AS ENUM('scheduled', 'in_transit', 'completed', 'broken_down');--> statement-breakpoint
CREATE TYPE "public"."zone_status" AS ENUM('ok', 'failed');--> statement-breakpoint
CREATE TABLE "dispatchers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "dispatchers_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "hub_drive_times" (
	"fromHubId" uuid NOT NULL,
	"toHubId" uuid NOT NULL,
	"minutes" integer NOT NULL,
	CONSTRAINT "hub_drive_times_fromHubId_toHubId_pk" PRIMARY KEY("fromHubId","toHubId")
);
--> statement-breakpoint
CREATE TABLE "hubs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "hubs_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "temperature_classes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"setPoint" integer,
	"minTemp" integer,
	"maxTemp" integer,
	CONSTRAINT "temperature_classes_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "trips" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"truckId" uuid NOT NULL,
	"originHubId" uuid NOT NULL,
	"destinationHubId" uuid NOT NULL,
	"departsAt" timestamp with time zone NOT NULL,
	"arrivesAt" timestamp with time zone NOT NULL,
	"status" "trip_status" DEFAULT 'scheduled' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trucks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"standbyHubId" uuid,
	CONSTRAINT "trucks_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "zones" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"truckId" uuid NOT NULL,
	"temperatureClassId" uuid NOT NULL,
	"slotCount" integer NOT NULL,
	"status" "zone_status" DEFAULT 'ok' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "hub_drive_times" ADD CONSTRAINT "hub_drive_times_fromHubId_hubs_id_fk" FOREIGN KEY ("fromHubId") REFERENCES "public"."hubs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_drive_times" ADD CONSTRAINT "hub_drive_times_toHubId_hubs_id_fk" FOREIGN KEY ("toHubId") REFERENCES "public"."hubs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trips" ADD CONSTRAINT "trips_truckId_trucks_id_fk" FOREIGN KEY ("truckId") REFERENCES "public"."trucks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trips" ADD CONSTRAINT "trips_originHubId_hubs_id_fk" FOREIGN KEY ("originHubId") REFERENCES "public"."hubs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trips" ADD CONSTRAINT "trips_destinationHubId_hubs_id_fk" FOREIGN KEY ("destinationHubId") REFERENCES "public"."hubs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trucks" ADD CONSTRAINT "trucks_standbyHubId_hubs_id_fk" FOREIGN KEY ("standbyHubId") REFERENCES "public"."hubs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "zones" ADD CONSTRAINT "zones_truckId_trucks_id_fk" FOREIGN KEY ("truckId") REFERENCES "public"."trucks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "zones" ADD CONSTRAINT "zones_temperatureClassId_temperature_classes_id_fk" FOREIGN KEY ("temperatureClassId") REFERENCES "public"."temperature_classes"("id") ON DELETE no action ON UPDATE no action;