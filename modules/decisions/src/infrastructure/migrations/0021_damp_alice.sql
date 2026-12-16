CREATE INDEX "pack_job_idx" ON "decisions"."pack" USING btree ("workspace_id","job_id","prepared_at");--> statement-breakpoint
CREATE INDEX "pack_share_pack_idx" ON "decisions"."pack_share" USING btree ("workspace_id","pack_id");--> statement-breakpoint
CREATE INDEX "pack_share_shared_by_idx" ON "decisions"."pack_share" USING btree ("workspace_id","shared_by","shared_at");