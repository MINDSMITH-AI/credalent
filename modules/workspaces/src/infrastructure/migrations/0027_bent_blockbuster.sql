CREATE TABLE "workspaces"."support_access" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"operator_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"support_request_id" uuid,
	"status" text NOT NULL,
	"requested_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"answered_by" uuid,
	"answered_at" timestamp with time zone,
	"ended_by" uuid,
	"ended_at" timestamp with time zone,
	CONSTRAINT "support_access_status_check" CHECK ("workspaces"."support_access"."status" in ('requested', 'approved', 'refused', 'ended', 'lapsed')),
	CONSTRAINT "support_access_reason_check" CHECK (char_length("workspaces"."support_access"."reason") between 1 and 500),
	CONSTRAINT "support_access_approval_check" CHECK ("workspaces"."support_access"."status" <> 'approved' or ("workspaces"."support_access"."answered_by" is not null and "workspaces"."support_access"."answered_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "workspaces"."support_access" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workspaces"."support_access" ADD CONSTRAINT "support_access_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"."workspace"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "support_access_open_idx" ON "workspaces"."support_access" USING btree ("workspace_id") WHERE "workspaces"."support_access"."status" in ('requested', 'approved');--> statement-breakpoint
CREATE INDEX "support_access_workspace_idx" ON "workspaces"."support_access" USING btree ("workspace_id","requested_at");--> statement-breakpoint
CREATE POLICY "support_access_tenant_isolation" ON "workspaces"."support_access" AS PERMISSIVE FOR ALL TO public USING ("workspaces"."support_access"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("workspaces"."support_access"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
-- AIV-P5-060, hand-written: Drizzle enables row-level security but does not force it (ADR-005).
ALTER TABLE "workspaces"."support_access" FORCE ROW LEVEL SECURITY;
