ALTER TABLE "evidence"."request_item" ALTER COLUMN "item_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "evidence"."request_item" ADD COLUMN "kind" text DEFAULT 'claim' NOT NULL;--> statement-breakpoint
ALTER TABLE "evidence"."request_item" ADD CONSTRAINT "request_item_ask_check" CHECK (("evidence"."request_item"."kind" = 'ask') = ("evidence"."request_item"."item_id" is null));