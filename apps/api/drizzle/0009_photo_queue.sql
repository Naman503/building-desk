CREATE TYPE "public"."photo_status" AS ENUM('processing', 'ready');--> statement-breakpoint
ALTER TABLE "attachments" ADD COLUMN "status" "photo_status" DEFAULT 'ready' NOT NULL;--> statement-breakpoint
CREATE INDEX "attachments_processing_idx" ON "attachments" USING btree ("created_at") WHERE "attachments"."status" = 'processing';