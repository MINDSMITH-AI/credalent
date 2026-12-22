// AIV-P1-720: the base catalogue (job types, their default competencies and the skills of each competency) as data,
// catalogue-base.json, and the jobs migration generated from it:
// pnpm --filter @credalent/seed catalogue:base > modules/jobs/src/infrastructure/migrations/0049_catalogue_base.sql
// The output is committed and reviewed like any migration; catalogue-base.test.ts fails when the two drift apart.
// Synthetic, generic catalogue text; public product names only.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertFairSkill, LINK_ROLES, MAX_DEFAULTS, nameKey, normaliseAlias, SKILL_CATEGORIES } from '@credalent/jobs';
import { z } from 'zod';

const key = z.string().regex(/^[a-z][a-z0-9_]{2,47}$/);
const text = (max: number) => z.string().trim().min(1).max(max);
const levels = z.array(text(500)).length(5);
const link = z.strictObject({ skill: key, importance: z.int().min(1).max(5), role: z.enum(LINK_ROLES) });

const baseSchema = z.strictObject({
  families: z.array(z.strictObject({ key, label: text(120) })),
  jobTypes: z.array(
    z.strictObject({
      key,
      label: text(120),
      family: key,
      evidence: text(1000),
      competencies: z
        .array(
          z.strictObject({
            competency: key,
            weightPercent: z.int().min(1).max(100),
            levelNeeded: z.int().min(1).max(5),
            type: z.enum(['mandatory', 'desirable']),
          }),
        )
        .min(1)
        .max(MAX_DEFAULTS),
    }),
  ),
  /** New platform competencies by key. */
  competencies: z.record(
    key,
    z.strictObject({
      name: text(200),
      meaning: text(1000),
      evidence: text(1000),
      levels,
      indicators: z.array(text(200)).min(1).max(10),
      negativeIndicators: z.array(text(200)).min(1).max(10),
    }),
  ),
  /** New skills by key. */
  skills: z.record(
    key,
    z.strictObject({
      name: text(120),
      category: z.enum(SKILL_CATEGORIES),
      description: text(1000),
      levels,
      aliases: z.array(text(120)).max(30),
    }),
  ),
  /** Skills linked to a competency, by the competency's key: a new one, or one an earlier migration published. */
  links: z.record(key, z.array(link).min(1).max(50)),
  /** The name of each competency an earlier migration published that `jobTypes` or `links` names. */
  publishedCompetencies: z.record(key, text(200)),
});
export type BaseCatalogue = z.infer<typeof baseSchema>;

export const readBase = (): BaseCatalogue =>
  baseSchema.parse(JSON.parse(readFileSync(join(import.meta.dirname, 'catalogue-base.json'), 'utf8')));

const repeated = (values: string[]) => values.filter((v, i) => values.indexOf(v) !== i);

