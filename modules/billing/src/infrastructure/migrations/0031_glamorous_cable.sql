ALTER TABLE "billing"."billing_details" DROP CONSTRAINT "billing_details_trn_check";--> statement-breakpoint
ALTER TABLE "billing"."billing_details" ADD COLUMN "country_key" text DEFAULT 'ae' NOT NULL;--> statement-breakpoint
ALTER TABLE "billing"."billing_details" ADD CONSTRAINT "billing_details_country_check" CHECK ("billing"."billing_details"."country_key" ~ '^[a-z]{2}$');--> statement-breakpoint
ALTER TABLE "billing"."billing_details" ADD CONSTRAINT "billing_details_trn_check" CHECK ("billing"."billing_details"."country_key" <> 'ae' or "billing"."billing_details"."trn" ~ '^[0-9]{15}$');