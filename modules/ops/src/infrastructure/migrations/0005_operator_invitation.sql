CREATE TABLE "ops"."operator_invitation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"role" text NOT NULL,
	"last_day" date,
	"invited_by" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "operator_invitation_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "operator_invitation_email_lower" CHECK ("ops"."operator_invitation"."email" = lower("ops"."operator_invitation"."email")),
	CONSTRAINT "operator_invitation_role_check" CHECK ("ops"."operator_invitation"."role" in ('owner', 'admin', 'sales', 'marketing', 'support', 'quality', 'view_only')),
	CONSTRAINT "operator_invitation_owner_no_last_day" CHECK ("ops"."operator_invitation"."role" <> 'owner' or "ops"."operator_invitation"."last_day" is null),
	CONSTRAINT "operator_invitation_closed_once" CHECK ("ops"."operator_invitation"."accepted_at" is null or "ops"."operator_invitation"."revoked_at" is null)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "operator_invitation_open_idx" ON "ops"."operator_invitation" USING btree ("email") WHERE "ops"."operator_invitation"."accepted_at" is null and "ops"."operator_invitation"."revoked_at" is null;