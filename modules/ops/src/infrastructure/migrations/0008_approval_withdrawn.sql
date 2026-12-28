-- AIV-P2-227: the person who asked may take their own request back (`withdrawn`), and nobody else may; the asker is still
-- refused as decider for `agreed` and `refused`. Both checks only widen: every stored row and every write of the previous
-- image (agreed or refused by another person, expired by nobody) passes them, so that image keeps working (ADR-004).
ALTER TABLE "ops"."approval_request" DROP CONSTRAINT "approval_request_two_people";--> statement-breakpoint
ALTER TABLE "ops"."approval_request" DROP CONSTRAINT "approval_request_decision_check";--> statement-breakpoint
ALTER TABLE "ops"."approval_request" ADD CONSTRAINT "approval_request_two_people" CHECK ("ops"."approval_request"."decided_by" is null or ("ops"."approval_request"."decided_by" = "ops"."approval_request"."asked_by") = ("ops"."approval_request"."decision" is not distinct from 'withdrawn'));--> statement-breakpoint
ALTER TABLE "ops"."approval_request" ADD CONSTRAINT "approval_request_decision_check" CHECK ("ops"."approval_request"."decision" in ('agreed', 'refused', 'expired', 'withdrawn'));