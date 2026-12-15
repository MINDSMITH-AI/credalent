CREATE TABLE "candidates"."erasure_progress" (
	"workspace_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"participant" text NOT NULL,
	"counts" jsonb NOT NULL,
	"erased_at" timestamp with time zone NOT NULL,
	CONSTRAINT "erasure_progress_pkey" PRIMARY KEY("workspace_id","request_id","participant")
);
--> statement-breakpoint
ALTER TABLE "candidates"."erasure_progress" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "candidates"."inbox" (
	"consumer" text NOT NULL,
	"message_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"handled_at" timestamp with time zone NOT NULL,
	CONSTRAINT "inbox_consumer_message_id_pk" PRIMARY KEY("consumer","message_id")
);
--> statement-breakpoint
ALTER TABLE "candidates"."inbox" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "candidates"."deletion_request" ADD COLUMN "approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "candidates"."deletion_request" ADD COLUMN "approved_by" uuid;--> statement-breakpoint
ALTER TABLE "candidates"."deletion_request" ADD COLUMN "erased_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "erasure_progress_participant_idx" ON "candidates"."erasure_progress" USING btree ("workspace_id","participant");--> statement-breakpoint
ALTER TABLE "candidates"."deletion_request" ADD CONSTRAINT "deletion_request_erased_check" CHECK ("candidates"."deletion_request"."erased_at" is null or "candidates"."deletion_request"."approved_at" is not null);--> statement-breakpoint
CREATE POLICY "erasure_progress_tenant_isolation" ON "candidates"."erasure_progress" AS PERMISSIVE FOR ALL TO public USING ("candidates"."erasure_progress"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("candidates"."erasure_progress"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "inbox_tenant_isolation" ON "candidates"."inbox" AS PERMISSIVE FOR ALL TO public USING ("candidates"."inbox"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("candidates"."inbox"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
-- By hand (AIV-P1-406): FORCE row-level security (ADR-005). A progress row is written once and kept with its request.
ALTER TABLE "candidates"."erasure_progress" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON "candidates"."erasure_progress" FROM aivera_app;--> statement-breakpoint
ALTER TABLE "candidates"."inbox" FORCE ROW LEVEL SECURITY;
