-- AIV-P2-216: an invitation into a group. Drizzle writes "set null" for both columns; only group_id may be emptied.
ALTER TABLE "workspaces"."invitation" ADD COLUMN "group_id" uuid;--> statement-breakpoint
ALTER TABLE "workspaces"."invitation" ADD CONSTRAINT "invitation_group_fk" FOREIGN KEY ("workspace_id","group_id") REFERENCES "workspaces"."work_group"("workspace_id","id") ON DELETE SET NULL ("group_id") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "invitation_group_idx" ON "workspaces"."invitation" USING btree ("workspace_id","group_id");