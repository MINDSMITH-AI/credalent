CREATE TABLE "support"."saved_answer" (
	"id" uuid PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "saved_answer_title_check" CHECK (char_length("support"."saved_answer"."title") between 1 and 100),
	CONSTRAINT "saved_answer_body_check" CHECK (char_length("support"."saved_answer"."body") between 1 and 5000)
);
