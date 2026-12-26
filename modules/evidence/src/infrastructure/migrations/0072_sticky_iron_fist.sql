ALTER TABLE "evidence"."cv_parse" ADD COLUMN "read_key" text;--> statement-breakpoint
ALTER TABLE "evidence"."cv_parse" ADD COLUMN "read" json;--> statement-breakpoint
CREATE INDEX "cv_parse_read_key_idx" ON "evidence"."cv_parse" USING btree ("workspace_id","read_key") WHERE "evidence"."cv_parse"."read_key" is not null;