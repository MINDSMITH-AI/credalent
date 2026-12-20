import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb, DbQueryError, withWorkspace, type Db } from '@credalent/db';
import { salaryAgainstBand, type IntakeContract, type PracticalFactsInput } from '@credalent/intake';
import { createIntake, personErasure, recordCandidateFactsAsSystem } from '@credalent/intake/composition';
import type { JobsContract } from '@credalent/jobs';
import { createJobs } from '@credalent/jobs/composition';
import { ForbiddenError, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P2-163 layer (a) against real PostgreSQL, connected as the non-owner aivera_app role (ADR-004, ADR-005): an
// application's practical facts, wired as apps/web/src/server/intake.ts wires them. Synthetic cast only (personas.md).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const id = (n: number) => `0190d4a2-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const AYESHA = id(0xb1); // creates Meridian Talent: its admin
const ZAID = id(0xb2); // a recruiter in Meridian Talent
const HASSAN = id(0xb3); // hiring owner granted Senior AI Engineer
const RAMI = id(0xb4); // interviewer granted Senior AI Engineer
const NOOR = id(0xb5); // interviewer granted no job
const OMAR = id(0xb6); // creates Gulf Talent Partners
const NOW = new Date('2026-12-20T09:00:00.000Z');

// Sara's answers in the ticket: AED 35,000 to 40,000 a month, not negotiable, notice 30 days, right to work "Yes".
const SARA_FACTS: PracticalFactsInput = {
  salary: { minMinor: 3_500_000, maxMinor: 4_000_000, currency: 'AED' },
  negotiable: false,
  noticeDays: 30,
  rightToWork: 'yes',
  location: 'Dubai',
  canWorkFromJobLocation: true,
  shifts: ['day'],
};
const VALUES = /Dubai|AED|3500000|4000000/;

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let audit: AuditContract;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let intake: IntakeContract;
let w1: string;
let w2: string;
let sae: string;
let sara: { applicationId: string; personId: string };
let maria: { applicationId: string; personId: string };
let karim: { applicationId: string; personId: string };

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);

/** Intake as apps/web wires it, with `record` replaceable to watch or fail the audit write. */
const wire = (record: AuditContract['record'] = (ctx, entry) => audit.record(ctx, entry)) =>
  createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, { record }, () => NOW);

const set = (userId: string, applicationId: string, facts: PracticalFactsInput, via = intake) =>
  as(userId, w1, (ctx) => via.setPracticalFacts(ctx, applicationId, facts));

const factsAudits = async (applicationId: string) =>
  (await audit.listFor(w1, { type: 'application', id: applicationId })).filter(
    (e) => e.action === 'application.facts.updated',
  );
const rows = async () =>
  Number((await admin.execute<{ n: string }>(sql`select count(*) as n from intake.practical_facts`))[0]?.n);
const outboxRows = async () =>
  Number(
    (
      await admin.execute<{ n: string }>(
        sql`select (select count(*) from intake.outbox) + (select count(*) from evidence.outbox) as n`,
      )
    )[0]?.n,
  );
