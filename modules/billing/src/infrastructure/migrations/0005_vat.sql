CREATE TABLE "billing"."vat_rule" (
	"version" integer NOT NULL,
	"country_key" text NOT NULL,
	"label" text NOT NULL,
	"treatment" text NOT NULL,
	"rate_bp" integer,
	"currency" text NOT NULL,
	"effective_from" date NOT NULL,
	"retired" boolean NOT NULL,
	CONSTRAINT "vat_rule_version_country_key_pk" PRIMARY KEY("version","country_key"),
	CONSTRAINT "vat_rule_key_check" CHECK ("billing"."vat_rule"."country_key" ~ '^[a-z]{2}$'),
	CONSTRAINT "vat_rule_label_check" CHECK (btrim("billing"."vat_rule"."label") <> ''),
	CONSTRAINT "vat_rule_currency_check" CHECK ("billing"."vat_rule"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "vat_rule_treatment_check" CHECK ("billing"."vat_rule"."treatment" in ('standard', 'reverse_charge')),
	CONSTRAINT "vat_rule_rate_check" CHECK (("billing"."vat_rule"."treatment" = 'standard' and "billing"."vat_rule"."rate_bp" between 0 and 10000) or ("billing"."vat_rule"."treatment" = 'reverse_charge' and "billing"."vat_rule"."rate_bp" is null))
);
--> statement-breakpoint
CREATE TABLE "billing"."vat_version" (
	"id" uuid PRIMARY KEY NOT NULL,
	"version" integer NOT NULL,
	"published_by" text NOT NULL,
	"reason" text NOT NULL,
	"published_at" timestamp with time zone NOT NULL,
	CONSTRAINT "vat_version_version_unique" UNIQUE("version"),
	CONSTRAINT "vat_version_reason_check" CHECK (btrim("billing"."vat_version"."reason") <> '')
);
--> statement-breakpoint
ALTER TABLE "billing"."vat_rule" ADD CONSTRAINT "vat_rule_version_vat_version_version_fk" FOREIGN KEY ("version") REFERENCES "billing"."vat_version"("version") ON DELETE no action ON UPDATE no action;