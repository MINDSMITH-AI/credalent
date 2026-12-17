CREATE TABLE "evidence"."github_proof" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"candidate_id" uuid NOT NULL,
	"account_id" bigint NOT NULL,
	"login" text NOT NULL,
	"proven_at" timestamp with time zone NOT NULL,
	CONSTRAINT "github_account_check" CHECK ("evidence"."github_proof"."account_id" between 1 and 9007199254740991 and "evidence"."github_proof"."login" ~ '^[a-z0-9]([a-z0-9]|-[a-z0-9]){0,38}$' and length("evidence"."github_proof"."login") <= 39)
);
--> statement-breakpoint
ALTER TABLE "evidence"."github_proof" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "evidence"."github_proof_state" (
	"workspace_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"state_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	CONSTRAINT "github_proof_state_workspace_id_request_id_pk" PRIMARY KEY("workspace_id","request_id"),
	CONSTRAINT "github_state_hash_check" CHECK ("evidence"."github_proof_state"."state_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "evidence"."github_proof_state" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "evidence"."reference_detail" (
	"workspace_id" uuid NOT NULL,
	"candidate_id" uuid NOT NULL,
	"source_id" uuid PRIMARY KEY NOT NULL,
	"job_id" uuid NOT NULL,
	"called_role" text NOT NULL,
	"relative_level" text NOT NULL,
	"overlap_from" text NOT NULL,
	"overlap_to" text NOT NULL,
	"origin" text NOT NULL,
	"claims" jsonb NOT NULL,
	CONSTRAINT "reference_role_check" CHECK ("evidence"."reference_detail"."called_role" in ('manager','peer','direct_report','client','other')),
	CONSTRAINT "reference_level_check" CHECK ("evidence"."reference_detail"."relative_level" in ('more_senior','same_level','more_junior')),
	CONSTRAINT "reference_origin_check" CHECK ("evidence"."reference_detail"."origin" in ('nominated','back_channel')),
	CONSTRAINT "reference_overlap_check" CHECK ("evidence"."reference_detail"."overlap_from" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' and "evidence"."reference_detail"."overlap_to" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' and "evidence"."reference_detail"."overlap_from" <= "evidence"."reference_detail"."overlap_to"),
	CONSTRAINT "reference_claims_check" CHECK (jsonb_typeof("evidence"."reference_detail"."claims") = 'array' and jsonb_array_length("evidence"."reference_detail"."claims") between 1 and 100)
);
--> statement-breakpoint
ALTER TABLE "evidence"."reference_detail" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "evidence"."merged_pull_request" ADD COLUMN "author_login" text;--> statement-breakpoint
ALTER TABLE "evidence"."repository_read" ADD COLUMN "login_matched" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "evidence"."repository_read" ADD COLUMN "login_from_proof" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "evidence"."github_proof" ADD CONSTRAINT "github_proof_state_fk" FOREIGN KEY ("workspace_id","request_id") REFERENCES "evidence"."github_proof_state"("workspace_id","request_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence"."github_proof_state" ADD CONSTRAINT "github_proof_state_request_fk" FOREIGN KEY ("workspace_id","request_id") REFERENCES "evidence"."request"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence"."reference_detail" ADD CONSTRAINT "reference_detail_source_fk" FOREIGN KEY ("workspace_id","source_id","candidate_id") REFERENCES "evidence"."source"("workspace_id","id","candidate_id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "github_proof_request_idx" ON "evidence"."github_proof" USING btree ("workspace_id","request_id");--> statement-breakpoint
CREATE INDEX "github_proof_candidate_idx" ON "evidence"."github_proof" USING btree ("workspace_id","candidate_id");--> statement-breakpoint
CREATE INDEX "reference_detail_candidate_idx" ON "evidence"."reference_detail" USING btree ("workspace_id","candidate_id","job_id");--> statement-breakpoint
CREATE POLICY "github_proof_tenant_isolation" ON "evidence"."github_proof" AS PERMISSIVE FOR ALL TO public USING ("evidence"."github_proof"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("evidence"."github_proof"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "github_proof_state_tenant_isolation" ON "evidence"."github_proof_state" AS PERMISSIVE FOR ALL TO public USING ("evidence"."github_proof_state"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("evidence"."github_proof_state"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "reference_detail_tenant_isolation" ON "evidence"."reference_detail" AS PERMISSIVE FOR ALL TO public USING ("evidence"."reference_detail"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("evidence"."reference_detail"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);