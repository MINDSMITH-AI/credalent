CREATE TABLE "interviews"."teams_connections" (
	"workspace_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"tenant_id" uuid NOT NULL,
	"object_id" uuid NOT NULL,
	"organisation" text,
	"sealed_refresh_token" text NOT NULL,
	"connected_at" timestamp with time zone NOT NULL,
	CONSTRAINT "teams_connections_workspace_id_user_id_pk" PRIMARY KEY("workspace_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "interviews"."teams_connections" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "teams_connections_tenant_isolation" ON "interviews"."teams_connections" AS PERMISSIVE FOR ALL TO public USING ("interviews"."teams_connections"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("interviews"."teams_connections"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);