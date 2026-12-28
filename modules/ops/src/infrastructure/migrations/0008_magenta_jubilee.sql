CREATE TABLE "ops"."model_change_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version" text NOT NULL,
	"released_on" date NOT NULL,
	"sentence" text NOT NULL,
	"template_versions" jsonb NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "model_change_log_version_unique" UNIQUE("version"),
	CONSTRAINT "model_change_log_version_check" CHECK ("ops"."model_change_log"."version" ~ '^20[0-9]{2}\.(0[1-9]|1[0-2])$'),
	CONSTRAINT "model_change_log_sentence_check" CHECK (char_length("ops"."model_change_log"."sentence") between 1 and 240)
);
