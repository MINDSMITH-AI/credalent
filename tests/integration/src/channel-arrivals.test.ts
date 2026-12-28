import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { BlobServiceClient, StorageSharedKeyCredential } from '@azure/storage-blob';
import { AzuriteContainer, type StartedAzuriteContainer } from '@testcontainers/azurite';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace, readPersonAsSystem } from '@credalent/candidates/composition';
import { createApplicationReceivedHandler } from '@credalent/evidence/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import { handleIn } from '@credalent/db/consumer';
import { FileCleanV1, FileRejectedV1, type FilesContract } from '@credalent/files';
import {
  createBlobStore,
  createFiles,
  readFilePurposeAsSystem,
  readFileStateAsSystem,
} from '@credalent/files/composition';
import {
  CHANNEL_DAILY_CAP,
  CHANNEL_WORDING_KEY,
  type ChannelArrivalInput,
  type IntakeContract,
} from '@credalent/intake';
import {
  createChannelFileHandler,
  createIntake,
  personErasure,
  personFileIds,
  readApplicationSourceAsSystem,
  readPersonHeldAsSystem,
} from '@credalent/intake/composition';
import type { JobsContract } from '@credalent/jobs';
import { createJobs } from '@credalent/jobs/composition';
import {
  CHANNEL_ACTOR,
  ForbiddenError,
  WorkspacePausedError,
  type WorkspaceContext,
  type WorkspacesContract,
} from '@credalent/workspaces';
import { channelContextAsSystem, createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deferred, untilLockWait } from './lockWait.ts';

// AIV-P2-167, AIV-P2-168, AIV-P2-170: CV intake channels against PostgreSQL (as the non-owner aivera_app role) and
// Azurite. Synthetic files and cast only.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const user = (n: number) => `0190d4a2-0000-7000-8000-${String(n).padStart(12, '0')}`;
const LAYLA = user(1);
const HANA = user(2);
const SARA = user(3);
const MB = 1024 * 1024;

