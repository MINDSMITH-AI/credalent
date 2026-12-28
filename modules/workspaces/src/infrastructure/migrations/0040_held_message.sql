CREATE TABLE "workspaces"."held_message" (
	"queue" text NOT NULL,
	"message_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"envelope" jsonb NOT NULL,
	"held_at" timestamp with time zone NOT NULL,
	CONSTRAINT "held_message_queue_message_id_pk" PRIMARY KEY("queue","message_id")
);
--> statement-breakpoint
ALTER TABLE "workspaces"."held_message" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "held_message_workspace_idx" ON "workspaces"."held_message" USING btree ("workspace_id","message_id");--> statement-breakpoint
CREATE POLICY "held_message_tenant_isolation" ON "workspaces"."held_message" AS PERMISSIVE FOR ALL TO public USING ("workspaces"."held_message"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("workspaces"."held_message"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "workspaces"."held_message" FORCE ROW LEVEL SECURITY;
