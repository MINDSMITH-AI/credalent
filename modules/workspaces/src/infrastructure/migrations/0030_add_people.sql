-- AIV-P2-209 "Add people": the inviter's own words on an invitation, and the key of the send that made it, so a second
-- send with the key makes nothing. Expand only (ADR-004 point 3): two nullable columns, a check and a partial unique
-- index that reads neither for a row without them, so the previous image inserts and reads invitations unchanged.
ALTER TABLE "workspaces"."invitation" ADD COLUMN "words" text;--> statement-breakpoint
ALTER TABLE "workspaces"."invitation" ADD COLUMN "request_key" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "invitation_request_key" ON "workspaces"."invitation" USING btree ("workspace_id","request_key","email") WHERE "workspaces"."invitation"."request_key" is not null;--> statement-breakpoint
ALTER TABLE "workspaces"."invitation" ADD CONSTRAINT "invitation_words_check" CHECK (char_length("workspaces"."invitation"."words") <= 500);