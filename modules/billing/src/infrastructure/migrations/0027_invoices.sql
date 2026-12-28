CREATE TABLE "billing"."billing_details" (
	"workspace_id" uuid PRIMARY KEY NOT NULL,
	"legal_name" text NOT NULL,
	"address" text NOT NULL,
	"trn" text,
	"contact_name" text NOT NULL,
	"contact_email" text NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "billing_details_trn_check" CHECK ("billing"."billing_details"."trn" ~ '^[0-9]{15}$')
);
--> statement-breakpoint
ALTER TABLE "billing"."billing_details" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "billing"."finance_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"legal_name" text NOT NULL,
	"address" text NOT NULL,
	"trn" text NOT NULL,
	"account_name" text NOT NULL,
	"iban" text NOT NULL,
	"billing_email" text NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "finance_settings_one_row_check" CHECK ("billing"."finance_settings"."id" = 1),
	CONSTRAINT "finance_settings_trn_check" CHECK ("billing"."finance_settings"."trn" ~ '^[0-9]{15}$')
);
--> statement-breakpoint
CREATE TABLE "billing"."invoice" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"number" text,
	"subscription_id" uuid,
	"subscription_month" date,
	"period_from" date NOT NULL,
	"period_to" date NOT NULL,
	"terms_days" integer NOT NULL,
	"issued_on" date,
	"due_on" date,
	"vat_version_id" uuid NOT NULL,
	"vat_rate_bp" integer NOT NULL,
	"currency" text DEFAULT 'AED' NOT NULL,
	"subtotal_minor" bigint NOT NULL,
	"vat_minor" bigint NOT NULL,
	"issued_as" jsonb,
	"pdf" "bytea",
	"sent_at" timestamp with time zone,
	"paid_on" date,
	"paid_reference" text,
	"reminded_at" timestamp with time zone,
	"request_key" uuid,
	"credits_invoice_id" uuid,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "invoice_number_key" UNIQUE("number"),
	CONSTRAINT "invoice_request_key_key" UNIQUE("request_key"),
	CONSTRAINT "invoice_subscription_month_key" UNIQUE("subscription_id","subscription_month"),
	CONSTRAINT "invoice_kind_check" CHECK ("billing"."invoice"."kind" in ('invoice', 'credit_note')),
	CONSTRAINT "invoice_status_check" CHECK ("billing"."invoice"."status" in ('draft', 'sent', 'paid')),
	CONSTRAINT "invoice_terms_check" CHECK ("billing"."invoice"."terms_days" in (0, 14, 30)),
	CONSTRAINT "invoice_period_check" CHECK ("billing"."invoice"."period_to" >= "billing"."invoice"."period_from"),
	CONSTRAINT "invoice_currency_check" CHECK ("billing"."invoice"."currency" = 'AED'),
	CONSTRAINT "invoice_amounts_check" CHECK ("billing"."invoice"."subtotal_minor" >= 0 and "billing"."invoice"."vat_minor" >= 0),
	CONSTRAINT "invoice_vat_check" CHECK ("billing"."invoice"."vat_rate_bp" between 0 and 10000),
	CONSTRAINT "invoice_issued_check" CHECK ("billing"."invoice"."status" = 'draft' or ("billing"."invoice"."number" is not null and "billing"."invoice"."issued_on" is not null and "billing"."invoice"."due_on" is not null and "billing"."invoice"."sent_at" is not null and "billing"."invoice"."issued_as" is not null and "billing"."invoice"."pdf" is not null)),
	CONSTRAINT "invoice_paid_check" CHECK (("billing"."invoice"."status" = 'paid') = ("billing"."invoice"."paid_on" is not null)),
	CONSTRAINT "invoice_subscription_check" CHECK (("billing"."invoice"."subscription_id" is null) = ("billing"."invoice"."subscription_month" is null)),
	CONSTRAINT "invoice_credits_check" CHECK (("billing"."invoice"."kind" = 'credit_note') = ("billing"."invoice"."credits_invoice_id" is not null))
);
--> statement-breakpoint
ALTER TABLE "billing"."invoice" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "billing"."invoice_line" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"kind" text NOT NULL,
	"name" text,
	"included" integer,
	"quantity" integer NOT NULL,
	"unit_minor" bigint NOT NULL,
	"credits_line_id" uuid,
	CONSTRAINT "invoice_line_position_key" UNIQUE("invoice_id","position"),
	CONSTRAINT "invoice_line_kind_check" CHECK ("billing"."invoice_line"."kind" in ('plan_monthly', 'plan_yearly', 'extra_members', 'addon', 'overage', 'manual')),
	CONSTRAINT "invoice_line_amount_check" CHECK ("billing"."invoice_line"."quantity" >= 1 and "billing"."invoice_line"."unit_minor" >= 0)
);
--> statement-breakpoint
ALTER TABLE "billing"."invoice_line" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "billing"."invoice_series" (
	"series" text PRIMARY KEY NOT NULL,
	"last" integer NOT NULL,
	CONSTRAINT "invoice_series_last_check" CHECK ("billing"."invoice_series"."last" >= 1)
);
--> statement-breakpoint
ALTER TABLE "billing"."invoice" ADD CONSTRAINT "invoice_subscription_id_workspace_subscription_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "billing"."workspace_subscription"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing"."invoice" ADD CONSTRAINT "invoice_vat_version_id_vat_version_id_fk" FOREIGN KEY ("vat_version_id") REFERENCES "billing"."vat_version"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing"."invoice" ADD CONSTRAINT "invoice_credits_invoice_id_invoice_id_fk" FOREIGN KEY ("credits_invoice_id") REFERENCES "billing"."invoice"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing"."invoice_line" ADD CONSTRAINT "invoice_line_invoice_id_invoice_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "billing"."invoice"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing"."invoice_line" ADD CONSTRAINT "invoice_line_credits_line_id_invoice_line_id_fk" FOREIGN KEY ("credits_line_id") REFERENCES "billing"."invoice_line"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "invoice_workspace_idx" ON "billing"."invoice" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "invoice_credits_idx" ON "billing"."invoice" USING btree ("credits_invoice_id");--> statement-breakpoint
CREATE POLICY "billing_details_tenant_isolation" ON "billing"."billing_details" AS PERMISSIVE FOR ALL TO public USING ("billing"."billing_details"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("billing"."billing_details"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "invoice_tenant_isolation" ON "billing"."invoice" AS PERMISSIVE FOR ALL TO public USING ("billing"."invoice"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("billing"."invoice"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "invoice_line_tenant_isolation" ON "billing"."invoice_line" AS PERMISSIVE FOR ALL TO public USING ("billing"."invoice_line"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("billing"."invoice_line"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);