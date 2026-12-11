ALTER TABLE "intake"."application" DROP CONSTRAINT "application_stage_check";--> statement-breakpoint
ALTER TABLE "intake"."application" ADD COLUMN "removed_from_stage" text;--> statement-breakpoint
ALTER TABLE "intake"."application" ADD COLUMN "removed_by" uuid;--> statement-breakpoint
ALTER TABLE "intake"."application" ADD COLUMN "removed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "intake"."application" ADD COLUMN "removal_reason" text;--> statement-breakpoint
ALTER TABLE "intake"."application" ADD COLUMN "removal_note" text;--> statement-breakpoint
ALTER TABLE "intake"."application" ADD CONSTRAINT "application_removal_check" CHECK (("intake"."application"."stage" = 'removed') = ("intake"."application"."removed_from_stage" is not null and "intake"."application"."removed_by" is not null and "intake"."application"."removed_at" is not null and "intake"."application"."removal_reason" is not null)
          and ("intake"."application"."removed_from_stage" is null or "intake"."application"."removed_from_stage" in ('new', 'first_pass_done', 'assessing'))
          and ("intake"."application"."removal_reason" is null or "intake"."application"."removal_reason" in ('wrong_cv', 'not_suitable', 'other'))
          and ("intake"."application"."removal_note" is null or "intake"."application"."stage" = 'removed'));--> statement-breakpoint
ALTER TABLE "intake"."application" ADD CONSTRAINT "application_stage_check" CHECK ("intake"."application"."stage" in ('new', 'first_pass_done', 'assessing', 'interview', 'in_process', 'in_pool', 'withdrawn', 'round2_shortlist', 'not_advanced', 'removed'));