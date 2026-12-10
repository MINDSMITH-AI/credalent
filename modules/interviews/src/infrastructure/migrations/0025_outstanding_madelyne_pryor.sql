CREATE TABLE "interviews"."live_task_prompt" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"attempt_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"prompt" text NOT NULL,
	"reply" text NOT NULL,
	"input_tokens" integer NOT NULL,
	"output_tokens" integer NOT NULL,
	"at" timestamp with time zone NOT NULL,
	CONSTRAINT "live_task_prompt_sequence_key" UNIQUE("workspace_id","attempt_id","sequence"),
	CONSTRAINT "live_task_prompt_sequence_check" CHECK ("interviews"."live_task_prompt"."sequence" between 1 and 20),
	CONSTRAINT "live_task_prompt_prompt_check" CHECK (char_length("interviews"."live_task_prompt"."prompt") between 1 and 2000),
	CONSTRAINT "live_task_prompt_tokens_check" CHECK ("interviews"."live_task_prompt"."input_tokens" >= 0 and "interviews"."live_task_prompt"."output_tokens" >= 0)
);
--> statement-breakpoint
ALTER TABLE "interviews"."live_task_prompt" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "interviews"."live_task_prompt" ADD CONSTRAINT "live_task_prompt_attempt_fk" FOREIGN KEY ("workspace_id","attempt_id") REFERENCES "interviews"."live_task_attempt"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "live_task_prompt_tenant_isolation" ON "interviews"."live_task_prompt" AS PERMISSIVE FOR ALL TO public USING ("interviews"."live_task_prompt"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("interviews"."live_task_prompt"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);