let pg: StartedPostgreSqlContainer;
let azurite: StartedAzuriteContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
/** Dev (scanning off) settles at upload; the pilot (scanning on) waits for Defender's result. */
let intake: IntakeContract;
let pilot: IntakeContract;
let scanned: FilesContract;
let w1: string;
let w2: string;
let w2Job: string;
// 21:00 UTC is already the next day in the workspace's zone (Asia/Dubai).
let clock = new Date('2026-12-23T09:00:00.000Z');
let next = 0;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${pg.getHost()}:${pg.getPort()}/${pg.getDatabase()}`;
const as = <T>(userId: string, fn: (ctx: WorkspaceContext) => Promise<T>, workspaceId = w1) =>
  workspaces.withWorkspace({ userId, secondFactor: true }, workspaceId, fn);
/** As the inbound route and the worker run it: no member. */
const channel = <T>(fn: (ctx: WorkspaceContext) => Promise<T>, workspaceId = w1) =>
  withWorkspace(app, workspaceId, async (tx) => {
    const ctx = await channelContextAsSystem(tx, workspaceId, createAudit(app));
    if (!ctx) throw new ForbiddenError();
    return fn(ctx);
  });

const newJob = async (title = 'Staff Backend Engineer', userId = LAYLA, workspaceId = w1) =>
  (
    await as(
      userId,
      (ctx) =>
        jobs.createJob(ctx, {
          title,
          jobType: 'ai_llm_engineering',
          description: `${title}, synthetic.`,
          synthetic: true,
        }),
      workspaceId,
    )
  ).id;

const turnOn = (jobId: string, on: 'email' | 'api' = 'api', userId = LAYLA) =>
  as(userId, (ctx) =>
    intake.setChannel(ctx, {
      jobId,
      channel: on,
      enabled: true,
      rightToProcessConfirmed: true,
      wordingKey: CHANNEL_WORDING_KEY,
    }),
  );
const turnOff = (jobId: string, on: 'email' | 'api' = 'api') =>
  as(LAYLA, (ctx) => intake.setChannel(ctx, { jobId, channel: on, enabled: false }));

/** A synthetic CV whose bytes, and so whose hash, are its own. */
const cv = () => Buffer.from(`%PDF-1.7\nsynthetic CV ${++next}\n`);
const arrival = (jobId: string, over: Partial<ChannelArrivalInput> = {}): ChannelArrivalInput => ({
  jobId,
  channel: 'api',
  externalId: `req-${++next}`,
  fileName: 'cv.pdf',
  data: cv(),
  ...over,
});
const send = (input: ChannelArrivalInput, using = intake) => channel((ctx) => using.receiveChannelArrival(ctx, input));

const rows = async <T extends Record<string, unknown>>(query: ReturnType<typeof sql>) => [
  ...(await admin.execute<T>(query)),
];
const count = async (from: ReturnType<typeof sql>) =>
  Number((await rows<{ n: string }>(sql`select count(*) as n from ${from}`))[0]?.n);
const applicationsOf = (jobId: string) => count(sql`intake.application where job_id = ${jobId}`);
/** What a refusal must leave as it was. */
const written = async () => [
  await count(sql`intake.application_source`),
  await count(sql`intake.channel_arrivals`),
  await count(sql`intake.import_batches`),
  await count(sql`files.file`),
];
const lastAction = async () =>
  (await rows<{ action: string }>(sql`select action from audit.entry order by occurred_at desc, id desc limit 1`))[0]
    ?.action;
/** `n` arrivals already taken today, as rows only. */
const taken = (jobId: string, n: number, at = clock) =>
  admin.execute(sql`insert into intake.channel_arrivals
    (id, workspace_id, job_id, channel, external_id, status, sha256, file_type, size_bytes, received_at, accepted_at)
    select gen_random_uuid(), ${w1}, ${jobId}, 'email', 'seed-' || ${jobId} || '-' || g, 'filed', 'x', 'pdf', 1,
      ${at.toISOString()}::timestamptz, ${at.toISOString()}::timestamptz
    from generate_series(1, ${n}) g`);

/** Defender's verdict on every pending upload of an arrival, then the worker's handler for the settled file. */
async function scan(arrivalId: string, verdict: 'No threats found' | 'Malicious') {
  const [file] = await rows<{ id: string; blob_path: string }>(sql`select f.id, f.blob_path from files.file f
    join intake.channel_arrivals a on a.file_id = f.id where a.id = ${arrivalId}`);
  if (!file) throw new Error('no file');
  await scanned.handleScanResult({
    id: crypto.randomUUID(),
    eventType: 'Microsoft.Security.MalwareScanningResult',
    subject: 'storageAccounts/devstoreaccount1',
    eventTime: clock.toISOString(),
    dataVersion: '1.0',
    data: {
      correlationId: crypto.randomUUID(),
      blobUri: `${azurite.getBlobEndpoint()}/${file.blob_path}`,
      scanResultType: verdict,
      scanResultDetails: { malwareNamesFound: [] },
    },
  });
  const event = verdict === 'Malicious' ? FileRejectedV1 : FileCleanV1;
  const handler = createChannelFileHandler({
    event,
    intake: pilot,
    context: (tx, workspaceId) => channelContextAsSystem(tx, workspaceId, createAudit(app)),
  });
  await withWorkspace(app, w1, (tx) =>
    handleIn(
      handler,
      tx,
      { fileId: file.id },
      {
        id: crypto.randomUUID(),
        type: event.type,
        workspaceId: w1,
        occurredAt: clock.toISOString(),
        payload: {},
        correlationId: null,
      },
    ),
  );
}

beforeAll(async () => {
  [pg, azurite] = await Promise.all([
    new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start(),
    new AzuriteContainer('mcr.microsoft.com/azure-storage/azurite:3.35.0')
      .withInMemoryPersistence()
      .withSkipApiVersionCheck()
      .start(),
  ]);
  admin = createDb(pg.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 3 });
  const audit = createAudit(app);
  workspaces = createWorkspaces(app, audit);
  const sharedKey = new StorageSharedKeyCredential(azurite.getAccountName(), azurite.getAccountKey());
  const storage = new BlobServiceClient(azurite.getBlobEndpoint(), sharedKey);
  for (const name of ['uploads-quarantine', 'cvs', 'evidence']) await storage.createContainer(name);
  const blobs = createBlobStore({ url: azurite.getBlobEndpoint(), sharedKey });
  jobs = createJobs(workspaces, audit, () => clock);
  const build = (files: FilesContract) =>
    createIntake(
      workspaces,
      createCandidates(workspaces, () => clock),
      jobs,
      displayNamesInWorkspace,
      audit,
      () => clock,
      undefined,
      undefined,
      undefined,
      undefined,
      {
        fileState: readFileStateAsSystem,
        storeFile: (ctx, file) => files.storeUpload(ctx, { ...file, purpose: 'cv' }),
        discardFile: async (ctx, fileId) => {
          await files.discardUploads({ ...ctx, userId: CHANNEL_ACTOR }, [fileId], async () => new Set());
        },
      },
    );
  intake = build(createFiles({ db: app, workspaces, audit, blobs, malwareScanning: false }));
  scanned = createFiles({ db: app, workspaces, audit, blobs, malwareScanning: true });
  pilot = build(scanned);
  const newWorkspace = async (name: string, creatorUserId: string) =>
    (
      await workspaces.createWorkspace({
        name,
        company: name,
        hiringFocus: 'AI',
        synthetic: true,
        creatorUserId,
      })
    ).id;
  w1 = await newWorkspace('Gulf Talent Partners', LAYLA);
  w2 = await newWorkspace('Demo Hiring Co', SARA);
  await withWorkspace(app, w1, (tx) =>
    tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
      values (${w1}, ${HANA}, 'hiring_owner', 'active')`),
  );
  w2Job = await newJob('Staff Backend Engineer', SARA, w2);
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await Promise.all([pg?.stop(), azurite?.stop()]);
});

