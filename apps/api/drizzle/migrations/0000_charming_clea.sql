CREATE TYPE "public"."audit_category" AS ENUM('booking', 'rejection', 'alert', 'fault', 'rescue_plan', 'ai_text', 'decision', 'losing_attempt');--> statement-breakpoint
CREATE TABLE "audit_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"occurredAt" timestamp with time zone DEFAULT now() NOT NULL,
	"category" "audit_category" NOT NULL,
	"entityType" text NOT NULL,
	"entityId" text NOT NULL,
	"summary" text NOT NULL,
	"payload" jsonb NOT NULL,
	"actor" text
);
--> statement-breakpoint
-- Append-only (decision 002): no row is ever changed or removed once written.
CREATE FUNCTION "audit_entries_block_mutation"() RETURNS trigger AS $$
BEGIN
	RAISE EXCEPTION 'audit_entries is append-only: % is not allowed', TG_OP;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER "audit_entries_no_update"
	BEFORE UPDATE ON "audit_entries"
	FOR EACH ROW EXECUTE FUNCTION "audit_entries_block_mutation"();--> statement-breakpoint
CREATE TRIGGER "audit_entries_no_delete"
	BEFORE DELETE ON "audit_entries"
	FOR EACH ROW EXECUTE FUNCTION "audit_entries_block_mutation"();