/** Every rule the data must keep that its shape cannot say, as readable problems. Empty when the data is sound. */
export function baseProblems(base: BaseCatalogue): string[] {
  const problems: string[] = [];
  const competencyName = (k: string) => base.competencies[k]?.name ?? base.publishedCompetencies[k];

  for (const k of Object.keys(base.competencies))
    if (base.publishedCompetencies[k]) problems.push(`competency ${k} is both new and published`);
  for (const name of repeated(
    [...Object.values(base.competencies).map((c) => c.name), ...Object.values(base.publishedCompetencies)].map(nameKey),
  ))
    problems.push(`competency name "${name}" twice`);

  const families = new Set(['engineering', 'ai_llm', 'data', 'product', 'sales', 'writing_support']);
  for (const f of base.families) families.add(f.key);
  for (const t of base.jobTypes) {
    if (!families.has(t.family)) problems.push(`job type ${t.key}: unknown family ${t.family}`);
    if (t.competencies.reduce((sum, c) => sum + c.weightPercent, 0) !== 100)
      problems.push(`job type ${t.key}: weights do not total 100`);
    for (const c of t.competencies) {
      if (!competencyName(c.competency)) problems.push(`job type ${t.key}: unknown competency ${c.competency}`);
      // Every competency a job type offers brings at least five skills (the ticket's floor for the ones it links).
      if (base.competencies[c.competency] && (base.links[c.competency]?.length ?? 0) < 5)
        problems.push(`competency ${c.competency}: fewer than 5 skills`);
    }
    for (const k of repeated(t.competencies.map((c) => c.competency)))
      problems.push(`job type ${t.key}: competency ${k} twice`);
  }
  for (const k of repeated(base.jobTypes.map((t) => t.key))) problems.push(`job type ${k} twice`);
  for (const k of Object.keys(base.competencies))
    if (!base.jobTypes.some((t) => t.competencies.some((c) => c.competency === k)))
      problems.push(`competency ${k}: no job type uses it`);

  const linked = new Set<string>();
  for (const [competency, links] of Object.entries(base.links)) {
    if (!competencyName(competency)) problems.push(`links: unknown competency ${competency}`);
    for (const k of repeated(links.map((l) => l.skill))) problems.push(`links of ${competency}: skill ${k} twice`);
    for (const l of links) linked.add(l.skill);
  }
  for (const k of Object.keys(base.skills)) if (!linked.has(k)) problems.push(`skill ${k}: linked to no competency`);

  // One name or alias never reads as two skills (the alias lookup compares normalised text).
  const owner = new Map<string, string>();
  for (const [k, skill] of Object.entries(base.skills)) {
    const own = [skill.name, ...skill.aliases].map(normaliseAlias);
    for (const n of repeated(own)) problems.push(`skill ${k}: alias "${n}" repeats its name or another alias`);
    for (const n of new Set(own)) {
      if (!n) problems.push(`skill ${k}: an alias with no letters`);
      if (owner.has(n)) problems.push(`"${n}" names both ${owner.get(n)} and ${k}`);
      owner.set(n, k);
    }
    if (new Set(skill.levels).size !== 5) problems.push(`skill ${k}: a level description repeats`);
  }

  const fair = (what: string, name: string, description: string, aliases: string[] = []) => {
    try {
      assertFairSkill({ name, description, aliases: aliases.map((alias) => ({ alias })) });
    } catch {
      problems.push(`${what}: breaks the fairness rule (an employer or an origin)`);
    }
  };
  for (const [k, s] of Object.entries(base.skills))
    fair(`skill ${k}`, s.name, [s.description, ...s.levels].join(' '), s.aliases);
  for (const [k, c] of Object.entries(base.competencies)) {
    fair(
      `competency ${k}`,
      c.name,
      [c.meaning, c.evidence, ...c.levels, ...c.indicators, ...c.negativeIndicators].join(' '),
    );
    if (new Set(c.levels).size !== 5) problems.push(`competency ${k}: a level description repeats`);
  }
  return problems;
}

type Literal = string | number | boolean | readonly string[];
/** A SQL literal of trusted code text: quotes doubled (standard_conforming_strings is on), arrays typed. */
const lit = (value: Literal): string =>
  typeof value === 'string'
    ? `'${value.replaceAll("'", "''")}'`
    : Array.isArray(value)
      ? `ARRAY[${value.map(lit).join(', ')}]::text[]`
      : String(value);
const values = (rows: Literal[][]) => rows.map((row) => `    (${row.map(lit).join(', ')})`).join(',\n');
/** A name as the migrations compare it; the same text `nameKey` gives. */
const sqlNameKey = (column: string) => `lower(regexp_replace(btrim(${column}), '\\s+', ' ', 'g'))`;

const OFFERED = `IN ('published', 'deprecated')`;
/** A skill name as the alias lookup compares it: the SQL of \`normaliseAlias\` (case, punctuation and spaces dropped; + # and a dot inside a word kept). */
const sqlNormalised = (column: string) =>
  `btrim(regexp_replace(regexp_replace(regexp_replace(lower(normalize(${column}, NFKC)), '[^[:alnum:]+#.]+', ' ', 'g'), '\\.(?![[:alnum:]])', ' ', 'g'), '\\s+', ' ', 'g'))`;

