ALTER TABLE "attachments" ADD COLUMN "idempotency_key" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "attachments_uploader_key_uq" ON "attachments" USING btree ("uploader_id","idempotency_key");