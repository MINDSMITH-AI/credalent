-- AIV-P5-061: force row-level security on the two new policied tables, their owner included (AGENTS.md 3.4).
ALTER TABLE "candidates"."correction_task" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "candidates"."pending_correction" FORCE ROW LEVEL SECURITY;
