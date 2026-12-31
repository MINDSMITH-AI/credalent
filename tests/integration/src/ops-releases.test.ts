import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createReleaseEffects } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createDb, migrateModules, MODULES, withWorkspace, type Db } from '@credalent/db';
import { createMappingRunReads } from '@credalent/evidence/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Feature: what a prompt release moved, and how often a person corrected a prompt (AIV-P2-252), against real PostgreSQL
// as the non-owner aivera_app role: the audit log's ids and times, the evidence module's runs and the assessment
// module's counts, each read inside the workspace's own withWorkspace, as server/operator.ts reads them.
// Synthetic workspaces and people only (personas.md).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const id = (n: number) => `0190d4a2-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const day = (n: number, hour = 9) => new Date(Date.UTC(2027, 0, n, hour)).toISOString();
const [V8, V9] = ['evidence.mapToCompetency@8', 'evidence.mapToCompetency@9'];
const MODEL = 'gpt-4.1-mini';
const [JOB, RUBRIC, CV, REFERENCE, ALEX] = [id(1), id(2), id(3), id(4), id(0xa1)];

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let meridian: string;
let gulf: string;
let next = 0x1000;
const fresh = () => id(next++);
const person = (n: number) => id(0x500 + n);

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

/** A mapping run as the worker stores one, with the sources it read. */
async function run(workspaceId: string, candidateId: string, version: string, at: string, sources = [CV]) {
  const runId = fresh();
  await withWorkspace(app, workspaceId, (tx) =>
    tx.execute(sql`insert into evidence.mapping (id, workspace_id, candidate_id, job_id, rubric_version_id, prompt_version,
        model, changes, sources, digest, created_at)
      values (${runId}, ${workspaceId}, ${candidateId}, ${JOB}, ${RUBRIC}, ${version}, ${MODEL}, '[]'::jsonb,
        ${JSON.stringify(sources.map((sourceId) => ({ sourceId, fingerprint: 'f', links: [] })))}::jsonb, 'digest', ${at})`),
  );
  return runId;
}

/** A stored result with this backed score, as the assessment worker writes one. */
async function score(workspaceId: string, candidateId: string, backed: number, at: string) {
  const resultId = fresh();
  await withWorkspace(app, workspaceId, (tx) =>
    tx.execute(sql`insert into assessment.result (id, workspace_id, candidate_id, job_id, rubric_version_id, policy_version,
        backed_score, upper_bound, meets_need, competency_count, missing_critical, confidence, competencies, assessed_at)
      values (${resultId}, ${workspaceId}, ${candidateId}, ${JOB}, ${RUBRIC}, 3, ${backed}, ${backed}, 1, 2, '[]'::jsonb,
        'Medium', '[{"proven":{"level":3,"itemIds":["synthetic"]},"claimItemIds":[]}]'::jsonb, ${at})`),
  );
  return resultId;
}

/** A result the mapping run caused, with the `score.changed` audit entry that names the run, as assessForJob writes both. */
async function scoreFrom(workspaceId: string, candidateId: string, runId: string, backed: number, at: string) {
  const resultId = await score(workspaceId, candidateId, backed, at);
  await withWorkspace(app, workspaceId, (tx) =>
    tx.execute(sql`insert into audit.entry (id, workspace_id, occurred_at, actor_type, action, subject_type, subject_id, after, note)
      values (${fresh()}, ${workspaceId}, ${at}, 'system', 'score.changed', 'candidate', ${candidateId},
        ${JSON.stringify({ resultId, cause: 'evidence', causeId: runId })}::jsonb, 'Synthetic reason.')`),
  );
}

/** `scores[i]` is person i's backed score after @9; null: the assessment changed nothing, so no result was stored. */
async function released(workspaceId: string, scores: (number | null)[]) {
  const nines: string[] = [];
  for (const [i, after] of scores.entries()) {
    await scoreFrom(workspaceId, person(i), await run(workspaceId, person(i), V8, day(1)), 50, day(1, 10));
    const nine = await run(workspaceId, person(i), V9, day(5));
    nines.push(nine);
    if (after !== null) await scoreFrom(workspaceId, person(i), nine, after, day(5, 10));
  }
  return nines;
}

