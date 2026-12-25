CREATE TABLE "evidence"."credential" (
	"workspace_id" uuid NOT NULL,
	"source_id" uuid NOT NULL,
	"candidate_id" uuid NOT NULL,
	"issuer" text NOT NULL,
	"name" text NOT NULL,
	"awarded_on" date,
	"verification_url" text,
	"confirmed_by" uuid,
	"confirmed_at" timestamp with time zone,
	"supports_item_id" uuid,
	"recorded_at" timestamp with time zone NOT NULL,
	CONSTRAINT "credential_pkey" PRIMARY KEY("workspace_id","source_id"),
	CONSTRAINT "credential_text_check" CHECK (length("evidence"."credential"."issuer") between 1 and 200 and length("evidence"."credential"."name") between 1 and 200),
	CONSTRAINT "credential_url_check" CHECK ("evidence"."credential"."verification_url" is null or (length("evidence"."credential"."verification_url") <= 2048 and "evidence"."credential"."verification_url" ~ '^https://')),
	CONSTRAINT "credential_confirmed_check" CHECK (("evidence"."credential"."confirmed_at" is null) = ("evidence"."credential"."confirmed_by" is null) and ("evidence"."credential"."confirmed_at" is null or "evidence"."credential"."verification_url" is not null))
);
--> statement-breakpoint
ALTER TABLE "evidence"."credential" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "evidence"."source" DROP CONSTRAINT "source_kind_check";--> statement-breakpoint
ALTER TABLE "evidence"."request_item" ADD COLUMN "asks_for" text;--> statement-breakpoint
ALTER TABLE "evidence"."request_question_answer" ADD COLUMN "review_source_id" uuid;--> statement-breakpoint
ALTER TABLE "evidence"."request_question_answer" ADD COLUMN "review_rating" text;--> statement-breakpoint
ALTER TABLE "evidence"."credential" ADD CONSTRAINT "credential_source_fk" FOREIGN KEY ("workspace_id","source_id","candidate_id") REFERENCES "evidence"."source"("workspace_id","id","candidate_id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "evidence"."request_item" ADD CONSTRAINT "request_item_asks_for_check" CHECK ("evidence"."request_item"."asks_for" is null or ("evidence"."request_item"."kind" <> 'link' and "evidence"."request_item"."asks_for" in ('take_home', 'test_result', 'portfolio', 'certificate')));--> statement-breakpoint
ALTER TABLE "evidence"."request_question_answer" ADD CONSTRAINT "request_question_answer_review_check" CHECK (("evidence"."request_question_answer"."review_source_id" is null) = ("evidence"."request_question_answer"."review_rating" is null) and ("evidence"."request_question_answer"."review_rating" is null or "evidence"."request_question_answer"."review_rating" in ('not_shown', 'partly_shown', 'clearly_shown', 'strongly_shown')));--> statement-breakpoint
ALTER TABLE "evidence"."source" ADD CONSTRAINT "source_kind_check" CHECK ("evidence"."source"."kind" in ('cv', 'repository', 'document', 'shipped_product', 'reference_call', 'portal_submission', 'interview_note', 'assessment', 'portfolio', 'certification'));--> statement-breakpoint
CREATE POLICY "credential_tenant_isolation" ON "evidence"."credential" AS PERMISSIVE FOR ALL TO public USING ("evidence"."credential"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("evidence"."credential"."workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);