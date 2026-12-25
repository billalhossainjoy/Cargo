ALTER TABLE "temperature_classes" ADD COLUMN "spoilageLimitMinutes" integer;--> statement-breakpoint
-- Backfills the spoilage limit (BR-21) for a database seeded before this
-- column existed (phase 2/3 databases). A no-op on a fresh database, where
-- seed.ts sets it directly on insert.
UPDATE "temperature_classes" SET "spoilageLimitMinutes" = 120 WHERE "name" = 'frozen' AND "spoilageLimitMinutes" IS NULL;--> statement-breakpoint
UPDATE "temperature_classes" SET "spoilageLimitMinutes" = 60 WHERE "name" = 'chilled' AND "spoilageLimitMinutes" IS NULL;