/** The three reads in order, as `releaseReads` in server/operator.ts makes them. */
async function read(workspaceId: string) {
  const audit = createAudit(app);
  const changed = await audit.listSubjectsOf(workspaceId, 'evidence.level_changed');
  const facts = await createMappingRunReads(app).factsFor(
    workspaceId,
    changed.map((entry) => ({ itemId: entry.subjectId, at: entry.occurredAt })),
  );
  const causes = await audit.listScoreCauses(workspaceId, 'evidence');
  return createReleaseEffects(app).effectsFor(workspaceId, {
    ...facts,
    causes: causes.map((cause) => ({ resultId: cause.resultId, mappingId: cause.causeId })),
    firstRuns: [
      { promptVersion: V8, model: MODEL, at: new Date(day(1)) },
      { promptVersion: V9, model: MODEL, at: new Date(day(5)) },
    ],
  });
}

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  await migrateModules(urlFor('aivera_migrator'), MODULES);
  app = createDb(urlFor('aivera_app'), { max: 2 });
  const workspaces = createWorkspaces(app, createAudit(app));
  const workspace = (name: string) =>
    workspaces
      .createWorkspace({ name, company: name, hiringFocus: 'AI', synthetic: true, creatorUserId: ALEX })
      .then((w) => w.id);
  meridian = await workspace('Meridian Talent');
  gulf = await workspace('Gulf Talent Partners');

  // Meridian Talent: eight people mapped on @8 and again on @9. Five moved (+4, -6, +11, +7, -8), one kept their score
  // with a new result (and had a level changed by hand between the runs), one kept it with none, and one's second run
  // also read a new source.
  const nines = await released(meridian, [54, 44, 61, 57, 42, 50, null]);
  await scoreFrom(meridian, person(7), await run(meridian, person(7), V8, day(1)), 50, day(1, 10));
  await scoreFrom(meridian, person(7), await run(meridian, person(7), V9, day(5), [CV, REFERENCE]), 80, day(5, 10));
  // Three weeks on, a reviewed work sample re-scores the person the release left alone: no mapping run caused it.
  await score(meridian, person(6), 90, day(26));

  // After the release, a person corrected @9's answer for person 0 twice: an item's level, and a contradiction.
  const [sourceId, itemId, otherItemId] = [fresh(), fresh(), fresh()];
  await withWorkspace(app, meridian, async (tx) => {
    await tx.execute(sql`insert into evidence.source (id, workspace_id, candidate_id, kind, label, captured_at, synthetic, created_at)
      values (${sourceId}, ${meridian}, ${person(0)}, 'document', 'Synthetic notes', ${day(1)}, true, ${day(1)})`);
    for (const item of [itemId, otherItemId])
      await tx.execute(sql`insert into evidence.item (id, workspace_id, source_id, candidate_id, excerpt, provenance,
          strength, limit_statement, synthetic, created_at, mapping_id)
        values (${item}, ${meridian}, ${sourceId}, ${person(0)}, 'Synthetic excerpt.', 'submitted', 'supporting', 'A limit.',
          true, ${day(5)}, ${nines[0]})`);
    await tx.execute(sql`insert into evidence.comparison (id, workspace_id, candidate_id, job_id, mapping_id, competency_id,
        item_id, other_item_id, outcome, resolved_by, resolved_at, resolution_note, resolution_limit, created_at)
      values (${fresh()}, ${meridian}, ${person(0)}, ${JOB}, ${nines[0]}, ${fresh()}, ${itemId}, ${otherItemId},
        'contradiction', ${ALEX}, ${day(6)}, 'Synthetic reason.', 'A limit.', ${day(5)})`);
    await tx.execute(sql`insert into audit.entry (id, workspace_id, occurred_at, actor_type, actor_id, action, subject_type, subject_id, note)
      values (${fresh()}, ${meridian}, ${day(6, 11)}, 'user', ${ALEX}, 'evidence.level_changed', 'evidence_item', ${itemId}, 'Synthetic reason.')`);
    // Person 5: a level changed twice on an item recorded from its source (no run wrote it), once between the runs.
    const recorded = fresh();
    await tx.execute(sql`insert into evidence.source (id, workspace_id, candidate_id, kind, label, captured_at, synthetic, created_at)
      values (${recorded}, ${meridian}, ${person(5)}, 'document', 'Synthetic notes', ${day(1)}, true, ${day(1)})`);
    const recordedItem = fresh();
    await tx.execute(sql`insert into evidence.item (id, workspace_id, source_id, candidate_id, excerpt, provenance,
        strength, limit_statement, synthetic, created_at)
      values (${recordedItem}, ${meridian}, ${recorded}, ${person(5)}, 'Synthetic excerpt.', 'submitted', 'supporting',
        'A limit.', true, ${day(1)})`);
    for (const at of [day(3), day(9)])
      await tx.execute(sql`insert into audit.entry (id, workspace_id, occurred_at, actor_type, actor_id, action, subject_type, subject_id, note)
        values (${fresh()}, ${meridian}, ${at}, 'user', ${ALEX}, 'evidence.level_changed', 'evidence_item', ${recordedItem}, 'Synthetic reason.')`);
    // And a score changed after an interview for person 1: new information, counted apart.
    const changed = fresh();
    await tx.execute(sql`insert into assessment.result (id, workspace_id, candidate_id, job_id, rubric_version_id, policy_version,
        backed_score, upper_bound, meets_need, competency_count, missing_critical, confidence, competencies, assessed_at)
      values (${changed}, ${meridian}, ${person(1)}, ${JOB}, ${RUBRIC}, 3, 60, 60, 1, 2, '[]'::jsonb, 'Medium',
        '[{"proven":{"level":3,"itemIds":["synthetic"]},"claimItemIds":[]}]'::jsonb, ${day(7)})`);
    await tx.execute(sql`insert into assessment.interview_change (id, workspace_id, candidate_id, job_id, result_id,
        competency_id, source_id, rating, level, item_ids, reason, applied_by, applied_at, idempotency_key, preview_id)
      values (${fresh()}, ${meridian}, ${person(1)}, ${JOB}, ${changed}, ${fresh()}, ${fresh()}, 'clearly_shown', 3,
        '[]'::jsonb, 'Synthetic reason.', ${ALEX}, ${day(7)}, ${fresh()}, 'preview')`);
  });

  // Gulf Talent Partners: four people, each moved.
  await released(gulf, [70, 71, 72, 73]);
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Scenario: What moved after a release', () => {
  it('returns the compared, the moved, the median and the largest move as a band, per version change', async () => {
    const { releases } = await read(meridian);
    expect(releases).toEqual([
      {
        from: { promptVersion: V8, model: MODEL },
        to: { promptVersion: V9, model: MODEL },
        firstRunAt: new Date(day(5)),
        // Moves of 4, 6, 7, 8 and 11: the median is 7 and the largest sits in "10 to 14".
        people: {
          compared: 6,
          moved: 5,
          up: 3,
          down: 2,
          notComparable: 2,
          medianMove: 7,
          largestMove: { from: 10, to: 14 },
        },
      },
    ]);
  });

  it('returns no candidate, job, run or result id, and no score', async () => {
    const text = JSON.stringify(await read(meridian));
    expect(text).not.toMatch(/0190d4a2/);
    expect(text).not.toMatch(/"(?:backedScore|candidateId|jobId|id)"/);
  });
});