/** The migration that publishes the next catalogue version with the base data. */
export function baseMigration(base: BaseCatalogue): string {
  const competencyName = (k: string) => base.competencies[k]?.name ?? base.publishedCompetencies[k] ?? k;
  const skills = Object.entries(base.skills);
  const competencyCount = Object.keys(base.competencies).length;
  const links = Object.entries(base.links).flatMap(([competency, list]) =>
    list.map((l): Literal[] => [l.skill, competency, l.importance, l.role]),
  );
  // Every competency and skill the data names, new or published earlier, to find the row that stands for it.
  const named = [...Object.keys(base.competencies), ...Object.keys(base.publishedCompetencies)];
  const linkedSkills = [...new Set(links.map(([skill]) => String(skill)))];
  // Every family a job type names: the new ones with their label, the published ones by key alone.
  const families = [...new Set(base.jobTypes.map((t) => t.family))].map((k): [string, string] => [
    k,
    base.families.find((f) => f.key === k)?.label ?? '',
  ]);
  return `-- Custom migration, generated by tools/seed/src/catalogue-base.ts from catalogue-base.json: do not edit by hand.
-- AIV-P1-720: publishes the next catalogue version, a copy of the latest published one with the base catalogue:
-- ${base.jobTypes.length} more job types with their default competencies (weight, level needed, mandatory or desirable), ${competencyCount} more platform
-- competencies with five levels and indicators, ${skills.length} more skills with aliases, and ${links.length} links from skills to
-- competencies, so every competency a job type offers brings its skills. Published versions never change (ADR-013
-- point 4), so this is a new version, built as a draft and then published; jobs pinned to an earlier version are untouched.
-- What an operator already holds wins, and the base data points at it. A competency or skill whose key or name is taken
-- is not added: the operator's entry stands for it (by key first, so a renamed entry is still found; then by name, or
-- for a skill an alias), and job types and links use that entry. An alias another skill already answers to is not added.
-- A job type is left out whole when its key or label is taken, or when one of its competencies has no offered entry
-- to stand for it, so its weights always total 100. What was left out is named in the version's reason, which the
-- console's history shows (the migrate client discards a NOTICE). The copied tables are analysed first: a version the
-- planner has no statistics for is estimated at one row, and the joins below then run for minutes.
-- Synthetic, generic text; public product names only. An open draft stops the migration, as in 0040 and 0047: publish
-- or discard the draft first, then deploy again. Like them it writes no platform audit row; the version row records
-- system:seed and the reason.
DO $$
DECLARE
  latest integer;
  v integer;
  tbl text;
  cols text;
  n integer;
  held text := '';
BEGIN
  IF EXISTS (SELECT 1 FROM "jobs"."catalogue_version" WHERE status = 'draft') THEN
    RAISE EXCEPTION 'AIV-P1-720: publish or discard the open catalogue draft before this migration runs.';
  END IF;
  SELECT max(version) INTO latest FROM "jobs"."catalogue_version";
  v := latest + 1;
  INSERT INTO "jobs"."catalogue_version" ("version", "status", "created_by", "created_at")
  VALUES (v, 'draft', 'system:seed', now());
  -- Parents before children (foreign keys); every column but version, as a draft copies them.
  FOREACH tbl IN ARRAY ARRAY['catalogue_family', 'catalogue_job_type', 'catalogue_region', 'catalogue_pack', 'catalogue_pack_competency',
      'catalogue_regional_hint', 'catalogue_skill', 'catalogue_skill_alias', 'catalogue_skill_link', 'catalogue_competency',
      'catalogue_job_type_competency'] LOOP
    SELECT string_agg(quote_ident(column_name), ', ') INTO cols FROM information_schema.columns
      WHERE table_schema = 'jobs' AND table_name = tbl AND column_name <> 'version';
    EXECUTE format('INSERT INTO jobs.%I (version, %s) SELECT $1, %s FROM jobs.%I WHERE version = $2', tbl, cols, cols, tbl)
      USING v, latest;
    EXECUTE format('ANALYZE jobs.%I', tbl);
  END LOOP;

  INSERT INTO "jobs"."catalogue_family" ("version", "key", "position", "label")
  SELECT v, x.k, x.p + (SELECT coalesce(max(position), -1) + 1 FROM "jobs"."catalogue_family" WHERE version = v), jsonb_build_object('en', x.l)
  FROM (VALUES
${values(base.families.map((f, i) => [f.key, i, f.label]))}
  ) AS x(k, p, l)
  WHERE NOT EXISTS (SELECT 1 FROM "jobs"."catalogue_family" f WHERE f.version = v AND (f.key = x.k OR lower(f.label ->> 'en') = lower(x.l)));
  -- The offered family that stands for each base one: its key first, then its label.
  CREATE TEMP TABLE base_family ON COMMIT DROP AS
  SELECT x.k, (SELECT f.key FROM "jobs"."catalogue_family" f
      WHERE f.version = v AND f.state ${OFFERED} AND (f.key = x.k OR lower(f.label ->> 'en') = lower(x.l))
      ORDER BY (f.key = x.k) DESC, f.key LIMIT 1) AS key
  FROM (VALUES
${values(families.map(([k, l]) => [k, l]))}
  ) AS x(k, l);

  INSERT INTO "jobs"."catalogue_competency" ("version", "key", "position", "name", "meaning", "evidence", "level_1", "level_2", "level_3", "level_4", "level_5", "indicators", "negative_indicators")
  SELECT v, x.k, x.p + (SELECT coalesce(max(position), -1) + 1 FROM "jobs"."catalogue_competency" WHERE version = v), x.n, x.m, x.e, x.l1, x.l2, x.l3, x.l4, x.l5, x.i, x.ni
  FROM (VALUES
${values(Object.entries(base.competencies).map(([k, c], i) => [k, i, c.name, c.meaning, c.evidence, ...c.levels, c.indicators, c.negativeIndicators]))}
  ) AS x(k, p, n, m, e, l1, l2, l3, l4, l5, i, ni)
  WHERE NOT EXISTS (SELECT 1 FROM "jobs"."catalogue_competency" c WHERE c.version = v AND (c.key = x.k OR ${sqlNameKey('c.name')} = ${sqlNameKey('x.n')}));
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n < ${competencyCount} THEN
    held := held || format(' Base competencies not added, their key or name is taken: %s.', ${competencyCount} - n);
  END IF;
  -- The offered entry that stands for each competency the data names: its key first (a rename keeps the key), then its name.
  CREATE TEMP TABLE base_competency ON COMMIT DROP AS
  SELECT x.k, (SELECT c.key FROM "jobs"."catalogue_competency" c
      WHERE c.version = v AND c.state ${OFFERED} AND (c.key = x.k OR ${sqlNameKey('c.name')} = x.nk)
      ORDER BY (c.key = x.k) DESC, c.key LIMIT 1) AS key
  FROM (VALUES
${values(named.map((k) => [k, nameKey(competencyName(k))]))}
  ) AS x(k, nk);

  CREATE TEMP TABLE base_default (job_type text, position integer, k text, weight integer, level integer, type text) ON COMMIT DROP;
  INSERT INTO base_default VALUES
${values(base.jobTypes.flatMap((t) => t.competencies.map((c, i): Literal[] => [t.key, i, c.competency, c.weightPercent, c.levelNeeded, c.type])))};
  CREATE TEMP TABLE base_job_type ON COMMIT DROP AS
  SELECT x.*, (
      -- A key any version holds is never reused (ADR-013 point 5), archived ones included; nor a label this version shows.
      NOT EXISTS (SELECT 1 FROM "jobs"."catalogue_job_type" t WHERE t.key = x.k)
      AND NOT EXISTS (SELECT 1 FROM "jobs"."catalogue_job_type" t WHERE t.version = v AND lower(t.label ->> 'en') = lower(x.l))
      -- Each default has its own offered competency: none missing, no two the same.
      AND (SELECT count(DISTINCT c.key) = count(*) FROM base_default d LEFT JOIN base_competency c ON c.k = d.k WHERE d.job_type = x.k)
    ) AS added
  FROM (VALUES
${values(base.jobTypes.map((t, i) => [t.key, i, t.label, t.evidence, t.family]))}
  ) AS x(k, p, l, e, f);
  IF EXISTS (SELECT 1 FROM base_job_type WHERE NOT added) THEN
    held := held || ' Job types left out: ' || (SELECT string_agg(k, ', ' ORDER BY p) FROM base_job_type WHERE NOT added) || '.';
  END IF;
  INSERT INTO "jobs"."catalogue_job_type" ("version", "key", "position", "label", "evidence", "starter_competencies", "family")
  SELECT v, j.k, j.p + (SELECT coalesce(max(position), -1) + 1 FROM "jobs"."catalogue_job_type" WHERE version = v),
    jsonb_build_object('en', j.l), jsonb_build_object('en', j.e),
    ARRAY(SELECT c.name FROM base_default d JOIN base_competency b ON b.k = d.k
      JOIN "jobs"."catalogue_competency" c ON c.version = v AND c.key = b.key
      WHERE d.job_type = j.k ORDER BY d.position),
    (SELECT f.key FROM base_family f WHERE f.k = j.f)
  FROM base_job_type j WHERE j.added;
  INSERT INTO "jobs"."catalogue_job_type_competency" ("version", "job_type_key", "competency_key", "position", "weight_percent", "level_needed", "type")
  SELECT v, d.job_type, b.key, d.position, d.weight, d.level, d.type
  FROM base_default d JOIN base_job_type j ON j.k = d.job_type AND j.added JOIN base_competency b ON b.k = d.k;

  -- A skill is not added when its key is taken, or when a skill of this version already answers to its name.
  CREATE TEMP TABLE skill_name ON COMMIT DROP AS
  SELECT s.key, ${sqlNormalised('s.name')} AS nn FROM "jobs"."catalogue_skill" s WHERE s.version = v;
  INSERT INTO "jobs"."catalogue_skill" ("version", "key", "position", "name", "category", "description", "level_1", "level_2", "level_3", "level_4", "level_5")
  SELECT v, x.k, x.p + (SELECT coalesce(max(position), -1) + 1 FROM "jobs"."catalogue_skill" WHERE version = v), x.n, x.c, x.d, x.l1, x.l2, x.l3, x.l4, x.l5
  FROM (VALUES
${values(skills.map(([k, s], i) => [k, i, s.name, normaliseAlias(s.name), s.category, s.description, ...s.levels]))}
  ) AS x(k, p, n, nn, c, d, l1, l2, l3, l4, l5)
  WHERE NOT EXISTS (SELECT 1 FROM skill_name s WHERE s.key = x.k OR s.nn = x.nn)
    AND NOT EXISTS (SELECT 1 FROM "jobs"."catalogue_skill_alias" a WHERE a.version = v AND a.normalised = x.nn);
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n < ${skills.length} THEN
    held := held || format(' Base skills not added, their key or name is taken: %s.', ${skills.length} - n);
  END IF;
  -- The offered skill that stands for each skill the links name: its key first, then its name, then an alias.
  DROP TABLE skill_name;
  CREATE TEMP TABLE skill_name ON COMMIT DROP AS
  SELECT s.key, ${sqlNormalised('s.name')} AS nn FROM "jobs"."catalogue_skill" s WHERE s.version = v AND s.state ${OFFERED};
  CREATE TEMP TABLE base_skill ON COMMIT DROP AS
  SELECT x.k, (SELECT s.key FROM skill_name s
      WHERE s.key = x.k OR s.nn = x.nn
        OR EXISTS (SELECT 1 FROM "jobs"."catalogue_skill_alias" a WHERE a.version = v AND a.skill_key = s.key AND a.normalised = x.nn)
      ORDER BY (s.key = x.k) DESC, (s.nn = x.nn) DESC, s.key LIMIT 1) AS key
  FROM (VALUES
${values(linkedSkills.map((k) => [k, base.skills[k] ? normaliseAlias(base.skills[k].name) : '']))}
  ) AS x(k, nn);
  -- Aliases only for the skills this migration added (a key the latest version held is the operator's skill), and
  -- never one another skill already answers to.
  INSERT INTO "jobs"."catalogue_skill_alias" ("version", "skill_key", "normalised", "alias")
  SELECT v, x.k, x.nm, x.a FROM (VALUES
${values(skills.flatMap(([k, s]) => s.aliases.map((a) => [k, normaliseAlias(a), a])))}
  ) AS x(k, nm, a)
  WHERE EXISTS (SELECT 1 FROM "jobs"."catalogue_skill" s WHERE s.version = v AND s.key = x.k)
    AND NOT EXISTS (SELECT 1 FROM "jobs"."catalogue_skill" p WHERE p.version = latest AND p.key = x.k)
    AND NOT EXISTS (SELECT 1 FROM skill_name o WHERE o.key <> x.k AND o.nn = x.nm)
    AND NOT EXISTS (SELECT 1 FROM "jobs"."catalogue_skill_alias" o WHERE o.version = v AND o.skill_key <> x.k AND o.normalised = x.nm)
  ON CONFLICT DO NOTHING;
  -- Links name a competency by its name, as the console saves them.
  INSERT INTO "jobs"."catalogue_skill_link" ("version", "skill_key", "pack_key", "competency_key", "competency", "importance", "role")
  SELECT v, s.key, '', ${sqlNameKey('c.name')}, c.name, x.i, x.r FROM (VALUES
${values(links)}
  ) AS x(k, ck, i, r)
  JOIN base_skill s ON s.k = x.k AND s.key IS NOT NULL
  JOIN base_competency b ON b.k = x.ck
  JOIN "jobs"."catalogue_competency" c ON c.version = v AND c.key = b.key
  ON CONFLICT DO NOTHING;
  -- A link is left out only when its skill or its competency has nothing offered to stand for it.
  SELECT count(*) INTO n FROM (VALUES
${values(links.map(([skill, competency]) => [skill as string, competency as string]))}
  ) AS x(k, ck)
  LEFT JOIN base_skill s ON s.k = x.k LEFT JOIN base_competency b ON b.k = x.ck
  WHERE s.key IS NULL OR b.key IS NULL;
  IF n > 0 THEN
    held := held || format(' Skill links left out, their skill or competency is not offered: %s.', n);
  END IF;

  UPDATE "jobs"."catalogue_version"
  SET status = 'published', published_by = 'system:seed', published_at = now(),
    reason = left('The base catalogue: more job types, their competencies and the skills of each (AIV-P1-720).' || held, 1000)
  WHERE version = v;
END $$;
`;
}

if (import.meta.main) {
  const base = readBase();
  const problems = baseProblems(base);
  if (problems.length > 0) throw new Error(problems.join('\n'));
  process.stdout.write(baseMigration(base));
}
