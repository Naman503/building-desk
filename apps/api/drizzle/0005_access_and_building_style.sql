CREATE TYPE "public"."best_time" AS ENUM('morning', 'afternoon', 'evening', 'any');--> statement-breakpoint
CREATE TYPE "public"."building_style" AS ENUM('lowrise', 'block', 'tower');--> statement-breakpoint
ALTER TABLE "buildings" ADD COLUMN "style" "building_style" DEFAULT 'block' NOT NULL;--> statement-breakpoint
ALTER TABLE "maintenance_requests" ADD COLUMN "entry_allowed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "maintenance_requests" ADD COLUMN "best_time" "best_time";