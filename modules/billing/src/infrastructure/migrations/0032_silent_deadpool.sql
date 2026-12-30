ALTER TABLE "billing"."workspace_subscription" DROP CONSTRAINT "workspace_subscription_workspace_key";--> statement-breakpoint
ALTER TABLE "billing"."plan" DROP CONSTRAINT "plan_default_check";--> statement-breakpoint
ALTER TABLE "billing"."plan" ADD COLUMN "ever_on_sale" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "billing"."plan" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "billing"."plan" ADD COLUMN "deleted_by" uuid;--> statement-breakpoint
ALTER TABLE "billing"."plan" ADD COLUMN "delete_reason" text;--> statement-breakpoint
ALTER TABLE "billing"."workspace_subscription" ADD COLUMN "trial_ended_on" date;--> statement-breakpoint
ALTER TABLE "billing"."workspace_subscription" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "billing"."workspace_subscription" ADD COLUMN "deleted_by" uuid;--> statement-breakpoint
ALTER TABLE "billing"."workspace_subscription" ADD COLUMN "delete_reason" text;--> statement-breakpoint
CREATE UNIQUE INDEX "workspace_subscription_workspace_key" ON "billing"."workspace_subscription" USING btree ("workspace_id") WHERE "billing"."workspace_subscription"."deleted_at" is null;--> statement-breakpoint
ALTER TABLE "billing"."plan" ADD CONSTRAINT "plan_deleted_check" CHECK (("billing"."plan"."deleted_at" is null) = ("billing"."plan"."deleted_by" is null) and ("billing"."plan"."deleted_at" is null) = ("billing"."plan"."delete_reason" is null));--> statement-breakpoint
ALTER TABLE "billing"."plan" ADD CONSTRAINT "plan_default_check" CHECK (not "billing"."plan"."is_default" or ("billing"."plan"."audience" = 'workspace' and "billing"."plan"."status" = 'on_sale' and "billing"."plan"."deleted_at" is null));--> statement-breakpoint
ALTER TABLE "billing"."workspace_subscription" ADD CONSTRAINT "workspace_subscription_deleted_check" CHECK (("billing"."workspace_subscription"."deleted_at" is null) = ("billing"."workspace_subscription"."deleted_by" is null) and ("billing"."workspace_subscription"."deleted_at" is null) = ("billing"."workspace_subscription"."delete_reason" is null));