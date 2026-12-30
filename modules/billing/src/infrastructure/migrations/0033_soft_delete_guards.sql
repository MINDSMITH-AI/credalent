-- Custom migration (drizzle-kit generate --custom), AIV-P2-240. A plan that was ever on sale stays frozen, also after it
-- is soft-deleted and restored as a draft: workspaces on it keep its terms. Beyond the default mark and `updated_at`,
-- only the soft delete may change, and `status` leaves 'on_sale' only when a deleted plan is restored.
CREATE OR REPLACE FUNCTION "billing"."plan_on_sale_frozen"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  may_change text[] := ARRAY['status', 'is_default', 'updated_at', 'ever_on_sale', 'deleted_at', 'deleted_by', 'delete_reason'];
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (OLD.status = 'on_sale' OR OLD.ever_on_sale) AND (
      (to_jsonb(NEW) - may_change) IS DISTINCT FROM (to_jsonb(OLD) - may_change)
      OR (OLD.ever_on_sale AND NOT NEW.ever_on_sale)
      OR (OLD.status = 'on_sale' AND NEW.status <> 'on_sale' AND NOT (OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL))
    ) THEN
      RAISE EXCEPTION 'plan_on_sale_frozen' USING ERRCODE = 'check_violation', CONSTRAINT = 'plan_on_sale_frozen';
    END IF;
  END IF;
  -- The plans already on sale get the mark at their next write, so no backfill is needed.
  IF NEW.status = 'on_sale' OR (TG_OP = 'UPDATE' AND OLD.status = 'on_sale') THEN
    NEW.ever_on_sale := true;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
DROP TRIGGER "plan_on_sale_frozen" ON "billing"."plan";
--> statement-breakpoint
CREATE TRIGGER "plan_on_sale_frozen" BEFORE INSERT OR UPDATE ON "billing"."plan" FOR EACH ROW EXECUTE FUNCTION "billing"."plan_on_sale_frozen"();
--> statement-breakpoint
-- Nor do a restored plan's feature values change.
CREATE OR REPLACE FUNCTION "billing"."plan_feature_draft_only"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  plan_status text;
  was_on_sale boolean;
BEGIN
  SELECT status, ever_on_sale INTO plan_status, was_on_sale FROM billing.plan
    WHERE id = CASE TG_OP WHEN 'DELETE' THEN OLD.plan_id ELSE NEW.plan_id END FOR SHARE;
  IF plan_status IS DISTINCT FROM 'draft' OR was_on_sale THEN
    RAISE EXCEPTION 'plan_feature_plan_not_draft' USING ERRCODE = 'check_violation', CONSTRAINT = 'plan_feature_plan_not_draft';
  END IF;
  RETURN CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END;
END
$$;
