ALTER TABLE "workspaces"."invitation" ADD COLUMN "words" text;--> statement-breakpoint
ALTER TABLE "workspaces"."invitation" ADD COLUMN "request_key" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "invitation_request_key" ON "workspaces"."invitation" USING btree ("workspace_id","request_key","email") WHERE "workspaces"."invitation"."request_key" is not null;--> statement-breakpoint
ALTER TABLE "workspaces"."invitation" ADD CONSTRAINT "invitation_words_check" CHECK (char_length("workspaces"."invitation"."words") <= 500);