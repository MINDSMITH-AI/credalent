-- AIV-P2-218 (ADR-029, "Settled while building asking to join"): the domain whose people may ask, and their requests.
-- Edited after generation: FORCE row-level security on the new tables (Drizzle emits ENABLE only, ADR-005).
-- Expand only (ADR-004 point 3): two new tables the previous image never reads; both go with their workspace by cascade,
-- so its purge of a synthetic workspace still works.
CREATE TABLE "workspaces"."join_domain" (
	"workspace_id" uuid PRIMARY KEY NOT NULL,
	"domain" text NOT NULL,
	"turned_on_by" uuid NOT NULL,
	"turned_on_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "join_domain_domain_check" CHECK ("workspaces"."join_domain"."domain" <> '' and "workspaces"."join_domain"."domain" = lower("workspaces"."join_domain"."domain"))
);
--> statement-breakpoint
ALTER TABLE "workspaces"."join_domain" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "workspaces"."join_request" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"asked_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"answered_by" uuid,
	"answered_at" timestamp with time zone,
	CONSTRAINT "join_request_status_check" CHECK ("workspaces"."join_request"."status" in ('open', 'accepted', 'declined', 'ended')),
	CONSTRAINT "join_request_answer_check" CHECK (("workspaces"."join_request"."status" = 'open') = ("workspaces"."join_request"."answered_by" is null) and ("workspaces"."join_request"."status" = 'open') = ("workspaces"."join_request"."answered_at" is null))
);
--> statement-breakpoint
ALTER TABLE "workspaces"."join_request" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workspaces"."join_domain" ADD CONSTRAINT "join_domain_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspaces"."join_request" ADD CONSTRAINT "join_request_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "join_domain_domain_idx" ON "workspaces"."join_domain" USING btree ("domain");--> statement-breakpoint
CREATE UNIQUE INDEX "join_request_one_open" ON "workspaces"."join_request" USING btree ("workspace_id","user_id") WHERE "workspaces"."join_request"."status" = 'open';--> statement-breakpoint
CREATE POLICY "join_domain_tenant_isolation" ON "workspaces"."join_domain" AS PERMISSIVE FOR ALL TO public USING ("workspaces"."join_domain"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("workspaces"."join_domain"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "join_domain_own_read" ON "workspaces"."join_domain" AS PERMISSIVE FOR SELECT TO "aivera_app" USING ("workspaces"."join_domain"."domain" = nullif(current_setting('app.join_domain', true), ''));--> statement-breakpoint
CREATE POLICY "join_request_tenant_isolation" ON "workspaces"."join_request" AS PERMISSIVE FOR ALL TO public USING ("workspaces"."join_request"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("workspaces"."join_request"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "workspaces"."join_domain" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workspaces"."join_request" FORCE ROW LEVEL SECURITY;
