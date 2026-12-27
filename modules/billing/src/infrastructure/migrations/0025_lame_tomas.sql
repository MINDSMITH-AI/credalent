CREATE TABLE "billing"."plus_member" (
	"id" uuid PRIMARY KEY NOT NULL,
	"started_on" date NOT NULL,
	"ended_on" date,
	"net_minor" integer NOT NULL,
	"leave_reason" text,
	"example" boolean DEFAULT false NOT NULL,
	CONSTRAINT "plus_member_net_check" CHECK ("billing"."plus_member"."net_minor" > 0),
	CONSTRAINT "plus_member_ended_check" CHECK ("billing"."plus_member"."ended_on" is null or "billing"."plus_member"."ended_on" > "billing"."plus_member"."started_on"),
	CONSTRAINT "plus_member_reason_check" CHECK ("billing"."plus_member"."leave_reason" is null or "billing"."plus_member"."leave_reason" in ('found_job', 'too_expensive', 'not_used', 'missing', 'other'))
);
