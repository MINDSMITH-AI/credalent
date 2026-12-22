ALTER TABLE "assessment"."result" ADD COLUMN "policy_version" smallint;--> statement-breakpoint
ALTER TABLE "assessment"."result" ADD COLUMN "skill_score" jsonb;