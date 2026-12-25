CREATE TYPE "public"."risk_status" AS ENUM('normal', 'at_risk', 'lost');--> statement-breakpoint
CREATE TYPE "public"."decision_action" AS ENUM('approve', 'reject', 'override');--> statement-breakpoint
CREATE TYPE "public"."decision_outcome" AS ENUM('applied', 'lost_race');--> statement-breakpoint
CREATE TABLE "rescue_decisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"zoneAlertId" uuid NOT NULL,
	"rescuePlanId" uuid,
	"action" "decision_action" NOT NULL,
	"outcome" "decision_outcome" NOT NULL,
	"dispatcherName" text NOT NULL,
	"reason" text,
	"conflictReason" text,
	"seenVersion" integer NOT NULL,
	"decidedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rescue_legs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"decisionId" uuid NOT NULL,
	"truckId" uuid NOT NULL,
	"tripId" uuid NOT NULL,
	"zoneId" uuid NOT NULL,
	"palletCount" integer NOT NULL,
	"transferConfirmedAt" timestamp with time zone,
	"transferConfirmedBy" text
);
--> statement-breakpoint
CREATE TABLE "rescue_states" (
	"zoneAlertId" uuid PRIMARY KEY NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"resultKey" text
);
--> statement-breakpoint
ALTER TABLE "audit_entries" ADD COLUMN "caseId" uuid;--> statement-breakpoint
ALTER TABLE "booking_allocations" ADD COLUMN "riskStatus" "risk_status" DEFAULT 'normal' NOT NULL;--> statement-breakpoint
ALTER TABLE "booking_allocations" ADD COLUMN "rescueLegId" uuid;--> statement-breakpoint
ALTER TABLE "rescue_plans" ADD COLUMN "rejectedAt" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN "isRescueTrip" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN "rescueAssigned" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "rescue_decisions" ADD CONSTRAINT "rescue_decisions_zoneAlertId_zone_alerts_id_fk" FOREIGN KEY ("zoneAlertId") REFERENCES "public"."zone_alerts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rescue_legs" ADD CONSTRAINT "rescue_legs_decisionId_rescue_decisions_id_fk" FOREIGN KEY ("decisionId") REFERENCES "public"."rescue_decisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rescue_legs" ADD CONSTRAINT "rescue_legs_truckId_trucks_id_fk" FOREIGN KEY ("truckId") REFERENCES "public"."trucks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rescue_legs" ADD CONSTRAINT "rescue_legs_tripId_trips_id_fk" FOREIGN KEY ("tripId") REFERENCES "public"."trips"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rescue_legs" ADD CONSTRAINT "rescue_legs_zoneId_zones_id_fk" FOREIGN KEY ("zoneId") REFERENCES "public"."zones"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rescue_states" ADD CONSTRAINT "rescue_states_zoneAlertId_zone_alerts_id_fk" FOREIGN KEY ("zoneAlertId") REFERENCES "public"."zone_alerts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_allocations" ADD CONSTRAINT "booking_allocations_rescueLegId_rescue_legs_id_fk" FOREIGN KEY ("rescueLegId") REFERENCES "public"."rescue_legs"("id") ON DELETE no action ON UPDATE no action;