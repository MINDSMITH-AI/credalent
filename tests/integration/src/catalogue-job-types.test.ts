import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import { createDb, type Db } from '@credalent/db';
import {
  CatalogueError,
  jobTypeLabel,
  offeredJobTypes,
  type CatalogueEditor,
  type DraftJobTypeInput,
} from '@credalent/jobs';
import { createCatalogueEditor, createCatalogueReads } from '@credalent/jobs/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

// AIV-P2-047: adding, editing and retiring job types in a catalogue draft (ADR-013 points 5, 6, 11), through the jobs
// contract as server/operator.ts calls it, on real PostgreSQL. Synthetic operators and catalogue text only.

const repo = join(import.meta.dirname, '..', '..', '..');
const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(repo, 'packages', 'db', 'src', 'cli.ts');

const PIA = '0190d4a2-0000-7000-8000-00000000a001';
const THEO = '0190d4a2-0000-7000-8000-00000000a002';
const NOW = new Date('2026-11-21T09:00:00.000Z');

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let audit: AuditContract;
let editor: CatalogueEditor;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

const revision = async () => (await editor.getEditor()).draft?.revision ?? -1;
const draftKeys = async () => (await editor.getEditor()).draft?.jobTypes.map((t) => t.key) ?? [];
const draftJobType = async (key: string) => (await editor.getEditor()).draft?.jobTypes.find((t) => t.key === key);
const lastEntry = async () => (await audit.listPlatformEntries({})).entries[0];
/** The CatalogueError code a call was refused with, "invalid" for a schema refusal, or "saved". */
const outcome = (promise: Promise<unknown>) =>
  promise.then(
    () => 'saved',
    (error: unknown) =>
      error instanceof CatalogueError ? error.code : error instanceof ZodError ? 'invalid' : Promise.reject(error),
  );
const security = async (patch: Partial<DraftJobTypeInput> = {}): Promise<DraftJobTypeInput> => ({
  version: 8,
  revision: await revision(),
  adding: true,
  key: 'application_security',
  label: 'Application security',
  evidence: 'Threat models, security reviews, fixed vulnerabilities',
  // Platform competencies migration 0047 publishes (AIV-P1-683). The draft is version 8: version 6 (0049, AIV-P1-720)
  // adds the base catalogue, 7 (0053, AIV-P1-691) the fallback job type.
  competencies: [
    { competency: 'system_design_in_production', weightPercent: 30, levelNeeded: 4, type: 'mandatory' },
    { competency: 'code_quality_and_testing', weightPercent: 30, levelNeeded: 4, type: 'mandatory' },
    { competency: 'incident_response', weightPercent: 20, levelNeeded: 3, type: 'desirable' },
    { competency: 'observability', weightPercent: 20, levelNeeded: 3, type: 'desirable' },
  ],
  position: 2,
  ...patch,
});

const required = (competency: string, weightPercent: number) =>
  ({ competency, weightPercent, levelNeeded: 3, type: 'mandatory' }) as const;

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 2 });
  audit = createAudit(app, () => NOW);
  editor = createCatalogueEditor(app, audit, () => NOW);
  await editor.openDraft(PIA);
});

afterAll(async () => {
  await Promise.all([app?.$client.end(), admin?.$client.end()]);
  await container?.stop();
});