const rawInW1 = (query: ReturnType<typeof sql>) =>
  withWorkspace(app, w1, (tx) => tx.execute(query)).then(
    () => 'ok',
    (error: unknown) => (error instanceof DbQueryError ? error.code : String(error)),
  );

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 2 });
  audit = createAudit(app, () => NOW);
  workspaces = createWorkspaces(app, audit);
  jobs = createJobs(workspaces, audit, () => NOW);
  intake = wire();

  const workspace = (name: string, creatorUserId: string) =>
    workspaces
      .createWorkspace({ name, company: name, hiringFocus: 'AI', synthetic: true, creatorUserId })
      .then((w) => w.id);
  w1 = await workspace('Meridian Talent', AYESHA);
  w2 = await workspace('Gulf Talent Partners', OMAR);
  const job = (userId: string, workspaceId: string, title: string) =>
    as(userId, workspaceId, (ctx) =>
      jobs.createJob(ctx, {
        title,
        jobType: 'ai_llm_engineering',
        hiringOwnerUserId: null,
        description: `${title}, synthetic demo job.`,
        synthetic: true,
      }),
    );
  const created = await job(AYESHA, w1, 'Senior AI Engineer');
  sae = created.id;
  // The Background's band: AED 30,000 to 45,000 a month.
  await as(AYESHA, w1, (ctx) =>
    jobs.updateJobDetails(ctx, sae, {
      title: created.title,
      description: created.description,
      location: created.location,
      facts: { salary: { minMinor: 3_000_000, maxMinor: 4_500_000, currency: 'AED', period: 'month' } },
    }),
  );
  const apply = (userId: string, workspaceId: string, jobId: string, displayName: string, email: string) =>
    as(userId, workspaceId, (ctx) =>
      intake.receiveApplication(ctx, {
        jobId,
        person: { displayName, identifiers: [{ type: 'email', value: email }], synthetic: true },
        source: 'linkedin',
      }),
    );
  sara = await apply(AYESHA, w1, sae, 'Sara Al Qahtani', 'sara.alqahtani@example.com');
  maria = await apply(AYESHA, w1, sae, 'Maria Santos', 'maria.santos@example.com');
  const pm = await job(OMAR, w2, 'Senior Product Manager, Payments');
  karim = await apply(OMAR, w2, pm.id, 'Karim Nasser', 'karim.nasser@example.com');
  await withWorkspace(app, w1, (tx) =>
    tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status) values
      (${w1}, ${ZAID}, 'recruiter', 'active'), (${w1}, ${HASSAN}, 'hiring_owner', 'active'),
      (${w1}, ${RAMI}, 'interviewer', 'active'), (${w1}, ${NOOR}, 'interviewer', 'active')`),
  );
  for (const userId of [HASSAN, RAMI])
    await as(AYESHA, w1, (ctx) => workspaces.grantJobAccess(ctx, { userId, jobId: sae }));
  // Gulf Talent Partners' own facts, for the tenancy scenario.
  await as(OMAR, w2, (ctx) =>
    intake.setPracticalFacts(ctx, karim.applicationId, { ...SARA_FACTS, location: 'Riyadh' }),
  );
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Feature: Practical facts on each application (AIV-P2-163)', () => {
  // SAFETY: mutation check: put `location: facts.location` in application.facts.updated's after -> this test failed (Dubai in the entry)
  // SAFETY: mutation check: dropped the auditFactsUpdated call from setPracticalFacts -> this test failed (no entry)
  it('Scenario: The recruiter records the facts: salary in minor units, who gave each, the field names audited', async () => {
    const outbox = await outboxRows();
    await set(ZAID, sara.applicationId, SARA_FACTS);
    const [row] = await admin.execute(
      sql`select salary_min_minor, salary_max_minor, salary_currency from intake.practical_facts where application_id = ${sara.applicationId}`,
    );
    expect(row).toEqual({ salary_min_minor: 3_500_000, salary_max_minor: 4_000_000, salary_currency: 'AED' });
    const stored = await as(ZAID, w1, (ctx) => intake.getPracticalFacts(ctx, sara.applicationId));
    expect(stored).toMatchObject({ applicationId: sara.applicationId, ...SARA_FACTS });
    expect(stored?.sources.noticeDays).toEqual({ source: 'recruiter', by: ZAID, at: NOW.toISOString() });
    const entries = await factsAudits(sara.applicationId);
    expect(entries.map((e) => [e.actor, e.occurredAt, e.after])).toEqual([
      [
        { type: 'user', id: ZAID },
        NOW,
        {
          jobId: sae,
          source: 'recruiter',
          fields: 'salary,negotiable,noticeDays,rightToWork,location,canWorkFromJobLocation,shifts',
        },
      ],
    ]);
    expect(JSON.stringify(entries)).not.toMatch(VALUES);
    // Scenario: The evidence score does not move: nothing reaches any queue (no assessment, no mapping).
    expect(await outboxRows()).toBe(outbox);
    // Scenario Outline: Salary is shown against the job's band: Sara's reads "Within the band".
    const job = await as(ZAID, w1, (ctx) => jobs.getJob(ctx, sae));
    expect(salaryAgainstBand(stored ?? null, job?.facts?.salary)).toBe('within');
  });

  it('Scenario: Practical facts are set with who gave them: the recruiter’s change names "noticeDays" only', async () => {
    // As the apply page gives it (layer c): Maria's notice period, from the candidate, audited as her.
    const fields = await withWorkspace(app, w1, (tx) =>
      recordCandidateFactsAsSystem(
        tx,
        w1,
        { personId: maria.personId, jobId: sae },
        { ...noFacts(), noticeDays: 60 },
        audit,
        () => NOW,
      ),
    );
    expect(fields).toEqual(['noticeDays']);
    const given = await as(ZAID, w1, (ctx) => intake.getPracticalFacts(ctx, maria.applicationId));
    expect(given?.sources).toEqual({ noticeDays: { source: 'candidate', by: maria.personId, at: NOW.toISOString() } });
    await set(ZAID, maria.applicationId, { ...noFacts(), noticeDays: 30 });
    const stored = await as(ZAID, w1, (ctx) => intake.getPracticalFacts(ctx, maria.applicationId));
    expect(stored?.noticeDays).toBe(30);
    expect(stored?.sources).toEqual({ noticeDays: { source: 'recruiter', by: ZAID, at: NOW.toISOString() } });
    const entries = await factsAudits(maria.applicationId);
    expect(entries.map((e) => [e.actor, e.after])).toEqual([
      [
        { type: 'candidate', id: maria.personId },
        { jobId: sae, source: 'candidate', fields: 'noticeDays' },
      ],
      [
        { type: 'user', id: ZAID },
        { jobId: sae, source: 'recruiter', fields: 'noticeDays' },
      ],
    ]);
    expect(JSON.stringify(entries)).not.toMatch(/\b(?:30|60)\b/);
    // The same facts again change nothing and audit nothing.
    await set(ZAID, maria.applicationId, { ...noFacts(), noticeDays: 30 });
    expect(await factsAudits(maria.applicationId)).toHaveLength(2);
    // Her empty fields never clear what the recruiter recorded: only what she gives is written.
    await withWorkspace(app, w1, (tx) =>
      recordCandidateFactsAsSystem(
        tx,
        w1,
        { personId: maria.personId, jobId: sae },
        { ...noFacts(), location: 'Abu Dhabi' },
        audit,
        () => NOW,
      ),
    );
    const merged = await as(ZAID, w1, (ctx) => intake.getPracticalFacts(ctx, maria.applicationId));
    expect(merged).toMatchObject({ noticeDays: 30, location: 'Abu Dhabi' });
    expect(merged?.sources.noticeDays?.source).toBe('recruiter');
    expect(merged?.sources.location?.source).toBe('candidate');
  });

  // SAFETY: mutation check: passed a fourth `source` argument through setPracticalFacts in place of 'recruiter' -> this test failed (stored "candidate")
  it('a member’s save is always "From the recruiter": the member path cannot claim the candidate gave it', async () => {
    const claim = intake.setPracticalFacts as (...args: unknown[]) => Promise<void>;
    await as(ZAID, w1, (ctx) => claim(ctx, maria.applicationId, { ...noFacts(), noticeDays: 45 }, 'candidate'));
    const stored = await as(ZAID, w1, (ctx) => intake.getPracticalFacts(ctx, maria.applicationId));
    expect(stored?.sources.noticeDays).toEqual({ source: 'recruiter', by: ZAID, at: NOW.toISOString() });
    expect((await factsAudits(maria.applicationId)).at(-1)?.after).toMatchObject({ source: 'recruiter' });
  });

  it('lists the job’s facts for every member who may see the job; an ungranted job is not found', async () => {
    const listed = await as(HASSAN, w1, (ctx) => intake.listPracticalFacts(ctx, sae));
    expect(listed.map((f) => f.applicationId).toSorted()).toEqual([sara.applicationId, maria.applicationId].toSorted());
    expect((await as(RAMI, w1, (ctx) => intake.getPracticalFacts(ctx, sara.applicationId)))?.noticeDays).toBe(30);
    await expect(as(NOOR, w1, (ctx) => intake.listPracticalFacts(ctx, sae))).rejects.toMatchObject({
      code: 'job_not_found',
    });
    await expect(as(NOOR, w1, (ctx) => intake.getPracticalFacts(ctx, sara.applicationId))).rejects.toThrow(
      ForbiddenError,
    );
  });

  it('Scenario Outline: Invalid values are refused, naming the field, and nothing is stored or audited', async () => {
    const before = [await rows(), (await factsAudits(sara.applicationId)).length];
    for (const [facts, message] of [
      [{ salary: { minMinor: 4_500_000, maxMinor: 3_500_000, currency: 'AED' } }, 'applicationFacts.salary.range'],
      [{ salary: { minMinor: 3_500_000, maxMinor: 4_500_000, currency: 'EUR' } }, 'applicationFacts.salary.currency'],
      [{ noticeDays: 200 }, 'applicationFacts.notice.range'],
      [{ rightToWork: 'citizen' }, 'applicationFacts.rightToWork.invalid'],
      [{ location: 'x'.repeat(81) }, 'applicationFacts.location.max'],
    ] as const) {
      const error = await set(ZAID, sara.applicationId, { ...SARA_FACTS, ...facts } as never).catch((e: unknown) => e);
      expect(String(error)).toContain(message);
      expect(String(error)).not.toMatch(/Dubai|4500000|EUR|citizen/);
    }
    expect([await rows(), (await factsAudits(sara.applicationId)).length]).toEqual(before);
  });

  // SAFETY: mutation check: authorised `candidate.view` in place of `candidate.create` in setPracticalFacts -> this test failed (Hassan's facts stored)
  it('Scenario Outline: Only the job’s recruiters and admins write: the hiring owner and interviewers get 403, nothing stored or audited', async () => {
    const before = [await rows(), (await factsAudits(sara.applicationId)).length];
    for (const userId of [HASSAN, RAMI, NOOR])
      await expect(set(userId, sara.applicationId, { ...SARA_FACTS, noticeDays: 0 })).rejects.toThrow(ForbiddenError);
    expect([await rows(), (await factsAudits(sara.applicationId)).length]).toEqual(before);
    expect((await as(AYESHA, w1, (ctx) => intake.getPracticalFacts(ctx, sara.applicationId)))?.noticeDays).toBe(30);
  });

  // SAFETY: mutation check: moved auditFactsUpdated before store.save in setPracticalFacts -> this test failed (no row when audited)
  it('the audit entry is the last write, in the same transaction: a failed audit stores nothing', async () => {
    const seen: number[] = [];
    const failing = wire(async (ctx) => {
      const [n] = await ctx.tx.execute<{ n: number }>(
        sql`select count(*)::int as n from intake.practical_facts where location = 'Abu Dhabi'`,
      );
      seen.push(n?.n ?? 0);
      throw new Error('audit unavailable');
    });
    await expect(set(ZAID, sara.applicationId, { ...SARA_FACTS, location: 'Abu Dhabi' }, failing)).rejects.toThrow(
      'audit unavailable',
    );
    expect(seen).toEqual([1]);
    expect(await admin.execute(sql`select 1 from intake.practical_facts where location = 'Abu Dhabi'`)).toHaveLength(0);
  });

  // SAFETY: mutation check: dropped practical_facts_salary_check and practical_facts_shifts_check in 0020 -> this test failed ('ok')
  // SAFETY: mutation check: removed the REVOKE DELETE in 0021 -> this test failed ('ok')
  it('the database refuses each invalid row written directly, and the app role may not delete one', async () => {
    const update = (change: ReturnType<typeof sql>) =>
      rawInW1(sql`update intake.practical_facts set ${change} where application_id = ${sara.applicationId}`);
    expect(await update(sql`notice_days = 200`)).toBe('23514');
    expect(await update(sql`salary_min_minor = 4500000, salary_max_minor = 3500000`)).toBe('23514');
    expect(await update(sql`salary_currency = 'EUR'`)).toBe('23514');
    expect(await update(sql`salary_currency = null`)).toBe('23514');
    expect(await update(sql`right_to_work = 'citizen'`)).toBe('23514');
    expect(await update(sql`location = ${'x'.repeat(81)}`)).toBe('23514');
    expect(await update(sql`location = ' Dubai'`)).toBe('23514');
    expect(await update(sql`shifts = array['split']`)).toBe('23514');
    expect(await update(sql`sources = '[]'::jsonb`)).toBe('23514');
    expect(await update(sql`shifts = array['day', 'night']`)).toBe('ok');
    // Another application id, or another workspace's application: the foreign key refuses it.
    expect(
      await rawInW1(
        sql`insert into intake.practical_facts (workspace_id, application_id) values (${w1}, ${karim.applicationId})`,
      ),
    ).toBe('23503');
    expect(await rawInW1(sql`delete from intake.practical_facts where application_id = ${sara.applicationId}`)).toBe(
      '42501',
    );
    const [forced] = await admin.execute<{ forced: boolean }>(
      sql`select relforcerowsecurity as forced from pg_class where oid = 'intake.practical_facts'::regclass`,
    );
    expect(forced?.forced).toBe(true);
  });

  // SAFETY: mutation check: CREATE POLICY leak ON intake.practical_facts USING (true) in 0021 -> this test failed (Gulf Talent Partners' row read in W1)
  // SAFETY: mutation check: DISABLE ROW LEVEL SECURITY on intake.practical_facts in 0021 -> this test failed
  it('Scenario: Two-layer tenancy holds: with no workspace filter, RLS returns no row of Gulf Talent Partners', async () => {
    const inW1 = await withWorkspace(app, w1, (tx) =>
      tx.execute<{ workspace_id: string }>(sql`select workspace_id from intake.practical_facts`),
    );
    expect(inW1.length).toBeGreaterThan(0);
    expect(new Set(inW1.map((r) => r.workspace_id))).toEqual(new Set([w1]));
    expect(await app.execute(sql`select 1 from intake.practical_facts`)).toHaveLength(0);
    // Through the module, W1 can neither read nor write W2's application.
    await expect(as(AYESHA, w1, (ctx) => intake.getPracticalFacts(ctx, karim.applicationId))).rejects.toMatchObject({
      code: 'application_not_found',
    });
    await expect(set(AYESHA, karim.applicationId, SARA_FACTS)).rejects.toMatchObject({ code: 'application_not_found' });
  });

  // SAFETY: mutation check: dropped ON DELETE cascade from practical_facts_application_fk in 0020 -> this test failed (23503)
  it('the facts go with their application: the person’s erasure and the demo reset delete them', async () => {
    await withWorkspace(app, w1, (tx) => personErasure.erase(tx, w1, maria.personId));
    expect(
      await admin.execute(sql`select 1 from intake.practical_facts where application_id = ${maria.applicationId}`),
    ).toHaveLength(0);
    await as(AYESHA, w1, (ctx) => intake.purgeSyntheticApplications(ctx));
    const left = await admin.execute<{ workspace_id: string }>(sql`select workspace_id from intake.practical_facts`);
    expect(new Set(left.map((r) => r.workspace_id))).toEqual(new Set([w2]));
  });
});

function noFacts(): PracticalFactsInput {
  return {
    salary: null,
    negotiable: null,
    noticeDays: null,
    rightToWork: null,
    location: null,
    canWorkFromJobLocation: null,
    shifts: [],
  };
}