describe('Scenario: A new source is not a release effect', () => {
  it('the person whose second run read a new source is "not comparable", and their 30-point change is no move', async () => {
    const [release] = (await read(meridian)).releases;
    expect(release?.people).toMatchObject({ notComparable: 2, largestMove: { from: 10, to: 14 } });
  });

  // SAFETY: mutation check: restored isNotNull(item.mappingId) in mappingRunFacts -> this test and the release counts failed
  // SAFETY: mutation check: kept one time per changed item (the last listed) -> this test and the release counts failed
  it('a level a person changed between the runs, on an item no run wrote, makes the pair "not comparable"', async () => {
    const audit = createAudit(app);
    const changed = await audit.listSubjectsOf(meridian, 'evidence.level_changed');
    // Oldest first, so a read that kept only the last time of an item would keep day 9 and miss day 3.
    const ordered = changed.toSorted((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
    const facts = await createMappingRunReads(app).factsFor(
      meridian,
      ordered.map((entry) => ({ itemId: entry.subjectId, at: entry.occurredAt })),
    );
    const unmapped = facts.changes.filter((change) => change.mappingId === null);
    expect(unmapped.map((change) => [change.candidateId, change.at.toISOString()])).toEqual([
      [person(5), day(3)],
      [person(5), day(9)],
    ]);
  });

  // SAFETY: mutation check: read no causes from the audit log (every result's run unknown) -> this test and three more of this file failed
  it('a score changed three weeks later by something else is no move: only the result the run caused counts', async () => {
    // Person 6 stood at 50 after @9 and reads 90 today; were that a move, 6 would have moved and the band be "40 to 44".
    const [release] = (await read(meridian)).releases;
    expect(release?.people).toMatchObject({ compared: 6, moved: 5, largestMove: { from: 10, to: 14 } });
  });
});

describe('Scenario: Too few people', () => {
  it('returns "too few" for the workspace with 4 compared people: no count of moves, median or band', async () => {
    expect((await read(gulf)).releases).toEqual([
      {
        from: { promptVersion: V8, model: MODEL },
        to: { promptVersion: V9, model: MODEL },
        firstRunAt: new Date(day(5)),
        people: 'too_few',
      },
    ]);
    expect((await read(gulf)).overrides.map((o) => o.people)).toEqual(['too_few', 'too_few']);
  });
});

describe('Scenario: Overrides are tied to the prompt that wrote the answer', () => {
  it('"@9" counts 1 person-and-job overridden for a changed level and a resolved contradiction, and the interview apart', async () => {
    expect((await read(meridian)).overrides).toEqual([
      { promptVersion: V8, people: { assessed: 8, overridden: 0, interviewChanged: 0 } },
      { promptVersion: V9, people: { assessed: 8, overridden: 1, interviewChanged: 1 } },
    ]);
  });
});

describe('Scenario: Each workspace is read in its own scope', () => {
  // The tables' own row-level security is proven in evidence-mapping.test.ts and assessment.test.ts.
  it("returns a workspace's own runs only, as ids, versions and times", async () => {
    const reads = createMappingRunReads(app);
    expect((await reads.factsFor(meridian, [])).runs).toHaveLength(16);
    const { runs, changes } = await reads.factsFor(gulf, []);
    expect(runs).toHaveLength(8);
    expect(changes).toEqual([]);
    expect(Object.keys(runs[0] ?? {}).toSorted()).toEqual(
      ['candidateId', 'createdAt', 'id', 'jobId', 'model', 'promptVersion', 'rubricVersionId', 'sourceIds'].toSorted(),
    );
  });
});

describe('Scenario: The cost per person assessed (AIV-P2-253)', () => {
  it('counts the people-and-jobs mapped since a time, as a number alone', async () => {
    const reads = createMappingRunReads(app);
    // Eight people, each mapped twice on one job: eight people-and-jobs, however many runs.
    expect(await reads.assessedSince(meridian, new Date(day(1)))).toBe(8);
    expect(await reads.assessedSince(gulf, new Date(day(1)))).toBe(4);
    // Since the release: the same people again. After it: nobody.
    expect(await reads.assessedSince(meridian, new Date(day(5)))).toBe(8);
    expect(await reads.assessedSince(meridian, new Date(day(6)))).toBe(0);
  });
});

describe('Scenario: An erased person is no longer counted', () => {
  it('with their runs and results gone, the release counts one person fewer', async () => {
    // What the erasure of person 0 removes (evidence and assessment erasure.ts), by hand.
    await admin.execute(sql`delete from evidence.comparison where candidate_id = ${person(0)}`);
    await admin.execute(sql`delete from evidence.item where candidate_id = ${person(0)}`);
    await admin.execute(sql`delete from evidence.mapping where candidate_id = ${person(0)}`);
    await admin.execute(sql`delete from assessment.result where candidate_id = ${person(0)}`);
    const { releases, overrides } = await read(meridian);
    // Four moves are left: too few for a median or a band.
    expect(releases[0]?.people).toMatchObject({ compared: 5, moved: 4, up: 2, down: 2, medianMove: null });
    // The audit entries of the level change and of the scores stay, but name an item and results that are gone.
    expect(overrides[1]?.people).toEqual({ assessed: 7, overridden: 0, interviewChanged: 1 });
  });
});
