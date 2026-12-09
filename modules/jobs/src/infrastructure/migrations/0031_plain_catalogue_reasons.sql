-- Custom migration (drizzle-kit generate --custom), AIV-P1-390 (D-13): the operator console shows each version's reason,
-- and two seeded ones carry ticket keys. Their wording changes, nothing else: the entries and every version's content stay
-- as published (ADR-013 point 4). The frozen-version trigger is switched off for this one statement and back on in the same
-- transaction, ENABLE ALWAYS as migration 0016 left it; only rows whose reason is exactly the old text change, so a rerun
-- or a database that never had them changes nothing. Like the seeds (0017, 0029) it writes no platform audit row.
DO $$
BEGIN
  ALTER TABLE "jobs"."catalogue_version" DISABLE TRIGGER "catalogue_version_frozen_check";
  UPDATE "jobs"."catalogue_version"
  SET reason = 'Catalogue version 1 from the code catalogue'
  WHERE reason = 'Catalogue version 1 from code (AIV-P1-004, AIV-P1-061)';
  UPDATE "jobs"."catalogue_version"
  SET reason = 'Code anchors for Test automation design, signed off by the owner on 4 Dec 2026'
  WHERE reason = 'Code anchors for Test automation design (AIV-P1-190), signed off by the owner on 4 Dec 2026 (#740)';
  ALTER TABLE "jobs"."catalogue_version" ENABLE ALWAYS TRIGGER "catalogue_version_frozen_check";
END $$;
