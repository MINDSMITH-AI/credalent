import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import { createDb, type Db } from '@credalent/db';
import {
  indexableJobs,
  JobError,
  offeredToSearch,
  type Competency,
  type JobsContract,
  type ListingAppeals,
  type ListingFlag,
  type ListingModeration,
  type PublicJobsContract,
} from '@credalent/jobs';
import {
  createJobs,
  createListingAppeals,
  createListingModeration,
  createPublicJobs,
} from '@credalent/jobs/composition';
import type { WorkspaceContext, WorkspacesContract } from '@credalent/workspaces';
import { clientsAsSystem, createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

// AIV-P5-026 (#530) against real PostgreSQL: the moderation queue over published listings, read per workspace as the
// app role, and the operator's decisions through the jobs contract with both audit entries in the same transaction.
// Synthetic: Sample Logistics LLC (the ticket's), Pia Platform the operator. The scenarios build on each other in order.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const SAM = '0190d4a2-0000-7000-8000-0000000005c1'; // admin of Sample Logistics LLC
const PIA = '0190d4a2-0000-7000-8000-00000000a001'; // the operator
const THEO = '0190d4a2-0000-7000-8000-00000000a002'; // the other operator
const NOW = new Date('2026-12-11T09:00:00.000Z');
let now = NOW;

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let audit: AuditContract;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let publicJobs: PublicJobsContract;
let moderation: ListingModeration;
let appeals: ListingAppeals;
let sample: string;
const ids: Record<'warehouse' | 'fee' | 'payments', string> = { warehouse: '', fee: '', payments: '' };

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(fn: (ctx: WorkspaceContext) => Promise<T>) => workspaces.withWorkspace({ userId: SAM }, sample, fn);
const competencies: Competency[] = [
  {
    name: 'Shift planning',
    evidenceExpected: 'A rota they ran',
    weightPercent: 100,
    levelNeeded: 3,
    type: 'mandatory',
    origin: 'from_description',
  },
];

async function published(title: string, description: string) {
  const { id } = await as((ctx) =>
    jobs.createJob(ctx, { title, jobType: 'ai_llm_engineering', description, synthetic: true }),
  );
  const version = await as((ctx) => jobs.saveRubric(ctx, id, { successStatement: 'Runs.', competencies }));
  await as((ctx) => jobs.submitRubric(ctx, version.id));
  await as((ctx) => jobs.approveRubric(ctx, version.id, 'Synthetic: approved for the test.'));
  await as((ctx) => jobs.publishJob(ctx, id, { publicDescriptor: 'A logistics company in Jebel Ali' }));
  return id;
}

const publicJob = async (jobId: string) => {
  const [row] = await admin.execute<{ slug: string }>(sql`select slug from jobs.public_job where job_id = ${jobId}`);
  return publicJobs.findPublicJob(row?.slug ?? '');
};
const PAY = [{ rule: 'pay' }] as ListingFlag[];
const PHOTO_AGE = [{ rule: 'photo' }, { rule: 'age', limit: 30 }] as ListingFlag[];
/** A decision on `jobId` by Pia, with the flags her card showed. */
const on = (jobId: string, shown: ListingFlag[]) => ({ operatorId: PIA, workspaceId: sample, jobId, shown });
const queue = async () => (await moderation.listFlagged(sample)).map(({ title, flags }) => ({ title, flags }));
const isPublished = async (jobId: string) => (await as((ctx) => jobs.getJob(ctx, jobId)))?.published;
const platformEntries = (jobId: string) =>
  admin.execute<{ action: string; actor_id: string; note: string | null; after: unknown }>(
    sql`select action, actor_id, note, after from audit.platform_entry where subject_id = ${jobId}`,
  );

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 2 });
  audit = createAudit(app, () => now);
  workspaces = createWorkspaces(app, audit);
  jobs = createJobs(workspaces, audit, () => now);
  publicJobs = createPublicJobs(app);
  moderation = createListingModeration(app, audit, () => now, clientsAsSystem);
  appeals = createListingAppeals(workspaces, audit, () => now);
  sample = (
    await workspaces.createWorkspace({
      name: 'Sample Logistics LLC',
      company: 'Sample Logistics LLC',
      hiringFocus: 'Logistics',
      synthetic: true,
      creatorUserId: SAM,
    })
  ).id;
  ids.warehouse = await published('Warehouse Supervisor', 'Send your CV with a recent photo. Age limit of 30.');
  ids.fee = await published('Logistics Coordinator', 'Applicants pay a AED 200 processing fee before the interview.');
  ids.payments = await published('Senior Product Manager, Payments', 'Own the payments roadmap.');
}, 180_000);

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Feature: Moderation queue', () => {
  it('Scenario: A listing that asks for a photo and an age limit, and the payment outline', async () => {
    expect(await queue()).toEqual([
      { title: 'Warehouse Supervisor', flags: [{ rule: 'photo' }, { rule: 'age', limit: 30 }] },
      { title: 'Logistics Coordinator', flags: [{ rule: 'pay' }] },
    ]);
    // Each with its job's creator, the owner who is told the decision.
    expect((await moderation.listFlagged(sample)).map((l) => l.ownerUserId)).toEqual([SAM, SAM]);
  });

  // SAFETY: mutation check: listFlagged unlisted every flagged listing as it read the queue -> this test failed
  it('Scenario: Nothing is removed automatically: a flagged listing stays published until a person decides', async () => {
    await queue();
    for (const jobId of [ids.warehouse, ids.fee]) {
      expect(await isPublished(jobId)).toBe(true);
      expect((await publicJob(jobId))?.open).toBe(true);
    }
    expect((await publicJobs.listPublicJobs()).map((j) => j.title).toSorted()).toEqual([
      'Logistics Coordinator',
      'Senior Product Manager, Payments',
      'Warehouse Supervisor',
    ]);
  });

  it('#189: a payment-flagged listing stays out of search until "No problem"; a later edit holds it again', async () => {
    const held = await publicJob(ids.fee);
    if (!held?.open) throw new Error('expected an open listing');
    expect(offeredToSearch(held.job, new Date())).toBe(false);
    expect(indexableJobs(await publicJobs.listPublicJobs(), false).map((j) => j.title)).not.toContain(
      'Logistics Coordinator',
    );

    await moderation.decideListing({ ...on(ids.fee, PAY), decision: 'no_problem' });
    const cleared = await publicJob(ids.fee);
    if (!cleared?.open) throw new Error('expected an open listing');
    expect(offeredToSearch(cleared.job, new Date())).toBe(true);
    expect(indexableJobs(await publicJobs.listPublicJobs(), false).map((j) => j.title)).toContain(
      'Logistics Coordinator',
    );
    expect((await queue()).map((l) => l.title)).toEqual(['Warehouse Supervisor']);
    const [entry] = await platformEntries(ids.fee);
    expect(entry).toMatchObject({ action: 'listing.moderated', actor_id: PIA, note: null });

    // Publishing again writes the listing: it waits for a person, and stays out of search, again.
    await as((ctx) => jobs.publishJob(ctx, ids.fee, { publicDescriptor: 'A logistics company in Jebel Ali' }));
    const rewritten = await publicJob(ids.fee);
    expect(rewritten?.open && offeredToSearch(rewritten.job, new Date())).toBe(false);
    expect((await queue()).map((l) => l.title)).toEqual(['Warehouse Supervisor', 'Logistics Coordinator']);
  });

  it('Scenario: Ask for a fix: the email runs in the decision, the listing stays published, both logs record it', async () => {
    const email = vi.fn(async (_tx: unknown) => {});
    await moderation.decideListing(
      {
        ...on(ids.warehouse, PHOTO_AGE),
        decision: 'fix_asked',
        message: 'Please take out the photo request and the age limit.',
        reason: 'Neither is evidence of ability to do the job.',
      },
      email,
    );
    expect(email).toHaveBeenCalledOnce();
    expect(await isPublished(ids.warehouse)).toBe(true);
    expect((await publicJob(ids.warehouse))?.open).toBe(true);
    expect((await queue()).map((l) => l.title)).toEqual(['Logistics Coordinator']);
    const [workspaceEntry] = await audit
      .listFor(sample, { type: 'job', id: ids.warehouse })
      .then((all) => all.filter((e) => e.action === 'listing.moderated'));
    expect(workspaceEntry).toMatchObject({
      actor: { type: 'operator', id: PIA },
      note: 'Neither is evidence of ability to do the job.',
      after: { decision: 'fix_asked', published: true },
    });
    const [platform] = await platformEntries(ids.warehouse);
    expect(platform).toMatchObject({
      actor_id: PIA,
      note: 'Neither is evidence of ability to do the job.',
      after: { decision: 'fix_asked', published: true, workspaceId: sample },
    });
  });

  it('a decided or unknown listing is refused, and a failed email rolls the whole decision back', async () => {
    const remove = {
      operatorId: PIA,
      workspaceId: sample,
      shown: PAY,
      decision: 'removed',
      message: 'Please change it.',
      reason: 'Asks applicants to pay.',
    } as const;
    await expect(moderation.decideListing({ ...remove, jobId: ids.warehouse })).rejects.toThrow(JobError);
    await expect(moderation.decideListing({ ...remove, jobId: ids.payments })).rejects.toThrow(JobError);
    await expect(
      moderation.decideListing({ ...remove, jobId: ids.fee }, async () => {
        throw new Error('queue down');
      }),
    ).rejects.toThrow('queue down');
    expect(await isPublished(ids.fee)).toBe(true);
    expect((await platformEntries(ids.fee)).length).toBe(1);
  });

  // SAFETY: mutation check: decideListing ignored the flags shown -> this test failed (the fee listing was cleared)
  it('a stale page: "No problem" given to a photo request never clears a listing edited since to ask for a fee', async () => {
    const edited = await published('Forklift Driver', 'Send your CV with a recent photo.');
    expect((await moderation.listFlagged(sample)).find((l) => l.jobId === edited)?.flags).toEqual([{ rule: 'photo' }]);
    await as((ctx) =>
      jobs.updateJobDetails(ctx, edited, {
        title: 'Forklift Driver',
        description: 'Send your CV with a recent photo. Applicants pay a AED 200 processing fee.',
        location: null,
      }),
    );
    await expect(
      moderation.decideListing({ ...on(edited, [{ rule: 'photo' }]), decision: 'no_problem' }),
    ).rejects.toThrow(JobError);
    const held = await publicJob(edited);
    expect(held?.open && offeredToSearch(held.job, new Date())).toBe(false);
    await as((ctx) => jobs.unpublishJob(ctx, edited));
  });

  it('Scenario: Reason required: "Remove" with a blank reason is refused and nothing changes', async () => {
    await expect(
      moderation.decideListing({
        ...on(ids.fee, PAY),
        decision: 'removed',
        message: 'Please change it.',
        reason: ' ',
      }),
    ).rejects.toThrow();
    expect(await isPublished(ids.fee)).toBe(true);
  });

  it('Scenario: Remove unpublishes, it never deletes: applications and candidates unchanged, both logs record it', async () => {
    // A candidate who applied, written as the superuser: the decision must leave both rows exactly as they are.
    const person = '0190d4a2-0000-7000-8000-0000000005d1';
    await admin.execute(sql`insert into candidates.person (id, workspace_id, display_name, emails, phones, synthetic, created_at)
      values (${person}, ${sample}, 'Synthetic Applicant', array['applicant@example.com'], array[]::text[], true, ${NOW.toISOString()})`);
    await admin.execute(sql`insert into intake.application (id, workspace_id, person_id, job_id, stage, received_at)
      values ('0190d4a2-0000-7000-8000-0000000005e1', ${sample}, ${person}, ${ids.fee}, 'new', ${NOW.toISOString()})`);
    const rows = () =>
      admin.execute(sql`select p.id, p.display_name, a.stage, a.job_id from candidates.person p
        join intake.application a on a.person_id = p.id where p.id = ${person}`);
    const before = await rows();

    await moderation.decideListing({
      ...on(ids.fee, PAY),
      decision: 'removed',
      message: 'Please take out the fee before publishing again.',
      reason: 'Asks applicants to pay. A job must cost them nothing.',
    });
    expect(await isPublished(ids.fee)).toBe(false);
    expect(await publicJob(ids.fee)).toEqual({ open: false });
    expect(await rows()).toEqual(before);
    // The job and its listing row are kept: unpublished, not deleted.
    const [kept] = await admin.execute<{ n: number }>(
      sql`select count(*)::int as n from jobs.job j join jobs.public_job p on p.job_id = j.id where j.id = ${ids.fee}`,
    );
    expect(kept?.n).toBe(1);
    const [unlisted] = await admin.execute<{ n: number }>(
      sql`select count(*)::int as n from jobs.outbox where type = 'JobUnpublished.v1' and payload->>'jobId' = ${ids.fee}`,
    );
    expect(unlisted?.n).toBe(1);
    const entries = await audit.listFor(sample, { type: 'job', id: ids.fee });
    expect(entries.at(-1)).toMatchObject({
      action: 'listing.moderated',
      actor: { type: 'operator', id: PIA },
      after: { decision: 'removed', published: false },
    });
    expect((await platformEntries(ids.fee)).map((e) => e.after)).toContainEqual({
      decision: 'removed',
      published: false,
      workspaceId: sample,
    });
    expect(await queue()).toEqual([]);
  });
});

