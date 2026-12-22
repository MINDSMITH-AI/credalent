CREATE TABLE "identity"."api_key" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"token_hash" text NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "api_key_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "api_key_name_check" CHECK (btrim("identity"."api_key"."name") <> '' and char_length("identity"."api_key"."name") <= 80)
);
--> statement-breakpoint
ALTER TABLE "identity"."api_key" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "api_key_workspace_id" ON "identity"."api_key" USING btree ("workspace_id");--> statement-breakpoint
CREATE POLICY "api_key_tenant_isolation" ON "identity"."api_key" AS PERMISSIVE FOR ALL TO public USING ("identity"."api_key"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("identity"."api_key"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "api_key_by_hash" ON "identity"."api_key" AS PERMISSIVE FOR SELECT TO "aivera_app" USING ("identity"."api_key"."token_hash" = nullif(current_setting('app.api_key_hash', true), ''));