CREATE TYPE "public"."rescue_plan_status" AS ENUM('current', 'superseded');--> statement-breakpoint
CREATE TABLE "rescue_plan_legs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"rescuePlanId" uuid NOT NULL,
	"truckId" uuid NOT NULL,
	"tripId" uuid,
	"zoneId" uuid NOT NULL,
	"palletCount" integer NOT NULL,
	"driveTimeMinutes" integer NOT NULL,
	"deliversAt" timestamp with time zone NOT NULL,
	"late" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rescue_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"zoneAlertId" uuid NOT NULL,
	"status" "rescue_plan_status" DEFAULT 'current' NOT NULL,
	"generatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"fullyCovered" boolean NOT NULL,
	"reachMinutes" integer NOT NULL,
	"truckCount" integer NOT NULL,
	"late" boolean NOT NULL
);
--> statement-breakpoint
ALTER TABLE "rescue_plan_legs" ADD CONSTRAINT "rescue_plan_legs_rescuePlanId_rescue_plans_id_fk" FOREIGN KEY ("rescuePlanId") REFERENCES "public"."rescue_plans"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rescue_plan_legs" ADD CONSTRAINT "rescue_plan_legs_truckId_trucks_id_fk" FOREIGN KEY ("truckId") REFERENCES "public"."trucks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rescue_plan_legs" ADD CONSTRAINT "rescue_plan_legs_tripId_trips_id_fk" FOREIGN KEY ("tripId") REFERENCES "public"."trips"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rescue_plan_legs" ADD CONSTRAINT "rescue_plan_legs_zoneId_zones_id_fk" FOREIGN KEY ("zoneId") REFERENCES "public"."zones"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rescue_plans" ADD CONSTRAINT "rescue_plans_zoneAlertId_zone_alerts_id_fk" FOREIGN KEY ("zoneAlertId") REFERENCES "public"."zone_alerts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "rescue_plans_one_current_per_zone_alert" ON "rescue_plans" USING btree ("zoneAlertId") WHERE "rescue_plans"."status" = 'current';