-- AIV-P5-081: a plan says whether it sells overage for a monthly quota, and at what price. Edited after generation: the
-- overage recorded so far was counted at a constant AED 5 when no plan could sell any, so nobody owes it; it is set to
-- zero and `used` is kept. Row-level security stays on: each workspace's meters are changed under its own
-- app.workspace_id, transaction-local; the directory (no tenant policy, as in interviews 0030) lists every workspace.
ALTER TABLE "billing"."plan_feature" ADD COLUMN "overage_amount_minor" integer;--> statement-breakpoint
ALTER TABLE "billing"."plan_feature" ADD COLUMN "overage_currency" text;--> statement-breakpoint
ALTER TABLE "billing"."plan_feature" ADD CONSTRAINT "plan_feature_overage_check" CHECK (("billing"."plan_feature"."overage_amount_minor" is null) = ("billing"."plan_feature"."overage_currency" is null) and coalesce("billing"."plan_feature"."overage_amount_minor", 1) > 0 and coalesce("billing"."plan_feature"."overage_currency", 'AED') = 'AED' and ("billing"."plan_feature"."overage_amount_minor" is null or ("billing"."plan_feature"."kind" = 'number' and "billing"."plan_feature"."feature_key" in ('evidence.checks'))));--> statement-breakpoint
DO $$
DECLARE
  target uuid;
BEGIN
  -- Only where the workspaces schema exists: a database holding the billing schema alone has no meters to change.
  IF to_regclass('workspaces.directory') IS NULL THEN RETURN; END IF;
  FOR target IN SELECT "workspace_id" FROM "workspaces"."directory" LOOP
    PERFORM set_config('app.workspace_id', target::text, true);
    UPDATE "billing"."usage_meter" SET "overage_units" = 0, "overage_amount_minor" = 0
      WHERE "workspace_id" = target AND "overage_units" > 0;
  END LOOP;
  PERFORM set_config('app.workspace_id', '', true);
END $$;
