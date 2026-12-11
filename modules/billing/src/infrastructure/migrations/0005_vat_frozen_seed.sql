-- Custom migration (drizzle-kit generate --custom), AIV-P5-074: published VAT versions never change, and the launch
-- list is the UAE only. The seed comes first, because the triggers refuse UPDATE and DELETE but not INSERT.
-- Launch scope (owner, 11 Dec 2026, #1363, #1365): one country, 5% in AED from 1 Jan 2018. No Saudi Arabia, no SAR.
INSERT INTO "billing"."vat_version" ("id", "version", "published_by", "reason", "published_at")
  VALUES (gen_random_uuid(), 1, 'system:seed', 'Launch scope: United Arab Emirates only', now())
  ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "billing"."vat_rule" ("version", "country_key", "label", "treatment", "rate_bp", "currency", "effective_from", "retired")
  VALUES (1, 'ae', 'United Arab Emirates', 'standard', 500, 'AED', '2018-01-01', false)
  ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- As the catalogue's freeze (jobs 0016): fires for every role, the table owner included, and ENABLE ALWAYS keeps it on
-- under session_replication_role = replica. TRUNCATE skips row triggers, so it is refused by a statement trigger.
CREATE FUNCTION "billing"."refuse_vat_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'A published VAT version cannot change.' USING ERRCODE = 'check_violation',
    CONSTRAINT = 'vat_frozen_check';
END $$;
--> statement-breakpoint
CREATE TRIGGER "vat_version_frozen_check" BEFORE UPDATE OR DELETE ON "billing"."vat_version"
  FOR EACH ROW EXECUTE FUNCTION "billing"."refuse_vat_change"();
--> statement-breakpoint
CREATE TRIGGER "vat_rule_frozen_check" BEFORE UPDATE OR DELETE ON "billing"."vat_rule"
  FOR EACH ROW EXECUTE FUNCTION "billing"."refuse_vat_change"();
--> statement-breakpoint
CREATE TRIGGER "vat_version_no_truncate" BEFORE TRUNCATE ON "billing"."vat_version"
  FOR EACH STATEMENT EXECUTE FUNCTION "billing"."refuse_vat_change"();
--> statement-breakpoint
CREATE TRIGGER "vat_rule_no_truncate" BEFORE TRUNCATE ON "billing"."vat_rule"
  FOR EACH STATEMENT EXECUTE FUNCTION "billing"."refuse_vat_change"();
--> statement-breakpoint
ALTER TABLE "billing"."vat_version" ENABLE ALWAYS TRIGGER "vat_version_frozen_check";
--> statement-breakpoint
ALTER TABLE "billing"."vat_version" ENABLE ALWAYS TRIGGER "vat_version_no_truncate";
--> statement-breakpoint
ALTER TABLE "billing"."vat_rule" ENABLE ALWAYS TRIGGER "vat_rule_frozen_check";
--> statement-breakpoint
ALTER TABLE "billing"."vat_rule" ENABLE ALWAYS TRIGGER "vat_rule_no_truncate";
