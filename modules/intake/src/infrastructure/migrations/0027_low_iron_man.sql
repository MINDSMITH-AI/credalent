CREATE TABLE "intake"."outlook_connections" (
	"workspace_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"sealed_refresh_token" text,
	"connected_at" timestamp with time zone NOT NULL,
	CONSTRAINT "outlook_connections_workspace_id_user_id_pk" PRIMARY KEY("workspace_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "intake"."outlook_connections" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "outlook_connections_tenant_isolation" ON "intake"."outlook_connections" AS PERMISSIVE FOR ALL TO public USING ("intake"."outlook_connections"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("intake"."outlook_connections"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);