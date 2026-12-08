CREATE TABLE "candidate_accounts"."link_code" (
	"id" uuid PRIMARY KEY NOT NULL,
	"account_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"workspace_candidate_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"sent_at" timestamp with time zone NOT NULL,
	"code_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"used_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "candidate_accounts"."link_code" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "candidate_accounts"."link_code" ADD CONSTRAINT "link_code_account_id_account_identity_user_id_fk" FOREIGN KEY ("account_id") REFERENCES "candidate_accounts"."account"("identity_user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "link_code_account_idx" ON "candidate_accounts"."link_code" USING btree ("account_id");--> statement-breakpoint
CREATE POLICY "link_code_owner_isolation" ON "candidate_accounts"."link_code" AS PERMISSIVE FOR ALL TO public USING ("candidate_accounts"."link_code"."account_id" = nullif(current_setting('app.candidate_account_id', true), '')::uuid) WITH CHECK ("candidate_accounts"."link_code"."account_id" = nullif(current_setting('app.candidate_account_id', true), '')::uuid);--> statement-breakpoint
-- Drizzle emits ENABLE but not FORCE row-level security (ADR-009).
ALTER TABLE "candidate_accounts"."link_code" FORCE ROW LEVEL SECURITY;
