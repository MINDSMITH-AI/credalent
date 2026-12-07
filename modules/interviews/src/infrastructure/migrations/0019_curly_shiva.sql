CREATE TABLE "interviews"."candidate_links" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"interview_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"guidelines_read_at" timestamp with time zone,
	"guidelines_version" text,
	CONSTRAINT "candidate_links_token_hash_key" UNIQUE("token_hash"),
	CONSTRAINT "candidate_links_token_hash_check" CHECK ("interviews"."candidate_links"."token_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "candidate_links_guidelines_check" CHECK (("interviews"."candidate_links"."guidelines_read_at" is null) = ("interviews"."candidate_links"."guidelines_version" is null))
);
--> statement-breakpoint
ALTER TABLE "interviews"."candidate_links" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "interviews"."candidate_links" ADD CONSTRAINT "candidate_links_interview_fk" FOREIGN KEY ("workspace_id","interview_id") REFERENCES "interviews"."interview"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "candidate_links_interview_idx" ON "interviews"."candidate_links" USING btree ("workspace_id","interview_id");--> statement-breakpoint
CREATE POLICY "candidate_links_tenant_isolation" ON "interviews"."candidate_links" AS PERMISSIVE FOR ALL TO public USING ("interviews"."candidate_links"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("interviews"."candidate_links"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "candidate_links_public_read" ON "interviews"."candidate_links" AS PERMISSIVE FOR SELECT TO public USING (current_user = 'aivera_public' and "interviews"."candidate_links"."token_hash" = nullif(current_setting('app.candidate_link_token_hash', true), ''));