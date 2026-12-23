-- AIV-P5-042: the default mark is the one thing that may change on a plan on sale, with `updated_at`. Everything else
-- about it stays frozen, and plan_default_check keeps the mark off a draft and a candidate plan.
CREATE OR REPLACE FUNCTION "billing"."plan_on_sale_frozen"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'on_sale' AND (to_jsonb(NEW) - 'updated_at' - 'is_default') IS DISTINCT FROM (to_jsonb(OLD) - 'updated_at' - 'is_default') THEN
    RAISE EXCEPTION 'plan_on_sale_frozen' USING ERRCODE = 'check_violation', CONSTRAINT = 'plan_on_sale_frozen';
  END IF;
  RETURN NEW;
END
$$;