const DAY = 86_400_000;
const AGE = 'Age limit of 30.';
const EXPLAINED = 'The age limit was removed on 20 Nov';
const inDays = (days: number) => (now = new Date(NOW.getTime() + days * DAY));
const rowOf = async (jobId: string) =>
  (
    await admin.execute<{ open: boolean; listed: boolean; moderation: string | null; appealed_at: string | null }>(
      sql`select open, listed, moderation, appealed_at from jobs.public_job where job_id = ${jobId}`,
    )
  )[0];
const edit = (jobId: string, title: string, description: string) =>
  as((ctx) => jobs.updateJobDetails(ctx, jobId, { title, description, location: null }));

/** Pia's decision on the listing as it is flagged; the id the owner's email links to. */
async function decide(jobId: string, decision: 'removed' | 'fix_asked' = 'removed') {
  const shown = (await moderation.listFlagged(sample)).find((l) => l.jobId === jobId)?.flags ?? [];
  let id = '';
  await moderation.decideListing(
    { ...on(jobId, shown), decision, message: 'Please fix it.', reason: 'States an age limit of 30' },
    async (_tx, decisionId) => void (id = decisionId),
  );
  return id;
}
const appeal = (jobId: string, decisionId: string) =>
  as((ctx) => appeals.appeal(ctx, { jobId, decisionId, explanation: EXPLAINED }));
