ALTER TYPE "public"."audit_action" ADD VALUE 'staff_invited';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'staff_buildings_changed';--> statement-breakpoint
CREATE TABLE "user_preferences" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"default_building_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "invites" ALTER COLUMN "unit_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "invites" ADD COLUMN "role" "role" DEFAULT 'tenant' NOT NULL;--> statement-breakpoint
ALTER TABLE "invites" ADD COLUMN "building_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_default_building_id_buildings_id_fk" FOREIGN KEY ("default_building_id") REFERENCES "public"."buildings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invites" ADD CONSTRAINT "invites_unit_for_tenants" CHECK (("invites"."role" = 'tenant') = ("invites"."unit_id" is not null));