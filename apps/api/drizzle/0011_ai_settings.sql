CREATE TYPE "public"."ai_feature" AS ENUM('triage', 'duplicates', 'helpers');--> statement-breakpoint
CREATE TYPE "public"."ai_provider" AS ENUM('anthropic', 'openai', 'gemini', 'local');--> statement-breakpoint
ALTER TYPE "public"."role" ADD VALUE 'admin';--> statement-breakpoint
CREATE TABLE "ai_calls" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"feature" "ai_feature" NOT NULL,
	"provider" "ai_provider" NOT NULL,
	"model" text NOT NULL,
	"ok" boolean NOT NULL,
	"ms" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"provider" "ai_provider",
	"model" text DEFAULT 'claude-haiku-5-5' NOT NULL,
	"triage" boolean DEFAULT true NOT NULL,
	"duplicates" boolean DEFAULT true NOT NULL,
	"helpers" boolean DEFAULT true NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone,
	CONSTRAINT "ai_settings_single_row" CHECK ("ai_settings"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "duplicate_hints" (
	"request_id" uuid PRIMARY KEY NOT NULL,
	"candidate_id" uuid,
	"reason" text,
	"source" text,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_settings" ADD CONSTRAINT "ai_settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duplicate_hints" ADD CONSTRAINT "duplicate_hints_request_id_maintenance_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."maintenance_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duplicate_hints" ADD CONSTRAINT "duplicate_hints_candidate_id_maintenance_requests_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."maintenance_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_calls_created_idx" ON "ai_calls" USING btree ("created_at");