const waiting = async (decisionId: string) =>
  (await moderation.listAppeals(sample)).find((a) => a.decisionId === decisionId);
async function answer(
  jobId: string,
  decisionId: string,
  outcome: 'accepted' | 'kept',
  o: { operatorId?: string; onlyOperator?: boolean; shown?: ListingFlag[] } = {},
) {
  const told = vi.fn(async (_tx: unknown, _now: { published: boolean }) => {});
  await moderation.decideAppeal(
    {
      operatorId: THEO,
      onlyOperator: false,
      shown: (await waiting(decisionId))?.flags ?? [],
      ...o,
      workspaceId: sample,
      jobId,
      decisionId,
      outcome,
      reason: 'Age limit removed',
    },
    told,
  );
  return told.mock.calls[0]?.[1];
}

// AIV-P5-062 (#1372): the owner's appeal. Each scenario publishes and removes its own listing.
describe('Feature: Appeal a moderation decision', () => {
  afterEach(() => {
    now = NOW;
  });

  // SAFETY: mutation check: appeal() put the listing back at once -> this test failed
  it('Scenario: The owner appeals: it waits in the queue and the bell, and the listing stays removed', async () => {
    const jobId = await published('Night Supervisor', AGE);
    const decisionId = await decide(jobId);
    await edit(jobId, 'Night Supervisor', 'Runs the night shift.');
    inDays(2);
    await appeal(jobId, decisionId);
    expect(await waiting(decisionId)).toMatchObject({
      title: 'Night Supervisor',
      decision: 'removed',
      reason: 'States an age limit of 30',
      explanation: EXPLAINED,
      decidedBy: PIA,
      appealedBy: SAM,
      flags: [],
    });
    expect(await moderation.flaggedEverywhere()).toContainEqual({ workspaceId: sample, postedAt: now });
    expect(await isPublished(jobId)).toBe(false);
    expect(await rowOf(jobId)).toMatchObject({ open: false, moderation: 'removed' });
    const entry = (await audit.listFor(sample, { type: 'job', id: jobId })).at(-1);
    expect(entry).toMatchObject({ action: 'moderation.appealed', actor: { type: 'user', id: SAM } });
    expect((await platformEntries(jobId)).at(-1)).toMatchObject({ action: 'moderation.appealed', actor_id: SAM });
    // The owner's words stay in their own row, never in the append-only logs.
    expect(JSON.stringify([entry, await platformEntries(jobId)])).not.toContain(EXPLAINED);

    // SAFETY: mutation check: decideAppeal ignored who made the first decision -> this test failed
    await expect(answer(jobId, decisionId, 'accepted', { operatorId: PIA })).rejects.toThrow('Another operator');

    // Scenario: A person decides the appeal and the owner is told.
    inDays(3);
    expect(await answer(jobId, decisionId, 'accepted')).toEqual({ published: true });
    expect((await publicJob(jobId))?.open).toBe(true);
    expect(await rowOf(jobId)).toMatchObject({ open: true, listed: true, moderation: 'no_problem', appealed_at: null });
    expect(await waiting(decisionId)).toBeUndefined();
    expect((await audit.listFor(sample, { type: 'job', id: jobId })).at(-1)).toMatchObject({
      action: 'moderation.appeal_decided',
      actor: { type: 'operator', id: THEO },
      note: 'Age limit removed',
      after: { decision: 'accepted', published: true },
    });
    expect((await platformEntries(jobId)).at(-1)).toMatchObject({
      action: 'moderation.appeal_decided',
      actor_id: THEO,
      note: 'Age limit removed',
    });
    expect(await as((ctx) => appeals.get(ctx, jobId, decisionId))).toMatchObject({
      outcome: 'accepted',
      outcomeReason: 'Age limit removed',
    });
    await expect(answer(jobId, decisionId, 'kept')).rejects.toThrow(JobError);
  });

  // SAFETY: mutation check: removed assertAppealable from appeal() -> this test failed
  it('Scenario Outline: a second appeal and one 31 days later are refused and not recorded', async () => {
    const jobId = await published('Yard Supervisor', AGE);
    const decisionId = await decide(jobId);
    inDays(31);
    await expect(appeal(jobId, decisionId)).rejects.toThrow('The time to appeal this decision has passed.');
    expect(await waiting(decisionId)).toBeUndefined();
    inDays(30);
    await appeal(jobId, decisionId);
    await expect(appeal(jobId, decisionId)).rejects.toThrow('This decision has already been appealed.');
    // Kept: nothing changes, and the only operator decides their own.
    expect(await answer(jobId, decisionId, 'kept', { operatorId: PIA, onlyOperator: true })).toEqual({
      published: false,
    });
    expect(await rowOf(jobId)).toMatchObject({ open: false, moderation: 'removed', appealed_at: null });
  });

  it('a fix the owner appealed: "No problem" leaves it published and out of the queue', async () => {
    const jobId = await published('Dock Supervisor', AGE);
    const decisionId = await decide(jobId, 'fix_asked');
    await appeal(jobId, decisionId);
    expect(await answer(jobId, decisionId, 'accepted')).toEqual({ published: true });
    expect(await rowOf(jobId)).toMatchObject({ open: true, moderation: 'no_problem' });
    await as((ctx) => jobs.unpublishJob(ctx, jobId));
  });

  it('a stale page: a job edited since the card was shown is not put back unseen', async () => {
    const jobId = await published('Gate Supervisor', AGE);
    const decisionId = await decide(jobId);
    await appeal(jobId, decisionId);
    const shown = (await waiting(decisionId))?.flags ?? [];
    await edit(jobId, 'Gate Supervisor', 'Applicants pay a AED 200 processing fee.');
    await expect(answer(jobId, decisionId, 'accepted', { shown })).rejects.toThrow(JobError);
    expect(await isPublished(jobId)).toBe(false);
  });

  it('a job the recruiter had hidden comes back hidden, and one they published and took down since stays down', async () => {
    const hidden = await published('Fleet Supervisor', AGE);
    await as((ctx) => jobs.hideJob(ctx, hidden));
    const first = await decide(hidden);
    await appeal(hidden, first);
    await answer(hidden, first, 'accepted');
    expect(await rowOf(hidden)).toMatchObject({ open: true, listed: false });

    const theirs = await published('Route Supervisor', AGE);
    const second = await decide(theirs);
    inDays(1);
    await as((ctx) => jobs.publishJob(ctx, theirs, { publicDescriptor: 'A logistics company in Jebel Ali' }));
    await as((ctx) => jobs.unpublishJob(ctx, theirs));
    await appeal(theirs, second);
    expect(await answer(theirs, second, 'accepted')).toEqual({ published: false });
  });

  // SAFETY: mutation check: setHidden left hidden_before alone -> this test failed (the job came back listed)
  it("the recruiter's Hide after the removal is what an accepted appeal keeps", async () => {
    const jobId = await published('Depot Supervisor', AGE);
    const decisionId = await decide(jobId);
    // Past its closing day, Show lists nothing, so no publish records the choice.
    await admin.execute(sql`update jobs.job set applications_close_on = '2026-12-01' where id = ${jobId}`);
    await as((ctx) => jobs.showJob(ctx, jobId));
    await as((ctx) => jobs.hideJob(ctx, jobId));
    await admin.execute(sql`update jobs.job set applications_close_on = null where id = ${jobId}`);
    await appeal(jobId, decisionId);
    await answer(jobId, decisionId, 'accepted');
    expect(await rowOf(jobId)).toMatchObject({ open: true, listed: false });
  });

  // SAFETY: mutation check: putBack passed no client name to autoList -> this test failed (the listing named the client)
  it("a client's job whose text now names the client is not put back (AGENTS.md 1.9)", async () => {
    const jobId = await published('Port Supervisor', AGE);
    await edit(jobId, 'Port Supervisor, photo required', AGE);
    const client = '0190d4a2-0000-7000-8000-0000000005c9';
    await admin.execute(sql`insert into workspaces.client (id, workspace_id, name, created_at)
      values (${client}, ${sample}, 'Falcon Pay', ${NOW.toISOString()})`);
    const decisionId = await decide(jobId);
    await admin.execute(sql`update jobs.job set client_id = ${client} where id = ${jobId}`);
    await edit(jobId, 'Port Supervisor at Falcon Pay', 'Runs the port.');
    await appeal(jobId, decisionId);
    expect(await answer(jobId, decisionId, 'accepted')).toEqual({ published: false });
    expect(await isPublished(jobId)).toBe(false);
  });

  it('a decision of another job, and a member who may not publish the job, are refused', async () => {
    const jobId = await published('Crane Supervisor', AGE);
    const decisionId = await decide(jobId);
    await expect(appeal(ids.payments, decisionId)).rejects.toThrow(JobError);
    // SAFETY: mutation check: removed authorize from decisionOf -> this test failed
    await expect(
      as((ctx) => appeals.appeal({ ...ctx, role: 'interviewer' }, { jobId, decisionId, explanation: EXPLAINED })),
    ).rejects.toThrow('Forbidden');
    expect(await waiting(decisionId)).toBeUndefined();
  });
});

// AIV-P1-773: synthetic text only. Last in the file, so the listing it publishes joins no other test's queue.
describe('Scenario: Operator moderation covers the same kinds (AIV-P1-773)', () => {
  it('suggests a listing that asks for a gender, an age range, a marital status and a nationality, and only a decision changes it', async () => {
    const title = 'QA Automation Engineer';
    const jobId = await published(title, 'Male candidates only, aged 25 to 35, single, Arab nationals preferred.');
    const flags = [{ rule: 'age', limit: 35 }, { rule: 'gender' }, { rule: 'marital' }, { rule: 'nationality' }];
    expect((await queue()).find((l) => l.title === title)?.flags).toEqual(flags);
    // Reading the queue changes nothing: still published, with the description as the recruiter wrote it.
    const listed = await publicJob(jobId);
    expect(listed?.open && listed.job.description).toBe(
      'Male candidates only, aged 25 to 35, single, Arab nationals preferred.',
    );
    await moderation.decideListing({ ...on(jobId, flags as ListingFlag[]), decision: 'no_problem' });
    expect((await queue()).map((l) => l.title)).not.toContain(title);
    expect(await isPublished(jobId)).toBe(true);
  });
});
