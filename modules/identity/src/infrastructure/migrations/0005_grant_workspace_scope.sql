ALTER TABLE "identity"."oauth_grant" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "identity"."oauth_grant" ADD COLUMN "scope" text DEFAULT 'read' NOT NULL;--> statement-breakpoint
ALTER TABLE "identity"."oauth_grant" ADD CONSTRAINT "oauth_grant_scope" CHECK ("identity"."oauth_grant"."scope" in ('read', 'write'));