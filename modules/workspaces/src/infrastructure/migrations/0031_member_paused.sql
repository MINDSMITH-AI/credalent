-- AIV-P2-212 "Pause access", the first of two releases (ADR-004 point 3): the status is allowed and the code reads it,
-- but nothing writes it yet. The image before this one refuses a paused person (its request context and every worker read
-- ask for 'active', and nothing parses the status), yet it would count their place as free (`seatsUsed`) and let an
-- invitation make them active again (`acceptInvitation`). So "Pause access" ships only once this release is live in
-- every environment that holds data. Expand only: the previous image writes none but the three statuses it knows.
ALTER TABLE "workspaces"."member" DROP CONSTRAINT "member_status_check";--> statement-breakpoint
ALTER TABLE "workspaces"."member" ADD CONSTRAINT "member_status_check" CHECK ("workspaces"."member"."status" in ('invited', 'active', 'paused', 'removed'));