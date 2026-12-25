CREATE TYPE "public"."emergency_case_status" AS ENUM('open', 'closed');--> statement-breakpoint
CREATE TYPE "public"."iot_message_type" AS ENUM('reading', 'breakdown', 'delay');--> statement-breakpoint
CREATE TYPE "public"."zone_alert_status" AS ENUM('open', 'cleared');--> statement-breakpoint
CREATE TYPE "public"."zone_alert_type" AS ENUM('warning', 'cooling_failure');--> statement-breakpoint
CREATE TABLE "emergency_cases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"truckId" uuid NOT NULL,
	"status" "emergency_case_status" DEFAULT 'open' NOT NULL,
	"openedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"closedAt" timestamp with time zone,
	"closedBy" text,
	"closeReason" text
);
--> statement-breakpoint
CREATE TABLE "iot_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"messageId" text NOT NULL,
	"messageType" "iot_message_type" NOT NULL,
	"zoneId" uuid,
	"truckId" uuid,
	"tripId" uuid,
	"payloadHash" text NOT NULL,
	"processedAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "iot_messages_messageId_unique" UNIQUE("messageId"),
	CONSTRAINT "iot_messages_target_matches_type" CHECK (
        ("iot_messages"."messageType" = 'reading' and "iot_messages"."zoneId" is not null and "iot_messages"."truckId" is null and "iot_messages"."tripId" is null)
        or ("iot_messages"."messageType" = 'breakdown' and "iot_messages"."truckId" is not null and "iot_messages"."zoneId" is null and "iot_messages"."tripId" is null)
        or ("iot_messages"."messageType" = 'delay' and "iot_messages"."tripId" is not null and "iot_messages"."zoneId" is null and "iot_messages"."truckId" is null)
      )
);
--> statement-breakpoint
CREATE TABLE "zone_alerts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"caseId" uuid NOT NULL,
	"zoneId" uuid NOT NULL,
	"type" "zone_alert_type" DEFAULT 'warning' NOT NULL,
	"status" "zone_alert_status" DEFAULT 'open' NOT NULL,
	"openedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"clearedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "zone_no_signal_warnings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"caseId" uuid NOT NULL,
	"zoneId" uuid NOT NULL,
	"openedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"clearedAt" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN "predictedArrivalAt" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN "brokenDownAt" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN "resolvedAt" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN "resolvedBy" text;--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN "resolveReason" text;--> statement-breakpoint
ALTER TABLE "zones" ADD COLUMN "lastReadingAt" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "emergency_cases" ADD CONSTRAINT "emergency_cases_truckId_trucks_id_fk" FOREIGN KEY ("truckId") REFERENCES "public"."trucks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iot_messages" ADD CONSTRAINT "iot_messages_zoneId_zones_id_fk" FOREIGN KEY ("zoneId") REFERENCES "public"."zones"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iot_messages" ADD CONSTRAINT "iot_messages_truckId_trucks_id_fk" FOREIGN KEY ("truckId") REFERENCES "public"."trucks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iot_messages" ADD CONSTRAINT "iot_messages_tripId_trips_id_fk" FOREIGN KEY ("tripId") REFERENCES "public"."trips"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "zone_alerts" ADD CONSTRAINT "zone_alerts_caseId_emergency_cases_id_fk" FOREIGN KEY ("caseId") REFERENCES "public"."emergency_cases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "zone_alerts" ADD CONSTRAINT "zone_alerts_zoneId_zones_id_fk" FOREIGN KEY ("zoneId") REFERENCES "public"."zones"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "zone_no_signal_warnings" ADD CONSTRAINT "zone_no_signal_warnings_caseId_emergency_cases_id_fk" FOREIGN KEY ("caseId") REFERENCES "public"."emergency_cases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "zone_no_signal_warnings" ADD CONSTRAINT "zone_no_signal_warnings_zoneId_zones_id_fk" FOREIGN KEY ("zoneId") REFERENCES "public"."zones"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "emergency_cases_one_open_per_truck" ON "emergency_cases" USING btree ("truckId") WHERE "emergency_cases"."status" = 'open';--> statement-breakpoint
CREATE UNIQUE INDEX "zone_alerts_one_open_per_zone" ON "zone_alerts" USING btree ("zoneId") WHERE "zone_alerts"."status" = 'open';--> statement-breakpoint
CREATE UNIQUE INDEX "zone_no_signal_warnings_one_open_per_zone" ON "zone_no_signal_warnings" USING btree ("zoneId") WHERE "zone_no_signal_warnings"."clearedAt" is null;