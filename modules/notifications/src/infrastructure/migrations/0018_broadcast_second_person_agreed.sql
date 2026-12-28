-- AIV-P2-226: a message to more than 500 people is stored only as agreed by a second operator. The column defaults to
-- false and the check passes for every stored row (none is over 500: the previous image refuses them), so the previous
-- image, which never writes the column and never stores more than 500, keeps working on this schema (ADR-004).
ALTER TABLE "notifications"."broadcast" ADD COLUMN "second_person_agreed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "notifications"."broadcast" ADD CONSTRAINT "broadcast_over_limit_agreed" CHECK ("notifications"."broadcast"."expected_count" <= 500 or "notifications"."broadcast"."second_person_agreed");