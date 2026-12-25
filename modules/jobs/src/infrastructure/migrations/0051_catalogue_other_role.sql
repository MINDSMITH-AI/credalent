-- Custom migration (drizzle-kit generate --custom), AIV-P1-691: publishes the next catalogue version, a copy of the latest
-- published one with the fallback job type `other_role`, so a job none of the others fits is drafted from its description
-- alone. It takes one default competency, only for a rubric started without a draft. Published versions never change
-- (ADR-013 point 4), so this is a new version, built as a draft and then published; jobs pinned earlier are untouched.
-- An operator's own entry wins: a job type holding the key or the label, or a competency holding the key but not
-- offered, means nothing is published (a label held under another key leaves no fallback), and an offered competency
-- holding the key or the name stands for the new one. Synthetic, generic text. An open draft stops the
-- migration, as in 0049: publish or discard it, then deploy again. No platform audit row; the version row records
-- system:seed and the reason.
DO $$
DECLARE
  latest integer;
  v integer;
  tbl text;
  cols text;
  ckey text;
BEGIN
  IF EXISTS (SELECT 1 FROM "jobs"."catalogue_version" WHERE status = 'draft') THEN
    RAISE EXCEPTION 'AIV-P1-691: publish or discard the open catalogue draft before this migration runs.';
  END IF;
  SELECT max(version) INTO latest FROM "jobs"."catalogue_version";
  IF EXISTS (SELECT 1 FROM "jobs"."catalogue_job_type" WHERE key = 'other_role' OR (version = latest AND lower(label ->> 'en') = 'other job'))
    OR EXISTS (SELECT 1 FROM "jobs"."catalogue_competency" WHERE version = latest AND key = 'delivering_the_work_of_the_role'
      AND state NOT IN ('published', 'deprecated')) THEN
    RETURN;
  END IF;
  v := latest + 1;
  INSERT INTO "jobs"."catalogue_version" ("version", "status", "created_by", "created_at")
  VALUES (v, 'draft', 'system:seed', now());
  FOREACH tbl IN ARRAY ARRAY['catalogue_family', 'catalogue_job_type', 'catalogue_region', 'catalogue_pack', 'catalogue_pack_competency',
      'catalogue_regional_hint', 'catalogue_skill', 'catalogue_skill_alias', 'catalogue_skill_link', 'catalogue_competency',
      'catalogue_job_type_competency'] LOOP
    SELECT string_agg(quote_ident(column_name), ', ') INTO cols FROM information_schema.columns
      WHERE table_schema = 'jobs' AND table_name = tbl AND column_name <> 'version';
    EXECUTE format('INSERT INTO jobs.%I (version, %s) SELECT $1, %s FROM jobs.%I WHERE version = $2', tbl, cols, cols, tbl)
      USING v, latest;
    EXECUTE format('ANALYZE jobs.%I', tbl);
  END LOOP;

  SELECT key INTO ckey FROM "jobs"."catalogue_competency"
    WHERE version = v AND state IN ('published', 'deprecated')
      AND (key = 'delivering_the_work_of_the_role' OR lower(btrim(name)) = 'delivering the work of the role')
    ORDER BY (key = 'delivering_the_work_of_the_role') DESC LIMIT 1;
  IF ckey IS NULL THEN
    ckey := 'delivering_the_work_of_the_role';
    INSERT INTO "jobs"."catalogue_competency" ("version", "key", "position", "name", "meaning", "evidence", "level_1", "level_2", "level_3", "level_4", "level_5", "indicators", "negative_indicators")
    SELECT v, ckey, coalesce(max(position), -1) + 1, 'Delivering the work of the role',
      'Does the main work of the job to a good standard and shows what came of it.',
      'Work samples, documents and records of work done, handover or incident notes, references from people who saw the work.',
      'Does set tasks of the role with close guidance.',
      'Does routine work of the role alone and asks for help with the unusual.',
      'Runs the work of the role end to end, including the problems that come up.',
      'Handles the hardest cases and helps others do the work well.',
      'Sets how the work is done across teams or sites and improves its results.',
      ARRAY['Work done is shown with its result.', 'Problems are recorded with the action taken.']::text[],
      ARRAY['Duties are listed with nothing to inspect.', 'No result of the work is shown.']::text[]
    FROM "jobs"."catalogue_competency" WHERE version = v;
  END IF;

  INSERT INTO "jobs"."catalogue_job_type" ("version", "key", "position", "label", "evidence", "starter_competencies")
  SELECT v, 'other_role', (SELECT coalesce(max(position), -1) + 1 FROM "jobs"."catalogue_job_type" WHERE version = v),
    '{"en": "Other job"}'::jsonb,
    '{"en": "Work samples, documents and records of work done, handover or incident notes, references from people who saw the work"}'::jsonb,
    ARRAY[c.name]
  FROM "jobs"."catalogue_competency" c WHERE c.version = v AND c.key = ckey;
  INSERT INTO "jobs"."catalogue_job_type_competency" ("version", "job_type_key", "competency_key", "position", "weight_percent", "level_needed", "type")
  VALUES (v, 'other_role', ckey, 0, 100, 3, 'mandatory');

  UPDATE "jobs"."catalogue_version"
  SET status = 'published', published_by = 'system:seed', published_at = now(),
    reason = 'A fallback job type, "Other job", for a job no other type fits (AIV-P1-691).'
  WHERE version = v;
END $$;
