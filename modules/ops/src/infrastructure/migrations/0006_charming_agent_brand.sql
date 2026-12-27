CREATE TABLE "ops"."operator_bell" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"seen_at" timestamp with time zone,
	"email" boolean DEFAULT true NOT NULL
);
