-- AIV-P2-226: a message to more than 500 people is stored only as agreed by a second operator. The column defaults to
-- false and the check passes for every stored row (none is over 500: the previous image refuses them), so the previous
-- image's writes all still pass on this schema (ADR-004): it never writes the column and never stores more than 500.
-- One limit: the previous image's `change` does not write the column either, so during the overlap or after a rollback
-- an agreed, planned message that it changes keeps `true` with words nobody agreed to, and the new worker would send
-- those past 500 if the audience grew. After a rollback of this release, save again or end every planned message that
-- was agreed (modules/notifications/README.md).
ALTER TABLE "notifications"."broadcast" ADD COLUMN "second_person_agreed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "notifications"."broadcast" ADD CONSTRAINT "broadcast_over_limit_agreed" CHECK ("notifications"."broadcast"."expected_count" <= 500 or "notifications"."broadcast"."second_person_agreed");