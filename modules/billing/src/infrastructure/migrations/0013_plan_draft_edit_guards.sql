-- A plan on sale is never rewritten (AIV-P5-077), whatever the application sends: only `updated_at` may differ. This
-- also stops it going back to draft to be edited. A price change with notice (AIV-P5-072) writes its own rows.
CREATE FUNCTION "billing"."plan_on_sale_frozen"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'on_sale' AND (to_jsonb(NEW) - 'updated_at') IS DISTINCT FROM (to_jsonb(OLD) - 'updated_at') THEN
    RAISE EXCEPTION 'plan_on_sale_frozen' USING ERRCODE = 'check_violation', CONSTRAINT = 'plan_on_sale_frozen';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER "plan_on_sale_frozen" BEFORE UPDATE ON "billing"."plan" FOR EACH ROW EXECUTE FUNCTION "billing"."plan_on_sale_frozen"();
--> statement-breakpoint
-- A draft's edit replaces its feature values, so they can now be deleted as well as added, for a draft only. FOR SHARE
-- reads the status after any change in progress: putting the plan on sale cannot slip between the check and the row.
CREATE OR REPLACE FUNCTION "billing"."plan_feature_draft_only"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  plan_status text;
BEGIN
  SELECT status INTO plan_status FROM billing.plan
    WHERE id = CASE TG_OP WHEN 'DELETE' THEN OLD.plan_id ELSE NEW.plan_id END FOR SHARE;
  IF plan_status IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'plan_feature_plan_not_draft' USING ERRCODE = 'check_violation', CONSTRAINT = 'plan_feature_plan_not_draft';
  END IF;
  RETURN CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END;
END
$$;
--> statement-breakpoint
DROP TRIGGER "plan_feature_draft_only" ON "billing"."plan_feature";
--> statement-breakpoint
CREATE TRIGGER "plan_feature_draft_only" BEFORE INSERT OR DELETE ON "billing"."plan_feature" FOR EACH ROW EXECUTE FUNCTION "billing"."plan_feature_draft_only"();
