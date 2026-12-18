ALTER TYPE "public"."audit_action" ADD VALUE 'ai_key_saved';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'ai_key_removed';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'ai_model_downloaded';--> statement-breakpoint
CREATE TABLE "ai_provider_keys" (
	"provider" "ai_provider" PRIMARY KEY NOT NULL,
	"ciphertext" text NOT NULL,
	"last4" text NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_provider_keys" ADD CONSTRAINT "ai_provider_keys_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;