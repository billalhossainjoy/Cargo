CREATE TYPE "public"."explanation_text_status" AS ENUM('pending', 'ready', 'unavailable');--> statement-breakpoint
CREATE TYPE "public"."rescue_explanation_outcome" AS ENUM('full', 'partial', 'none');--> statement-breakpoint
CREATE TYPE "public"."rescue_explanation_status" AS ENUM('current', 'superseded');--> statement-breakpoint
CREATE TABLE "rescue_plan_explanations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"zoneAlertId" uuid NOT NULL,
	"rescuePlanId" uuid,
	"status" "rescue_explanation_status" DEFAULT 'current' NOT NULL,
	"outcome" "rescue_explanation_outcome" NOT NULL,
	"resultFingerprint" text NOT NULL,
	"textStatus" "explanation_text_status" DEFAULT 'pending' NOT NULL,
	"summary" text,
	"reason" text,
	"modelName" text NOT NULL,
	"generatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "rescue_plan_explanations" ADD CONSTRAINT "rescue_plan_explanations_zoneAlertId_zone_alerts_id_fk" FOREIGN KEY ("zoneAlertId") REFERENCES "public"."zone_alerts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rescue_plan_explanations" ADD CONSTRAINT "rescue_plan_explanations_rescuePlanId_rescue_plans_id_fk" FOREIGN KEY ("rescuePlanId") REFERENCES "public"."rescue_plans"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "rescue_plan_explanations_one_current_per_zone_alert" ON "rescue_plan_explanations" USING btree ("zoneAlertId") WHERE "rescue_plan_explanations"."status" = 'current';