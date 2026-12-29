CREATE TABLE "candidate_accounts"."data_request" (
	"id" uuid PRIMARY KEY NOT NULL,
	"account_id" uuid NOT NULL,
	"description" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "candidate_accounts"."data_request" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "candidate_accounts"."data_request" ADD CONSTRAINT "data_request_account_id_account_identity_user_id_fk" FOREIGN KEY ("account_id") REFERENCES "candidate_accounts"."account"("identity_user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "data_request_account_idx" ON "candidate_accounts"."data_request" USING btree ("account_id");--> statement-breakpoint
CREATE POLICY "data_request_owner_isolation" ON "candidate_accounts"."data_request" AS PERMISSIVE FOR ALL TO public USING ("candidate_accounts"."data_request"."account_id" = nullif(current_setting('app.candidate_account_id', true), '')::uuid) WITH CHECK ("candidate_accounts"."data_request"."account_id" = nullif(current_setting('app.candidate_account_id', true), '')::uuid);