ALTER TABLE "billing"."plan_feature" DROP CONSTRAINT "plan_feature_addon_check";--> statement-breakpoint
ALTER TABLE "billing"."plan_feature" ADD CONSTRAINT "plan_feature_key_check" CHECK ("billing"."plan_feature"."feature_key" not in ('core.members', 'core.jobs'));--> statement-breakpoint
ALTER TABLE "billing"."plan_feature" ADD CONSTRAINT "plan_feature_addon_check" CHECK (("billing"."plan_feature"."kind" = 'addon') = ("billing"."plan_feature"."addon_price_amount_minor" is not null) and ("billing"."plan_feature"."kind" = 'addon') = ("billing"."plan_feature"."addon_currency" is not null) and coalesce("billing"."plan_feature"."addon_price_amount_minor", 1) > 0 and coalesce("billing"."plan_feature"."addon_currency", 'AED') = 'AED');
--> statement-breakpoint
-- A plan's feature values are saved with the plan, which is a draft until it is put on sale (AIV-P5-040): nothing may add
-- one to a plan that is on sale, whatever the application sends.
CREATE FUNCTION "billing"."plan_feature_draft_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT status FROM billing.plan WHERE id = NEW.plan_id) IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'plan_feature_plan_not_draft' USING ERRCODE = 'check_violation', CONSTRAINT = 'plan_feature_plan_not_draft';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER "plan_feature_draft_only" BEFORE INSERT ON "billing"."plan_feature" FOR EACH ROW EXECUTE FUNCTION "billing"."plan_feature_draft_only"();
