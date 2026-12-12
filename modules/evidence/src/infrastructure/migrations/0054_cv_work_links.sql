ALTER TABLE "evidence"."cv_parse" ADD COLUMN "links_not_read" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "evidence"."link_read" ADD COLUMN "via" text;--> statement-breakpoint
ALTER TABLE "evidence"."link_read" ADD COLUMN "failure" text;--> statement-breakpoint
ALTER TABLE "evidence"."link_read" ADD CONSTRAINT "link_read_via_check" CHECK ("evidence"."link_read"."via" in ('cv'));--> statement-breakpoint
ALTER TABLE "evidence"."link_read" ADD CONSTRAINT "link_read_failure_check" CHECK ("evidence"."link_read"."failure" in ('refused_url', 'refused_address', 'robots', 'redirects', 'too_large', 'not_html', 'not_found', 'login_required', 'status', 'timeout', 'network', 'empty'));