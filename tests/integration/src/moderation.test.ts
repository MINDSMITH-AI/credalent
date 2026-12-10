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
  type ListingFlag,
  type ListingModeration,
  type PublicJobsContract,
} from '@credalent/jobs';
import { createJobs, createListingModeration, createPublicJobs } from '@credalent/jobs/composition';
import type { WorkspaceContext, WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// AIV-P5-026 (#530) against real PostgreSQL: the moderation queue over published listings, read per workspace as the
// app role, and the operator's decisions through the jobs contract with both audit entries in the same transaction.
// Synthetic: Sample Logistics LLC (the ticket's), Pia Platform the operator. The scenarios build on each other in order.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const SAM = '0190d4a2-0000-7000-8000-0000000005c1'; // admin of Sample Logistics LLC
const PIA = '0190d4a2-0000-7000-8000-00000000a001'; // the operator
const NOW = new Date('2026-12-11T09:00:00.000Z');

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let audit: AuditContract;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let publicJobs: PublicJobsContract;
let moderation: ListingModeration;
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
  audit = createAudit(app, () => NOW);
  workspaces = createWorkspaces(app, audit);
  jobs = createJobs(workspaces, audit, () => NOW);
  publicJobs = createPublicJobs(app);
  moderation = createListingModeration(app, audit, () => NOW);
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
