ALTER TABLE "workspaces"."workspace" ADD COLUMN "trial_ends_on" date;--> statement-breakpoint
ALTER TABLE "workspaces"."workspace" ADD COLUMN "trial_extended_days" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "workspaces"."workspace" ADD CONSTRAINT "workspace_trial_extended_days_check" CHECK ("workspaces"."workspace"."trial_extended_days" between 0 and 30);