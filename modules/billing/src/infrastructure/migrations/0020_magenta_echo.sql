CREATE TABLE "billing"."subscription_change" (
	"id" uuid PRIMARY KEY NOT NULL,
	"seq" bigint GENERATED ALWAYS AS IDENTITY (sequence name "billing"."subscription_change_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"request_key" uuid NOT NULL,
	"subscription_id" uuid NOT NULL,
	"plan_id" uuid NOT NULL,
	"members" integer NOT NULL,
	"effective_on" date NOT NULL,
	"vat_version_id" uuid NOT NULL,
	"vat_rate_bp" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "subscription_change_request_key_key" UNIQUE("request_key"),
	CONSTRAINT "subscription_change_members_check" CHECK ("billing"."subscription_change"."members" between 1 and 10000),
	CONSTRAINT "subscription_change_vat_check" CHECK ("billing"."subscription_change"."vat_rate_bp" between 0 and 10000)
);
--> statement-breakpoint
ALTER TABLE "billing"."subscription_change" ADD CONSTRAINT "subscription_change_subscription_id_workspace_subscription_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "billing"."workspace_subscription"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing"."subscription_change" ADD CONSTRAINT "subscription_change_plan_id_plan_id_fk" FOREIGN KEY ("plan_id") REFERENCES "billing"."plan"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing"."subscription_change" ADD CONSTRAINT "subscription_change_vat_version_id_vat_version_id_fk" FOREIGN KEY ("vat_version_id") REFERENCES "billing"."vat_version"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "subscription_change_subscription_idx" ON "billing"."subscription_change" USING btree ("subscription_id","seq");