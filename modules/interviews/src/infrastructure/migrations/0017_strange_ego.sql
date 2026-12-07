CREATE TABLE "interviews"."time_offers" (
	"id" uuid NOT NULL,
	"interview_id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"interviewer_user_id" uuid NOT NULL,
	"times" timestamp with time zone[] NOT NULL,
	"token_hash" text NOT NULL,
	"channel" text NOT NULL,
	"offered_by" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"picked_at" timestamp with time zone,
	"undelivered_at" timestamp with time zone,
	CONSTRAINT "time_offers_id_key" UNIQUE("id"),
	CONSTRAINT "time_offers_token_hash_key" UNIQUE("token_hash"),
	CONSTRAINT "time_offers_times_check" CHECK (cardinality("interviews"."time_offers"."times") between 1 and 3),
	CONSTRAINT "time_offers_channel_check" CHECK ("interviews"."time_offers"."channel" in ('email', 'link')),
	CONSTRAINT "time_offers_token_hash_check" CHECK ("interviews"."time_offers"."token_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "interviews"."time_offers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "interviews"."time_offers" ADD CONSTRAINT "time_offers_interview_fk" FOREIGN KEY ("workspace_id","interview_id") REFERENCES "interviews"."interview"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "time_offers_tenant_isolation" ON "interviews"."time_offers" AS PERMISSIVE FOR ALL TO public USING ("interviews"."time_offers"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("interviews"."time_offers"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "time_offers_public_read" ON "interviews"."time_offers" AS PERMISSIVE FOR SELECT TO public USING (current_user = 'aivera_public' and "interviews"."time_offers"."token_hash" = nullif(current_setting('app.time_offer_token_hash', true), ''));