describe('Feature: Edit job types in a catalogue draft', () => {
  it('Scenario: Adding a job type: new in the draft at the position chosen; recruiters still read the published 35', async () => {
    await editor.saveDraftJobType(PIA, await security());
    const keys = await draftKeys();
    expect(keys.slice(0, 4)).toEqual([
      'software_engineering',
      'qa_test_automation',
      'application_security',
      'ai_llm_engineering',
    ]);
    expect(await draftJobType('application_security')).toEqual({
      key: 'application_security',
      label: { en: 'Application security' },
      evidence: { en: 'Threat models, security reviews, fixed vulnerabilities' },
      // The defaults' names, in order (AIV-P1-683).
      starterCompetencies: [
        'System design in production',
        'Code quality and testing',
        'Incident response',
        'Observability',
      ],
      defaults: (await security()).competencies,
      codeAnchors: {},
      state: 'published',
      // Not in a family until an operator places it (AIV-P1-556).
      family: null,
    });
    // Not in any pack until the competency form adds it (AIV-P2-045).
    const { draft } = await editor.getEditor();
    expect(draft?.packs.some((p) => p.competencies.some((c) => c.appliesTo.includes('application_security')))).toBe(
      false,
    );
    const published = await createCatalogueReads(app).getPublishedCatalogue();
    expect(offeredJobTypes(published)).toHaveLength(35);
    expect(await lastEntry()).toMatchObject({
      action: 'catalogue.entry_added',
      actorId: PIA,
      after: { catalogueVersion: 8, revision: 1, entry: 'jobType', jobTypeKey: 'application_security' },
    });
  });

  // Fairness is checked when a platform competency is saved (catalogue-competencies.test.ts); defaults only name them.
  it('Scenario Outline: Keys are checked; defaults name offered competencies once, with weights totalling 100', async () => {
    const before = await revision();
    expect(await outcome(editor.saveDraftJobType(PIA, await security({ key: 'software_engineering' })))).toBe(
      'key_taken',
    );
    expect(await outcome(editor.saveDraftJobType(PIA, await security()))).toBe('key_taken');
    expect(await outcome(editor.saveDraftJobType(PIA, await security({ key: 'Security Engineering' })))).toBe(
      'invalid',
    );
    expect(
      await outcome(editor.saveDraftJobType(PIA, await security({ key: 'cloud_security', competencies: [] }))),
    ).toBe('invalid');
    const cases: [DraftJobTypeInput['competencies'], string][] = [
      [[required('incident_response', 50), required('observability', 40)], 'weights_total'],
      [[required('incident_response', 50), required('incident_response', 50)], 'link_twice'],
      [[required('incident_response', 50), required('threat_modelling', 50)], 'link_target'],
    ];
    for (const [competencies, code] of cases)
      expect(await outcome(editor.saveDraftJobType(PIA, await security({ key: 'cloud_security', competencies })))).toBe(
        code,
      );
    expect(await revision()).toBe(before);
    expect(await draftJobType('cloud_security')).toBeUndefined();
  });

  // SAFETY: mutation check: made jobTypeKeyUsed return false (dropped the all-versions check) -> this test failed
  it('a key is never reused: every version counts, even one whose row the draft lost', async () => {
    // A draft row lost outside the editor: versions 5 and 6 still hold the key, so adding it again is refused.
    await admin.execute(
      sql`delete from jobs.catalogue_job_type_competency where version = 8 and job_type_key = 'sales'`,
    );
    await admin.execute(sql`delete from jobs.catalogue_job_type where version = 8 and key = 'sales'`);
    expect(
      await outcome(editor.saveDraftJobType(PIA, await security({ key: 'sales', label: 'Sales again', position: 0 }))),
    ).toBe('key_taken');
    expect(await draftJobType('sales')).toBeUndefined();
  });

  it('editing changes the label, evidence, defaults and place, never the key', async () => {
    const competencies: DraftJobTypeInput['competencies'] = [
      { competency: 'observability', weightPercent: 60, levelNeeded: 4, type: 'mandatory' },
      { competency: 'incident_response', weightPercent: 40, levelNeeded: 2, type: 'desirable' },
    ];
    await editor.saveDraftJobType(THEO, await security({ adding: false, label: 'AppSec', competencies, position: 0 }));
    expect((await draftKeys())[0]).toBe('application_security');
    expect(await draftJobType('application_security')).toMatchObject({
      label: { en: 'AppSec' },
      starterCompetencies: ['Observability', 'Incident response'],
      defaults: competencies,
    });
    expect(await lastEntry()).toMatchObject({ action: 'catalogue.entry_edited', actorId: THEO });
    expect(await outcome(editor.saveDraftJobType(PIA, await security({ adding: false, key: 'no_such_type' })))).toBe(
      'not_found',
    );
  });

  it('Scenario: A published job type is retired, never deleted, and still shows its label after publish', async () => {
    expect(
      await editor.retireDraftEntry(PIA, {
        version: 8,
        revision: await revision(),
        entry: 'jobType',
        jobTypeKey: 'technical_writing_support',
      }),
    ).toBe('retired');
    expect(await draftJobType('technical_writing_support')).toMatchObject({ state: 'archived' });
    expect(await lastEntry()).toMatchObject({
      action: 'catalogue.entry_retired',
      after: { entry: 'jobType', jobTypeKey: 'technical_writing_support' },
    });
    expect(
      await outcome(
        editor.saveDraftJobType(
          PIA,
          await security({ adding: false, key: 'technical_writing_support', label: 'Writing', position: 0 }),
        ),
      ),
    ).toBe('entry_retired');
    expect(
      await outcome(
        editor.retireDraftEntry(PIA, {
          version: 8,
          revision: await revision(),
          entry: 'jobType',
          jobTypeKey: 'technical_writing_support',
        }),
      ),
    ).toBe('entry_retired');
  });

  // SAFETY: mutation check: dropped the edited entry's kept job types from assertCompetencyFits -> this test failed
  it('a competency that applies to a retired job type can still be edited; a new one cannot apply to it', async () => {
    const pack = (await editor.getEditor()).draft?.packs.find((p) => p.key === 'payments_fintech');
    const disputes = pack?.competencies.find((c) => c.name === 'Disputes and chargebacks');
    if (!disputes) throw new Error('version 1 has "Disputes and chargebacks"');
    expect(disputes.appliesTo).toContain('technical_writing_support');
    const { position, name, meaning, evidence, levels, indicators, negativeIndicators, appliesTo, core } = disputes;
    const edit = async (patch: { position: number | null; name: string }) =>
      editor.saveDraftCompetency(PIA, {
        version: 8,
        revision: await revision(),
        packKey: 'payments_fintech',
        meaning: `${meaning} Edited.`,
        evidence,
        levels: { 2: 'Works alone', 4: 'Leads the hard cases', ...levels },
        indicators: [...indicators],
        negativeIndicators: [...negativeIndicators],
        appliesTo: [...appliesTo],
        core: [...core],
        levelNeeded: 3,
        ...patch,
      });
    expect(await outcome(edit({ position, name }))).toBe('saved');
    expect(await outcome(edit({ position: null, name: 'Chargeback analytics' }))).toBe('job_type');
  });

  it('a new job type is removed; not while a pack competency applies to it', async () => {
    const opened = await revision();
    await editor.saveDraftCompetency(PIA, {
      version: 8,
      revision: opened,
      packKey: 'payments_fintech',
      position: null,
      name: 'Payment fraud detection',
      meaning: 'Finds and stops fraudulent payments.',
      evidence: 'Fraud rules with tests; incident reviews',
      levels: {
        1: 'Has tuned a fraud rule',
        2: 'Works alone with guidance',
        3: 'Owns a fraud service',
        4: 'Leads the hard cases',
        5: 'Designs fraud platforms',
      },
      indicators: [],
      negativeIndicators: [],
      appliesTo: ['application_security'],
      core: [],
      levelNeeded: 3,
    });
    const retire = async () =>
      editor.retireDraftEntry(PIA, {
        version: 8,
        revision: await revision(),
        entry: 'jobType',
        jobTypeKey: 'application_security',
      });
    expect(await outcome(retire())).toBe('job_type_in_use');
    const payments = (await editor.getEditor()).draft?.packs.find((p) => p.key === 'payments_fintech');
    const fraud = payments?.competencies.find((c) => c.name === 'Payment fraud detection');
    await editor.retireDraftEntry(PIA, {
      version: 8,
      revision: await revision(),
      entry: 'competency',
      packKey: 'payments_fintech',
      position: fraud?.position ?? -1,
    });
    expect(await retire()).toBe('removed');
    expect(await draftJobType('application_security')).toBeUndefined();
    expect(await lastEntry()).toMatchObject({
      action: 'catalogue.entry_removed',
      after: { entry: 'jobType', jobTypeKey: 'application_security' },
    });
  });

  it('the audit write is last in its transaction: when it fails, the job type is not saved', async () => {
    const failing = createCatalogueEditor(app, { recordPlatform: async () => Promise.reject(new Error('audit down')) });
    const before = await revision();
    await expect(failing.saveDraftJobType(PIA, await security({ key: 'game_design' }))).rejects.toThrow('audit down');
    expect(await draftJobType('game_design')).toBeUndefined();
    expect(await revision()).toBe(before);
  });

  it('after publish, the retired key still resolves to its label and is no longer offered', async () => {
    // Publish is AIV-P2-049: stand in for it by marking the draft published.
    await admin.execute(sql`update jobs.catalogue_version set status = 'published', published_by = ${PIA},
      published_at = ${NOW.toISOString()}, reason = 'Retire technical writing for the test' where version = 8`);
    const published = await createCatalogueReads(app).getPublishedCatalogue();
    expect(published.version).toBe(8);
    expect(jobTypeLabel(published, 'technical_writing_support')).toBe('Technical writing and support');
    expect(offeredJobTypes(published).map((t) => t.key)).not.toContain('technical_writing_support');
  });
});
