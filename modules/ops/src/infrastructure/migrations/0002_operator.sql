CREATE TABLE "ops"."operator" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"user_id" uuid,
	"role" text NOT NULL,
	"from_config" boolean DEFAULT false NOT NULL,
	"paused" boolean DEFAULT false NOT NULL,
	"last_day" date,
	"mfa_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "operator_email_unique" UNIQUE("email"),
	CONSTRAINT "operator_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "operator_email_lower" CHECK ("ops"."operator"."email" = lower("ops"."operator"."email")),
	CONSTRAINT "operator_role_check" CHECK ("ops"."operator"."role" in ('owner', 'admin', 'sales', 'marketing', 'support', 'quality', 'view_only')),
	CONSTRAINT "operator_owner_no_last_day" CHECK ("ops"."operator"."role" <> 'owner' or "ops"."operator"."last_day" is null)
);
