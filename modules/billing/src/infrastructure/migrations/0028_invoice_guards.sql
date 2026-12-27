-- Custom migration (drizzle-kit generate --custom): Drizzle emits ENABLE but not FORCE row-level security (ADR-005).
ALTER TABLE "billing"."billing_details" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "billing"."invoice" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "billing"."invoice_line" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- What an issued invoice says never changes (ADR-032 point 5), whatever the application sends: once sent, only its
-- payment, its reminder and the last action's key may. The one way back is an undone send, never for a credit note, a
-- paid invoice or one with a credit note, and it changes no amount. A number, once given, stays.
CREATE FUNCTION "billing"."invoice_issued_frozen"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  may_change text[] := ARRAY['status', 'paid_on', 'paid_reference', 'reminded_at', 'request_key', 'updated_at'];
  undone text[] := may_change || ARRAY['issued_on', 'due_on', 'issued_as', 'pdf', 'sent_at'];
BEGIN
  IF OLD.number IS NOT NULL AND NEW.number IS DISTINCT FROM OLD.number THEN
    RAISE EXCEPTION 'invoice_number_frozen' USING ERRCODE = 'check_violation', CONSTRAINT = 'invoice_number_frozen';
  END IF;
  IF OLD.status = 'sent' AND NEW.status = 'draft' AND OLD.kind = 'invoice'
    AND NOT EXISTS (SELECT 1 FROM billing.invoice note WHERE note.credits_invoice_id = OLD.id)
    AND (to_jsonb(NEW) - undone) IS NOT DISTINCT FROM (to_jsonb(OLD) - undone) THEN
    RETURN NEW;
  END IF;
  IF OLD.status <> 'draft' AND (
    (to_jsonb(NEW) - may_change) IS DISTINCT FROM (to_jsonb(OLD) - may_change)
    OR (NEW.status <> OLD.status AND NOT (OLD.status = 'sent' AND NEW.status = 'paid'))
  ) THEN
    RAISE EXCEPTION 'invoice_issued_frozen' USING ERRCODE = 'check_violation', CONSTRAINT = 'invoice_issued_frozen';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER "invoice_issued_frozen" BEFORE UPDATE ON "billing"."invoice" FOR EACH ROW EXECUTE FUNCTION "billing"."invoice_issued_frozen"();
--> statement-breakpoint
-- An invoice's lines are written while it is a draft only. FOR SHARE reads the status after any change in progress.
CREATE FUNCTION "billing"."invoice_line_draft_only"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  invoice_status text;
BEGIN
  SELECT status INTO invoice_status FROM billing.invoice
    WHERE id = CASE TG_OP WHEN 'DELETE' THEN OLD.invoice_id ELSE NEW.invoice_id END FOR SHARE;
  IF invoice_status IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'invoice_line_draft_only' USING ERRCODE = 'check_violation', CONSTRAINT = 'invoice_line_draft_only';
  END IF;
  RETURN CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END;
END
$$;
--> statement-breakpoint
CREATE TRIGGER "invoice_line_draft_only" BEFORE INSERT OR UPDATE OR DELETE ON "billing"."invoice_line" FOR EACH ROW EXECUTE FUNCTION "billing"."invoice_line_draft_only"();
