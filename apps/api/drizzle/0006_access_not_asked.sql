ALTER TABLE "maintenance_requests" ALTER COLUMN "entry_allowed" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "maintenance_requests" ALTER COLUMN "entry_allowed" DROP NOT NULL;--> statement-breakpoint
-- Requests reported before the app asked have no answer, so they read as "not asked".
UPDATE "maintenance_requests" SET "entry_allowed" = NULL WHERE "entry_allowed" = false AND "best_time" IS NULL;
