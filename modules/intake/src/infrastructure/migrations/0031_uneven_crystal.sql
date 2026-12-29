ALTER TABLE "intake"."outlook_links" ADD COLUMN "subscription_id" text;--> statement-breakpoint
ALTER TABLE "intake"."outlook_links" ADD COLUMN "subscription_expires_at" timestamp with time zone;