CREATE TABLE "evidence"."request_question" (
	"workspace_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"position" smallint NOT NULL,
	"type" text NOT NULL,
	"label" text NOT NULL,
	"help" text,
	"required" boolean NOT NULL,
	"options" text[],
	"competency_id" uuid,
	"task" text,
	"minutes" smallint,
	"ai_policy" text,
	CONSTRAINT "request_question_pkey" PRIMARY KEY("workspace_id","request_id","id"),
	CONSTRAINT "request_question_position_key" UNIQUE("workspace_id","request_id","position"),
	CONSTRAINT "request_question_position_check" CHECK ("evidence"."request_question"."position" between 0 and 14),
	CONSTRAINT "request_question_type_check" CHECK ("evidence"."request_question"."type" in ('short_text', 'long_text', 'single_choice', 'multiple_choice', 'number', 'yes_no', 'file', 'link', 'work_sample')),
	CONSTRAINT "request_question_label_check" CHECK ("evidence"."request_question"."label" = btrim("evidence"."request_question"."label") and length("evidence"."request_question"."label") between 1 and (case when "evidence"."request_question"."type" = 'work_sample' then 120 else 200 end)),
	CONSTRAINT "request_question_help_check" CHECK ("evidence"."request_question"."help" is null or ("evidence"."request_question"."type" <> 'work_sample' and length("evidence"."request_question"."help") between 1 and 500)),
	CONSTRAINT "request_question_options_check" CHECK (("evidence"."request_question"."type" in ('single_choice', 'multiple_choice')) = ("evidence"."request_question"."options" is not null) and ("evidence"."request_question"."options" is null or cardinality("evidence"."request_question"."options") between 2 and 10)),
	CONSTRAINT "request_question_work_sample_check" CHECK (("evidence"."request_question"."type" = 'work_sample') = ("evidence"."request_question"."competency_id" is not null) and ("evidence"."request_question"."type" = 'work_sample') = ("evidence"."request_question"."task" is not null) and ("evidence"."request_question"."type" = 'work_sample') = ("evidence"."request_question"."minutes" is not null) and ("evidence"."request_question"."type" = 'work_sample') = ("evidence"."request_question"."ai_policy" is not null) and ("evidence"."request_question"."task" is null or length("evidence"."request_question"."task") between 1 and 1500) and ("evidence"."request_question"."minutes" is null or "evidence"."request_question"."minutes" in (15, 30, 45)) and ("evidence"."request_question"."ai_policy" is null or "evidence"."request_question"."ai_policy" in ('allowed_with_disclosure', 'not_allowed')))
);
--> statement-breakpoint
ALTER TABLE "evidence"."request_question" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "evidence"."request_question_answer" (
	"workspace_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"question_id" uuid NOT NULL,
	"text" text,
	"number" double precision,
	"yes_no" boolean,
	"choices" text[],
	"file_id" uuid,
	"link" text,
	"declined" boolean DEFAULT false NOT NULL,
	"ai_use" text,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "request_question_answer_pkey" PRIMARY KEY("workspace_id","request_id","question_id"),
	CONSTRAINT "request_question_answer_text_check" CHECK ("evidence"."request_question_answer"."text" is null or length("evidence"."request_question_answer"."text") between 1 and 20000),
	CONSTRAINT "request_question_answer_number_check" CHECK ("evidence"."request_question_answer"."number" is null or "evidence"."request_question_answer"."number" not in ('NaN', 'Infinity', '-Infinity')),
	CONSTRAINT "request_question_answer_choices_check" CHECK ("evidence"."request_question_answer"."choices" is null or cardinality("evidence"."request_question_answer"."choices") between 1 and 10),
	CONSTRAINT "request_question_answer_link_check" CHECK ("evidence"."request_question_answer"."link" is null or (length("evidence"."request_question_answer"."link") <= 2048 and "evidence"."request_question_answer"."link" ~ '^https?://')),
	CONSTRAINT "request_question_answer_ai_use_check" CHECK ("evidence"."request_question_answer"."ai_use" is null or length("evidence"."request_question_answer"."ai_use") between 1 and 2000),
	CONSTRAINT "request_question_answer_value_check" CHECK ("evidence"."request_question_answer"."declined" = (num_nonnulls("evidence"."request_question_answer"."text", "evidence"."request_question_answer"."number", "evidence"."request_question_answer"."yes_no", "evidence"."request_question_answer"."choices", "evidence"."request_question_answer"."file_id", "evidence"."request_question_answer"."link", "evidence"."request_question_answer"."ai_use") = 0))
);
--> statement-breakpoint
ALTER TABLE "evidence"."request_question_answer" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "evidence"."request_item" ADD COLUMN "wording" text;--> statement-breakpoint
ALTER TABLE "evidence"."request_question" ADD CONSTRAINT "request_question_request_fk" FOREIGN KEY ("workspace_id","request_id") REFERENCES "evidence"."request"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence"."request_question_answer" ADD CONSTRAINT "request_question_answer_question_fk" FOREIGN KEY ("workspace_id","request_id","question_id") REFERENCES "evidence"."request_question"("workspace_id","request_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence"."request_item" ADD CONSTRAINT "request_item_wording_check" CHECK ("evidence"."request_item"."wording" is null or ("evidence"."request_item"."kind" <> 'link' and length("evidence"."request_item"."wording") between 1 and 500 and "evidence"."request_item"."wording" = btrim("evidence"."request_item"."wording")));--> statement-breakpoint
CREATE POLICY "request_question_tenant_isolation" ON "evidence"."request_question" AS PERMISSIVE FOR ALL TO public USING ("evidence"."request_question"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("evidence"."request_question"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "request_question_answer_tenant_isolation" ON "evidence"."request_question_answer" AS PERMISSIVE FOR ALL TO public USING ("evidence"."request_question_answer"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("evidence"."request_question_answer"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);