describe('Scenario: Turning a channel on records the confirmation (AIV-P2-167)', () => {
  it('stores who, when, the wording key and version, audited; off keeps them and is audited', async () => {
    const jobId = await newJob();
    await turnOn(jobId);
    const [row] = await rows(sql`select * from intake.channel_switches where job_id = ${jobId}`);
    expect(row).toMatchObject({
      channel: 'api',
      enabled: true,
      confirmed_by: LAYLA,
      wording_key: 'channels.rightToProcess.v1',
      wording_version: 'v1',
    });
    expect(new Date(row?.['confirmed_at'] as string)).toEqual(clock);
    expect(await lastAction()).toBe('intake.channel_enabled');
    await turnOff(jobId);
    expect(await lastAction()).toBe('intake.channel_disabled');
    expect(await rows(sql`select enabled, confirmed_by from intake.channel_switches where job_id = ${jobId}`)).toEqual([
      { enabled: false, confirmed_by: LAYLA },
    ]);
  });

  it('without the confirmation nothing is written', async () => {
    const jobId = await newJob();
    for (const unconfirmed of [{}, { rightToProcessConfirmed: false }])
      await expect(
        as(LAYLA, (ctx) =>
          intake.setChannel(ctx, {
            jobId,
            channel: 'api',
            enabled: true,
            wordingKey: CHANNEL_WORDING_KEY,
            ...unconfirmed,
          } as never),
        ),
      ).rejects.toThrow();
    expect(await count(sql`intake.channel_switches where job_id = ${jobId}`)).toBe(0);
  });

  it('Scenario: Turning on needs the right role: a hiring owner is refused', async () => {
    const jobId = await newJob();
    await expect(turnOn(jobId, 'api', HANA)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(as(HANA, (ctx) => intake.listNeedsReview(ctx, jobId))).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      as(HANA, (ctx) => intake.dismissArrival(ctx, { jobId, arrivalId: crypto.randomUUID() })),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(await count(sql`intake.channel_switches where job_id = ${jobId}`)).toBe(0);
  });
});

describe('Scenario: An arrival is filed and read like a batch', () => {
  // SAFETY: mutation check: filed the arrival with no batch (the worker would not read it) -> this test failed
  it('is an application with source api, held, under a batch carrying the standing confirmation', async () => {
    const jobId = await newJob();
    await turnOn(jobId);
    const released = await count(sql`intake.outbox where type = 'ApplicationReleased.v1'`);
    const input = arrival(jobId);
    const result = await send(input);
    expect(result).toMatchObject({ status: 'filed', reason: null });
    const [filed] = await rows(sql`select a.held, a.stage, s.source, s.batch_id, cardinality(s.file_ids) as files,
        b.confirmed_by, b.wording_key, c.status, c.file_name
      from intake.application a join intake.application_source s on s.application_id = a.id
      join intake.import_batches b on b.id = s.batch_id join intake.channel_arrivals c on c.source_id = s.id
      where a.job_id = ${jobId}`);
    // A batch id is what the worker reads an arrival by (evidence queueArrivalReads).
    expect(filed).toMatchObject({
      held: true,
      stage: 'new',
      source: 'api',
      files: 1,
      confirmed_by: LAYLA,
      wording_key: CHANNEL_WORDING_KEY,
      status: 'filed',
      file_name: null,
    });
    expect(await lastAction()).toBe('intake.arrival_filed');
    // "its CV is parsed": the worker's arrival handler queues a parse for this arrival.
    const [source] = await rows<{ id: string; application_id: string }>(sql`select s.id, s.application_id
      from intake.application_source s join intake.channel_arrivals c on c.source_id = s.id where c.id = ${result.arrivalId}`);
    const received = createApplicationReceivedHandler({
      personHeld: readPersonHeldAsSystem,
      readArrival: readApplicationSourceAsSystem,
      readPerson: readPersonAsSystem,
      readFilePurpose: readFilePurposeAsSystem,
      now: () => clock,
    });
    const parses = () => count(sql`evidence.outbox where type = 'CvParseRequested.v1'`);
    const queued = await parses();
    const payload = { applicationId: source?.application_id ?? '', sourceId: source?.id ?? '' };
    await withWorkspace(app, w1, (tx) =>
      handleIn(received, tx, payload, {
        id: crypto.randomUUID(),
        type: 'ApplicationReceived.v1',
        workspaceId: w1,
        occurredAt: clock.toISOString(),
        payload,
        correlationId: null,
      }),
    );
    expect(await parses()).toBe(queued + 1);
    // Nobody is assessed or contacted.
    expect(await count(sql`intake.outbox where type = 'ApplicationReleased.v1'`)).toBe(released);
    expect(await as(LAYLA, (ctx) => intake.latestBatch(ctx, jobId))).toBeNull();

    // Scenario: The same arrival twice is filed once.
    const before = await written();
    expect(await send(input)).toEqual(result);
    await expect(send({ ...input, data: cv() })).rejects.toMatchObject({ code: 'idempotency_conflict' });
    expect(await written()).toEqual(before);
  });

  // SAFETY: mutation check: dropped channel_arrivals_external_key from the migration -> this test failed
  it('the database holds one row per channel and external id', async () => {
    const jobId = await newJob();
    await taken(jobId, 1);
    await expect(taken(jobId, 1)).rejects.toMatchObject({ code: '23505', constraint: 'channel_arrivals_external_key' });
  });

  it('two concurrent sends of one id are one arrival', async () => {
    const jobId = await newJob();
    await turnOn(jobId);
    const input = arrival(jobId);
    const [a, b] = await Promise.all([send(input), send(input)]);
    expect(a).toEqual(b);
    expect(await applicationsOf(jobId)).toBe(1);
  });
});

const refused = async (input: ChannelArrivalInput, code: string) => {
  const before = await written();
  await expect(send(input)).rejects.toMatchObject({ code });
  expect(await written()).toEqual(before);
};

/** How many stored files still carry this name. */
const named = (fileName: string) => count(sql`files.file where file_name = ${fileName}`);

describe('Scenario Outline: An arrival that may not be filed', () => {
  it('the channel was never turned on, or a recruiter turned it off', async () => {
    const jobId = await newJob();
    await refused(arrival(jobId), 'channel_off');
    await turnOn(jobId);
    await turnOff(jobId);
    await refused(arrival(jobId), 'channel_off');
    // Another channel of the job being on does not open this one.
    await turnOn(jobId, 'email');
    await refused(arrival(jobId), 'channel_off');
  });

  it('the job is closed', async () => {
    const jobId = await newJob();
    await turnOn(jobId);
    await admin.execute(sql`update jobs.job set stage = 'closed' where id = ${jobId}`);
    await refused(arrival(jobId), 'job_closed');
  });

  it("another workspace's job is not found, and nothing is written", async () => {
    await refused(arrival(w2Job), 'job_not_found');
  });

  it('the workspace is suspended or gone', async () => {
    const jobId = await newJob();
    await turnOn(jobId);
    await admin.execute(sql`update workspaces.workspace set status = 'suspended' where id = ${w1}`);
    const before = await written();
    try {
      await expect(send(arrival(jobId))).rejects.toBeInstanceOf(WorkspacePausedError);
      expect(await written()).toEqual(before);
    } finally {
      await admin.execute(sql`update workspaces.workspace set status = 'active' where id = ${w1}`);
    }
    await expect(channel(async () => null, user(999))).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('the file failed the malware scan: it waits for the scan, then is listed and never filed', async () => {
    const jobId = await newJob();
    await turnOn(jobId);
    const result = await send(arrival(jobId), pilot);
    expect(result.status).toBe('waiting');
    expect(await applicationsOf(jobId)).toBe(0);
    await scan(result.arrivalId, 'Malicious');
    expect(await applicationsOf(jobId)).toBe(0);
    expect(await as(LAYLA, (ctx) => intake.listNeedsReview(ctx, jobId))).toEqual([
      expect.objectContaining({ reason: 'file_rejected', addable: false }),
    ]);
  });
});

describe('with scanning on, an arrival is filed once its file is clean', () => {
  it('waits for the scan, then files under the standing confirmation', async () => {
    const jobId = await newJob();
    await turnOn(jobId);
    const result = await send(arrival(jobId), pilot);
    expect(await applicationsOf(jobId)).toBe(0);
    await scan(result.arrivalId, 'No threats found');
    expect(await applicationsOf(jobId)).toBe(1);
    expect(await rows(sql`select status from intake.channel_arrivals where id = ${result.arrivalId}`)).toEqual([
      { status: 'filed' },
    ]);
  });

  it('a channel turned off while the file was being scanned files nothing: a person decides', async () => {
    const jobId = await newJob();
    await turnOn(jobId);
    const result = await send(arrival(jobId), pilot);
    await turnOff(jobId);
    await scan(result.arrivalId, 'No threats found');
    expect(await applicationsOf(jobId)).toBe(0);
    const listed = async () => as(LAYLA, (ctx) => intake.listNeedsReview(ctx, jobId));
    expect(await listed()).toEqual([
      expect.objectContaining({ reason: 'not_filed', addable: false, blockedByOff: true }),
    ]);
    expect(await as(LAYLA, (ctx) => intake.addWaiting(ctx, { jobId, arrivalIds: [result.arrivalId] }))).toEqual({
      added: 0,
    });
    await turnOn(jobId);
    expect(await listed()).toEqual([expect.objectContaining({ addable: true, blockedByOff: false })]);
  });

  it('one still not scanned after ten minutes is listed, and can be dismissed, so nothing accepted is out of sight', async () => {
    const jobId = await newJob();
    await turnOn(jobId);
    const result = await send(arrival(jobId), pilot);
    const listed = () => as(LAYLA, (ctx) => intake.listNeedsReview(ctx, jobId));
    const dismiss = () => as(LAYLA, (ctx) => intake.dismissArrival(ctx, { jobId, arrivalId: result.arrivalId }));
    expect(await listed()).toEqual([]);
    await expect(dismiss()).rejects.toMatchObject({ code: 'arrival_not_found' });
    const was = clock;
    clock = new Date(was.getTime() + 11 * 60_000);
    try {
      // SAFETY: mutation check: listed `review` only -> this test failed
      expect(await listed()).toEqual([expect.objectContaining({ reason: 'scan_pending', addable: false })]);
      await dismiss();
      expect(await listed()).toEqual([]);
    } finally {
      clock = was;
    }
  });

  it('a refused file is dismissed: neither the arrival nor the file keeps its name', async () => {
    const jobId = await newJob();
    await turnOn(jobId);
    const result = await send(arrival(jobId, { fileName: 'Mark Reyes CV.pdf' }), pilot);
    await scan(result.arrivalId, 'Malicious');
    expect(await named('Mark Reyes CV.pdf')).toBe(1);
    await as(LAYLA, (ctx) => intake.dismissArrival(ctx, { jobId, arrivalId: result.arrivalId }));
    expect(await named('Mark Reyes CV.pdf')).toBe(0);
  });

  it('nothing of it reads or changes while the workspace is paused (AIV-P2-037)', async () => {
    const jobId = await newJob();
    await turnOn(jobId);
    await admin.execute(sql`update workspaces.workspace set status = 'suspended' where id = ${w1}`);
    try {
      await expect(as(LAYLA, (ctx) => intake.jobChannels(ctx, jobId))).rejects.toBeInstanceOf(WorkspacePausedError);
      await expect(as(LAYLA, (ctx) => intake.listNeedsReview(ctx, jobId))).rejects.toBeInstanceOf(WorkspacePausedError);
      await expect(turnOff(jobId)).rejects.toBeInstanceOf(WorkspacePausedError);
    } finally {
      await admin.execute(sql`update workspaces.workspace set status = 'active' where id = ${w1}`);
    }
  });
});

describe('Scenario Outline: An unusable attachment is listed, not filed (AIV-P2-168)', () => {
  it.each([
    ['portfolio.png', Buffer.from('not a cv'), 'file_type'],
    ['cv.pdf', Buffer.alloc(12 * MB, 1), 'file_too_large'],
    ['cv.docx', Buffer.alloc(0), 'file_empty'],
  ])('%s by email is listed under Needs review, its bytes not stored', async (fileName, data, reason) => {
    const jobId = await newJob();
    await turnOn(jobId, 'email');
    const files = await count(sql`files.file`);
    expect(await send(arrival(jobId, { channel: 'email', fileName, data }))).toMatchObject({
      status: 'review',
      reason,
    });
    expect(await applicationsOf(jobId)).toBe(0);
    expect(await count(sql`files.file`)).toBe(files);
    expect(await as(LAYLA, (ctx) => intake.listNeedsReview(ctx, jobId))).toEqual([
      expect.objectContaining({ channel: 'email', reason, fileName, sizeBytes: data.length, addable: false }),
    ]);
  });

  it('by API the caller hears it and nothing is written', async () => {
    const jobId = await newJob();
    await turnOn(jobId);
    const before = await written();
    await expect(send(arrival(jobId, { fileName: 'portfolio.png' }))).rejects.toMatchObject({ code: 'file_type' });
    await expect(send(arrival(jobId, { data: Buffer.alloc(0) }))).rejects.toMatchObject({ code: 'file_empty' });
    expect(await written()).toEqual(before);
  });

  it('a good CV in the same email is still filed; dismiss clears the file name and is audited', async () => {
    const jobId = await newJob();
    await turnOn(jobId, 'email');
    await send(arrival(jobId, { channel: 'email', externalId: 'msg-1/1' }));
    const logo = await send(arrival(jobId, { channel: 'email', externalId: 'msg-1/2', fileName: 'logo.png' }));
    expect(await applicationsOf(jobId)).toBe(1);
    await as(LAYLA, (ctx) => intake.dismissArrival(ctx, { jobId, arrivalId: logo.arrivalId }));
    expect(await as(LAYLA, (ctx) => intake.listNeedsReview(ctx, jobId))).toEqual([]);
    expect(await rows(sql`select status, file_name from intake.channel_arrivals where id = ${logo.arrivalId}`)).toEqual(
      [{ status: 'dismissed', file_name: null }],
    );
    expect(await rows(sql`select action, actor_id from audit.entry where subject_id = ${logo.arrivalId}`)).toEqual([
      { action: 'intake.arrival_dismissed', actor_id: LAYLA },
    ]);
  });
});

describe('Scenario: The daily cap (AIV-P2-170)', () => {
  it('the CV over the cap by email is stored and listed, not filed; a person adds it', async () => {
    const jobId = await newJob();
    await turnOn(jobId, 'email');
    await turnOn(jobId, 'api');
    await taken(jobId, CHANNEL_DAILY_CAP);
    const over = await send(arrival(jobId, { channel: 'email' }));
    expect(over).toMatchObject({ status: 'review', reason: 'daily_limit' });
    expect(await applicationsOf(jobId)).toBe(0);
    expect((await as(LAYLA, (ctx) => intake.jobChannels(ctx, jobId))).capReached).toBe(true);

    // The API caller retries later: nothing is written. All channels count together.
    const before = await written();
    await expect(send(arrival(jobId))).rejects.toMatchObject({ code: 'daily_limit' });
    expect(await written()).toEqual(before);

    const added = await as(LAYLA, (ctx) => intake.addWaiting(ctx, { jobId, arrivalIds: [over.arrivalId] }));
    expect(added).toEqual({ added: 1 });
    expect(await applicationsOf(jobId)).toBe(1);
    expect(await lastAction()).toBe('intake.waiting_added');
    // A second confirm of the same preview adds nobody.
    expect(await as(LAYLA, (ctx) => intake.addWaiting(ctx, { jobId, arrivalIds: [over.arrivalId] }))).toEqual({
      added: 0,
    });
  });

  it('with the scan still pending, a waiting CV cannot be added', async () => {
    const jobId = await newJob();
    await turnOn(jobId, 'email');
    await taken(jobId, CHANNEL_DAILY_CAP);
    const over = await send(arrival(jobId, { channel: 'email' }), pilot);
    expect(await as(LAYLA, (ctx) => intake.addWaiting(ctx, { jobId, arrivalIds: [over.arrivalId] }))).toEqual({
      added: 0,
    });
    expect(await applicationsOf(jobId)).toBe(0);
  });

  it('dismissing a waiting CV deletes its stored file', async () => {
    const jobId = await newJob();
    await turnOn(jobId, 'email');
    await taken(jobId, CHANNEL_DAILY_CAP);
    const files = await count(sql`files.file`);
    const over = await send(arrival(jobId, { channel: 'email' }));
    expect(await count(sql`files.file`)).toBe(files + 1);
    await as(LAYLA, (ctx) => intake.dismissArrival(ctx, { jobId, arrivalId: over.arrivalId }));
    expect(await count(sql`files.file`)).toBe(files);
  });

  it('Scenario: Concurrent arrivals do not exceed the cap: exactly one of two is filed at 99', async () => {
    const jobId = await newJob();
    await turnOn(jobId);
    await taken(jobId, CHANNEL_DAILY_CAP - 1);
    const held = deferred();
    const firstIn = deferred();
    const first = channel(async (ctx) => {
      const result = await intake.receiveChannelArrival(ctx, arrival(jobId));
      firstIn.resolve();
      await held.promise;
      return result;
    });
    await firstIn.promise;
    const second = send(arrival(jobId)).then(
      () => 'filed',
      (error: { code?: string }) => error.code,
    );
    await untilLockWait(admin);
    held.resolve();
    expect((await first).status).toBe('filed');
    expect(await second).toBe('daily_limit');
    expect(await applicationsOf(jobId)).toBe(1);
  });

  it('Scenario: The next day starts again, in the workspace time zone', async () => {
    const jobId = await newJob();
    await turnOn(jobId);
    await taken(jobId, CHANNEL_DAILY_CAP, new Date('2026-12-23T19:00:00.000Z'));
    const was = clock;
    clock = new Date('2026-12-23T19:59:00.000Z');
    await expect(send(arrival(jobId))).rejects.toMatchObject({ code: 'daily_limit' });
    // 00:00 on 24 December in Dubai.
    clock = new Date('2026-12-23T20:00:00.000Z');
    expect((await send(arrival(jobId))).status).toBe('filed');
    clock = was;
  });

  it('Scenario: Manual uploads are not limited', async () => {
    const jobId = await newJob();
    await turnOn(jobId);
    await taken(jobId, CHANNEL_DAILY_CAP);
    const { applications } = await as(LAYLA, (ctx) =>
      intake.receiveBatch(ctx, {
        jobId,
        rightToProcessConfirmed: true,
        wordingKey: 'import.rightToProcess.v1',
        arrivals: Array.from({ length: 50 }, (_, n) => ({
          person: {
            displayName: 'Unnamed applicant',
            identifiers: [{ type: 'cv_hash' as const, value: String(n).padStart(64, '0') }],
            synthetic: true,
          },
          source: 'recruiter' as const,
        })),
      }),
    );
    expect(applications).toHaveLength(50);
  });
});

describe('row-level security, with the repository filter removed', () => {
  // SAFETY: mutation check: added a permissive policy USING (true) on both tables -> this test failed
  it("another workspace reads, changes and files against none of W1's switches and arrivals", async () => {
    const jobId = await newJob();
    await turnOn(jobId);
    await send(arrival(jobId));
    for (const table of ['intake.channel_switches', 'intake.channel_arrivals']) {
      const seen = await withWorkspace(app, w2, async (tx) => ({
        read: (await tx.execute(sql`select * from ${sql.raw(table)}`)).length,
        changed: (await tx.execute(sql`update ${sql.raw(table)} set job_id = job_id`)).count,
      }));
      expect(seen).toEqual({ read: 0, changed: 0 });
      expect(await app.execute(sql`select * from ${sql.raw(table)}`)).toHaveLength(0);
    }
    await expect(channel((ctx) => intake.receiveChannelArrival(ctx, arrival(jobId)), w2)).rejects.toMatchObject({
      code: 'job_not_found',
    });
  });
});

describe('erasing a person removes their arrivals (AIV-P1-406)', () => {
  it('the filed arrival goes, and a waiting copy of the same CV with its file', async () => {
    const jobId = await newJob();
    await turnOn(jobId, 'email');
    const data = cv();
    const filed = await send(arrival(jobId, { channel: 'email', data }));
    await taken(jobId, CHANNEL_DAILY_CAP);
    const waiting = await send(arrival(jobId, { channel: 'email', data }));
    const [{ person_id: personId } = { person_id: '' }] = await rows<{ person_id: string }>(
      sql`select person_id from intake.application where job_id = ${jobId}`,
    );
    await withWorkspace(app, w1, async (tx) => {
      expect(await personFileIds(tx, w1, personId)).toHaveLength(2);
      expect(await personErasure.erase(tx, w1, personId)).toMatchObject({ channel_arrivals: 2 });
    });
    expect(await count(sql`intake.channel_arrivals where id in (${filed.arrivalId}, ${waiting.arrivalId})`)).toBe(0);
  });
});
