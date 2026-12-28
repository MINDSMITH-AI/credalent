CREATE TABLE "ops"."role_request" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"role" text NOT NULL,
	"note" text,
	"received_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	CONSTRAINT "role_request_status_check" CHECK ("ops"."role_request"."status" in ('open', 'handled', 'declined')),
	CONSTRAINT "role_request_decided_whole" CHECK (("ops"."role_request"."status" = 'open') = ("ops"."role_request"."decided_by" is null) and ("ops"."role_request"."decided_by" is null) = ("ops"."role_request"."decided_at" is null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "role_request_open_idx" ON "ops"."role_request" USING btree (md5("email" || chr(10) || "role" || chr(10) || coalesce("note", ''))) WHERE "ops"."role_request"."status" = 'open';--> statement-breakpoint
CREATE INDEX "role_request_status_received_idx" ON "ops"."role_request" USING btree ("status","received_at");