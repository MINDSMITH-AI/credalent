-- Custom migration (drizzle-kit generate --custom), AIV-P1-515: a held candidate may be given their final decision. The
-- app role updates those four columns only, and the restrictive policy decision_hold_only (0022) lets it change a
-- `hold` row and nothing else. It still cannot delete a decision.
GRANT UPDATE (decision, decided_by, decided_at, note) ON "decisions"."decision" TO aivera_app;
