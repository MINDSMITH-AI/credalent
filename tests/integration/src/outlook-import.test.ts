import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { BlobServiceClient, StorageSharedKeyCredential } from '@azure/storage-blob';
import { AzuriteContainer, type StartedAzuriteContainer } from '@testcontainers/azurite';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import { handleWith, plainSteps } from '@credalent/db/consumer';
import { createBlobStore, createFiles, readFileStateAsSystem } from '@credalent/files/composition';
import { CHANNEL_DAILY_CAP, CHANNEL_WORDING_KEY, type IntakeContract } from '@credalent/intake';
import {
  createIntake,
  createOutlook,
  createOutlookNotifications,
  createOutlookSweep,
  createOutlookSyncHandler,
  personErasure,
} from '@credalent/intake/composition';
import { assertJobOpen, type JobsContract } from '@credalent/jobs';
import { createJobs } from '@credalent/jobs/composition';
import {
  ForbiddenError,
  type InWorkspace,
  type WorkspaceContext,
  type WorkspacesContract,
} from '@credalent/workspaces';
import {
  canInterviewAsSystem,
  channelContextAsSystem,
  createWorkspaces,
  recruitsAsSystem,
} from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// AIV-P2-174: a linked Outlook folder on PostgreSQL (as aivera_app) and Azurite, with Microsoft's sign-in and Graph
// stubbed at `fetch` by a synthetic mailbox. Every request made of the mailbox is kept, to prove what is never asked.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const user = (n: number) => `0190d4a2-0000-7000-8000-${String(n).padStart(12, '0')}`;
const LAYLA = user(1);
const HANA = user(2);
const ZAID = user(3);
const RANA = user(4); // a recruiter in a group that works on one job
const GRAPH = 'https://graph.microsoft.com/v1.0';

type Attachment = { id: string; name: string; data?: string; type?: 'item' | 'reference'; inline?: boolean };
type Message = { id: string; attachments: Attachment[] };

let pg: StartedPostgreSqlContainer;
let azurite: StartedAzuriteContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let intake: IntakeContract;
let outlook: ReturnType<typeof createOutlook>;
let sync: ReturnType<typeof createOutlookSyncHandler>;
let w1: string;
let w2: string;
let clock = new Date('2026-12-30T05:00:00.000Z');
let next = 0;

/** Layla's mailbox by folder id, and how Microsoft behaves. */
const mailbox = new Map<string, Message[]>();
let requests: URL[] = [];
let unreachable: null | { status: number; retryAfter?: string } = null;
let onContent: () => Promise<void> = async () => {};
/** Every page after the first answers that its cursor is unknown. */
let staleLaterPages = false;
/** One of the worker's slots is held now, how often one was taken, and what happened on the wrong side of it. */
let inSlot = false;
let slotsTaken = 0;
let wrongSide: string[] = [];
const PAGE = 2;
/** Graph's subscriptions, by id, and whether it refuses to make or renew one. */
type Subscription = { resource: string; notificationUrl: string; clientState: string; expirationDateTime: string };
const subscriptions = new Map<string, Subscription>();
/** The status Graph refuses to make or renew one with. */
let refusesSubscriptions: false | number = false;
/** Graph fails to delete one. */
let failsDelete = false;
/** Run once, before Graph answers the next subscription request. */
let onSubscription: null | (() => Promise<unknown>) = null;
let notifications: ReturnType<typeof createOutlookNotifications>;
let sweep: ReturnType<typeof createOutlookSweep>;

async function subscription(url: URL, init: RequestInit): Promise<Response> {
  const id = url.pathname.split('/')[3];
  if (init.method === 'DELETE' && failsDelete) return new Response(null, { status: 500 });
  if (init.method === 'DELETE') return new Response(null, { status: subscriptions.delete(id ?? '') ? 204 : 404 });
  const during = onSubscription;
  onSubscription = null;
  await during?.();
  if (refusesSubscriptions) return new Response(null, { status: refusesSubscriptions });
  const body = JSON.parse(String(init.body)) as Subscription;
  if (init.method === 'PATCH') {
    const found = subscriptions.get(id ?? '');
    if (!found) return new Response(null, { status: 404 });
    found.expirationDateTime = body.expirationDateTime;
    return Response.json({ id, expirationDateTime: body.expirationDateTime });
  }
  const made = `sub-${++next}`;
  subscriptions.set(made, body);
  return Response.json({ id: made, expirationDateTime: body.expirationDateTime }, { status: 201 });
}

const cv = () => `%PDF-1.7\nsynthetic CV ${++next}\n`;
const email = (...attachments: Omit<Attachment, 'id'>[]): Message => ({
  id: `msg-${++next}`,
  attachments: attachments.map((a) => ({ id: `att-${++next}`, ...a })),
});
/** A folder of its own, so one test's mail is not another's. */
const folder = (...messages: Message[]) => {
  const id = `folder-${++next}`;
  mailbox.set(id, messages);
  return id;
};

async function graph(url: URL): Promise<Response> {
  requests.push(url);
  if (inSlot) wrongSide.push(`asked in a slot: ${url.pathname}`);
  if (staleLaterPages && url.searchParams.has('$skiptoken')) return new Response(null, { status: 410 });
  if (unreachable)
    return new Response(null, {
      status: unreachable.status,
      headers: unreachable.retryAfter ? { 'retry-after': unreachable.retryAfter } : {},
    });
  const [, , , , folderId, kind, messageId, , attachmentId, raw] = url.pathname.split('/');
  if (!folderId)
    return Response.json({
      value: [...mailbox.keys()].map((id) => ({ id, displayName: `Applications ${id}`, childFolderCount: 0 })),
    });
  const messages = mailbox.get(folderId);
  if (!messages) return new Response(null, { status: 404 });
  if (!kind) return Response.json({ displayName: `Applications ${folderId}` });
  if (url.searchParams.has('$count'))
    return Response.json({ '@odata.count': messages.filter((m) => m.attachments.length > 0).length, value: [] });
  if (messageId === 'delta') {
    const from = Number(url.searchParams.get('$skiptoken') ?? 0);
    const to = Math.min(from + PAGE, messages.length);
    return Response.json({
      value: messages.slice(from, to).map((m) => ({ id: m.id, hasAttachments: m.attachments.length > 0 })),
      [to < messages.length ? '@odata.nextLink' : '@odata.deltaLink']:
        `${GRAPH}/me/mailFolders/${folderId}/messages/delta?$skiptoken=${to}`,
    });
  }
  const message = messages.find((m) => m.id === messageId);
  if (!message) return new Response(null, { status: 404 });
  if (!attachmentId)
    return Response.json({
      value: message.attachments.map((a) => ({
        id: a.id,
        name: a.name,
        isInline: a.inline === true,
        '@odata.type': `#microsoft.graph.${a.type ?? 'file'}Attachment`,
      })),
    });
  if (raw !== '$value') return new Response(null, { status: 404 });
  await onContent();
  return new Response(message.attachments.find((a) => a.id === attachmentId)?.data ?? '');
}

const realFetch = globalThis.fetch;
const microsoft: typeof fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.host === 'login.microsoftonline.com')
    return Response.json({ access_token: 'access-token-value', refresh_token: `refresh-token-value-${++next}` });
  if (url.host !== 'graph.microsoft.com') return realFetch(input, init);
  if (url.pathname.startsWith('/v1.0/subscriptions')) {
    requests.push(url);
    return subscription(url, init ?? {});
  }
  return graph(url);
};

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${pg.getHost()}:${pg.getPort()}/${pg.getDatabase()}`;
const as = <T>(userId: string, fn: (ctx: WorkspaceContext) => Promise<T>, workspaceId = w1) =>
  workspaces.withWorkspace({ userId, secondFactor: true }, workspaceId, fn);
const steps =
  (userId: string): InWorkspace =>
  (work) =>
    as(userId, work);

const rows = async <T extends Record<string, unknown>>(query: ReturnType<typeof sql>) => [
  ...(await admin.execute<T>(query)),
];
const newJob = async () =>
  (
    await as(LAYLA, (ctx) =>
      jobs.createJob(ctx, {
        title: 'Staff Backend Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Staff Backend Engineer, synthetic.',
        synthetic: true,
      }),
    )
  ).id;
const link = (jobId: string, folderId: string, userId = LAYLA) =>
  outlook.linkOutlookFolder(steps(userId), {
    jobId,
    folderId,
    rightToProcessConfirmed: true,
    wordingKey: CHANNEL_WORDING_KEY,
  });
const card = (jobId: string) => as(LAYLA, (ctx) => outlook.jobOutlook(ctx, jobId));

/** The worker's handler, once, as the relay would deliver it. */
const deliver = (jobId: string) =>
  handleWith(
    sync,
    plainSteps(app, w1),
    { jobId },
    {
      id: crypto.randomUUID(),
      type: 'OutlookSyncRequested.v1',
      workspaceId: w1,
      occurredAt: clock.toISOString(),
      payload: {},
      correlationId: null,
    },
  );
const queued = (jobId: string) =>
  rows<{ id: string; due: string; payload: Record<string, unknown> }>(sql`
    select id, next_attempt_at as due, payload from intake.outbox
    where type = 'OutlookSyncRequested.v1' and payload->>'jobId' = ${jobId} order by occurred_at, id`);
/** Every read queued for now, and those they queue. */
async function drain(jobId: string) {
  const done = new Set<string>();
  for (;;) {
    const due = (await queued(jobId)).find((m) => !done.has(m.id) && new Date(m.due) <= clock);
    if (!due) return;
    done.add(due.id);
    await deliver(jobId);
  }
}
const arrivals = (jobId: string) =>
  rows<{ status: string; reason: string | null; file_name: string | null }>(sql`
    select status, reason, file_name from intake.channel_arrivals where job_id = ${jobId} order by file_type, reason`);
const applications = (jobId: string) =>
  rows<{ held: boolean; source: string }>(sql`select a.held, s.source from intake.application a
    join intake.application_source s on s.application_id = a.id where a.job_id = ${jobId}`);
/** `n` arrivals already taken today, as rows only. */
const taken = (jobId: string, n: number) =>
  admin.execute(sql`insert into intake.channel_arrivals
    (id, workspace_id, job_id, channel, external_id, status, sha256, file_type, size_bytes, received_at, accepted_at)
    select gen_random_uuid(), ${w1}, ${jobId}, 'email', 'seed-' || ${jobId} || '-' || g, 'filed', 'x', 'pdf', 1,
      ${clock.toISOString()}::timestamptz, ${clock.toISOString()}::timestamptz
    from generate_series(1, ${n}) g`);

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
  workspaces = createWorkspaces(
    app,
    audit,
    () => clock,
    async (ctx, jobId) => assertJobOpen(await jobs.getJob(ctx, jobId)),
    async (ctx) => (await jobs.listJobs(ctx)).map((job) => ({ jobId: job.id, clientId: job.clientId })),
  );
  const sharedKey = new StorageSharedKeyCredential(azurite.getAccountName(), azurite.getAccountKey());
  const storage = new BlobServiceClient(azurite.getBlobEndpoint(), sharedKey);
  for (const name of ['uploads-quarantine', 'cvs', 'evidence']) await storage.createContainer(name);
  jobs = createJobs(workspaces, audit, () => clock);
  const files = createFiles({
    db: app,
    workspaces,
    audit,
    blobs: createBlobStore({ url: azurite.getBlobEndpoint(), sharedKey }),
    malwareScanning: false,
  });
  intake = createIntake(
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
      storeFile: (ctx, file) => {
        if (!inSlot) wrongSide.push('stored outside a slot');
        return files.storeUpload(ctx, { ...file, purpose: 'cv' });
      },
    },
  );
  const settings = {
    clientId: '0190d4a2-0000-7000-8000-00000000c1d0',
    clientSecret: 'client-secret-value',
    callback: 'https://app.credalent.example/api/outlook/callback',
    encryptionKey: Buffer.alloc(32, 9).toString('base64'),
  };
  outlook = createOutlook({ workspaces, audit, jobs, intake, settings, now: () => clock });
  sync = createOutlookSyncHandler({
    workspaces,
    audit,
    jobs,
    intake,
    context: (tx, workspaceId) => channelContextAsSystem(tx, workspaceId, audit),
    mayFile: async (tx, workspaceId, userId, job) =>
      (await recruitsAsSystem(tx, workspaceId, userId)) && (await canInterviewAsSystem(tx, workspaceId, userId, job)),
    slots: async (work) => {
      slotsTaken++;
      inSlot = true;
      try {
        return await work();
      } finally {
        inSlot = false;
      }
    },
    settings,
    origin: 'https://app.credalent.example',
    now: () => clock,
  });
  notifications = createOutlookNotifications({ db: app, encryptionKey: settings.encryptionKey, now: () => clock });
  sweep = createOutlookSweep({ db: app, workspaceIds: async () => [w1, w2], now: () => clock });
  const newWorkspace = async (name: string) =>
    (
      await workspaces.createWorkspace({
        name,
        company: name,
        hiringFocus: 'AI',
        synthetic: true,
        creatorUserId: LAYLA,
      })
    ).id;
  w1 = await newWorkspace('Gulf Talent Partners');
  w2 = await newWorkspace('Meridian Talent');
  await withWorkspace(app, w1, (tx) =>
    tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
      values (${w1}, ${HANA}, 'hiring_owner', 'active'), (${w1}, ${ZAID}, 'recruiter', 'active'),
      (${w1}, ${RANA}, 'recruiter', 'active')`),
  );
  vi.stubGlobal('fetch', microsoft);
  await connect();
});

async function connect(userId = LAYLA) {
  const started = await as(userId, (ctx) => outlook.startOutlookConnect(ctx));
  if (!started) throw new Error('not started');
  const { url, verifier } = started;
  const state = new URL(url).searchParams.get('state') ?? '';
  expect(await outlook.finishOutlookConnect(steps(userId), { state, verifier, code: 'code-value' })).toBe('connected');
}

beforeEach(() => {
  vi.stubGlobal('fetch', microsoft);
  requests = [];
  unreachable = null;
  refusesSubscriptions = false;
  onSubscription = null;
  onContent = async () => {};
  staleLaterPages = false;
  slotsTaken = 0;
  wrongSide = [];
  failsDelete = false;
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await app?.$client.end();
  await admin?.$client.end();
  await Promise.all([pg?.stop(), azurite?.stop()]);
});

describe('Scenario: Preview before import', () => {
  it('lists folders and counts the emails with attachments; nothing is read or imported beyond that', async () => {
    const jobId = await newJob();
    const folderId = folder(email({ name: 'cv.pdf', data: cv() }), email(), email({ name: 'cv.pdf', data: cv() }));
    const listed = await outlook.listOutlookFolders(steps(LAYLA), jobId);
    expect(listed).toMatchObject({ folders: expect.arrayContaining([expect.objectContaining({ id: folderId })]) });
    expect(await outlook.previewOutlookFolder(steps(LAYLA), jobId, folderId)).toEqual({
      name: `Applications ${folderId}`,
      emailsWithAttachments: 2,
      dailyCap: CHANNEL_DAILY_CAP,
    });
    expect(requests.some((u) => u.pathname.includes('/attachments') || u.pathname.endsWith('/delta'))).toBe(false);
    expect(await arrivals(jobId)).toEqual([]);
    expect(await queued(jobId)).toEqual([]);
  });
});

describe('Scenario: Import', () => {
  it('files each PDF and Word attachment held with source Outlook, lists the rest, and reports progress', async () => {
    const jobId = await newJob();
    const folderId = folder(
      email({ name: 'cv.pdf', data: cv() }, { name: 'notes.txt', data: 'synthetic notes' }),
      email({ name: 'logo.png', data: 'png', inline: true }, { name: 'cv.docx', data: `PK\x03\x04 ${cv()}` }),
      email({ name: 'Fwd: an application', type: 'item' }),
      email(),
    );
    expect(await link(jobId, folderId)).toBeNull();
    expect((await card(jobId)).link).toMatchObject({ mine: true, importing: true, total: 3, processed: 0, added: 0 });
    await drain(jobId);
    expect(await applications(jobId)).toEqual([
      { held: true, source: 'outlook' },
      { held: true, source: 'outlook' },
    ]);
    expect((await arrivals(jobId)).filter((a) => a.status === 'review')).toEqual([
      // An attached email's subject is not kept.
      { status: 'review', reason: 'file_type', file_name: 'attached-item' },
      { status: 'review', reason: 'file_type', file_name: 'notes.txt' },
    ]);
    expect((await card(jobId)).link).toMatchObject({
      folderName: `Applications ${folderId}`,
      importing: false,
      processed: 3,
      added: 2,
      listed: 2,
      problem: null,
    });
    // Two pages of two messages, and the queue carries the job's opaque id only.
    expect((await queued(jobId)).map((m) => m.payload)).toEqual([{ jobId }, { jobId }]);
    const [audited] = await rows(sql`select action, after from audit.entry where action = 'intake.channel_enabled'
      and subject_id = ${jobId}`);
    expect(audited?.['after']).toMatchObject({ channel: 'outlook' });
  });
});

describe("the worker's slots (AIV-P1-552)", () => {
  // SAFETY: mutation check: called `steps.read` without `slots` -> this test failed
  it('one is taken for each file stored, and never held while Microsoft is asked', async () => {
    const jobId = await newJob();
    await link(jobId, folder(email({ name: 'cv.pdf', data: cv() }), email({ name: 'cv.pdf', data: cv() })));
    requests = [];
    await drain(jobId);
    expect(requests.length).toBeGreaterThan(0);
    expect(slotsTaken).toBe(2);
    expect(wrongSide).toEqual([]);
  });
});

describe('Scenario: Only the chosen folder', () => {
  // SAFETY: mutation check: read the delta of `inbox` instead of the linked folder -> this test failed
  it('asks for nothing outside it, and never for a body, subject or sender', async () => {
    const jobId = await newJob();
    folder(email({ name: 'other.pdf', data: cv() }));
    const folderId = folder(email({ name: 'cv.pdf', data: cv() }));
    await link(jobId, folderId);
    requests = [];
    await drain(jobId);
    expect(requests.length).toBeGreaterThan(0);
    // The one request elsewhere is the subscription, which names this folder alone.
    expect([...subscriptions.values()].at(-1)?.resource).toBe(`me/mailFolders('${folderId}')/messages`);
    for (const url of requests.filter((u) => u.pathname !== '/v1.0/subscriptions')) {
      expect(url.pathname.startsWith(`/v1.0/me/mailFolders/${folderId}/`)).toBe(true);
      expect(url.search).not.toMatch(/body|subject|from|sender|recipient/i);
      if (!url.pathname.endsWith('$value') && !url.searchParams.has('$skiptoken'))
        expect(url.searchParams.get('$select')).not.toBeNull();
    }
    expect(await applications(jobId)).toHaveLength(1);
  });
});

describe('Scenario: Retry adds nothing twice', () => {
  // SAFETY: mutation check: put a random id in the external id -> this test failed
  it('a repeated delivery and a read from the start file nothing again', async () => {
    const jobId = await newJob();
    await link(jobId, folder(email({ name: 'cv.pdf', data: cv() }), email({ name: 'cv.pdf', data: cv() })));
    await drain(jobId);
    const first = await arrivals(jobId);
    await deliver(jobId);
    await admin.execute(sql`update intake.outlook_links set cursor = null where job_id = ${jobId}`);
    await deliver(jobId);
    expect(await arrivals(jobId)).toEqual(first);
    expect(await applications(jobId)).toHaveLength(2);
  });

  it('a 429 waits its Retry-After, then carries on', async () => {
    const jobId = await newJob();
    await link(jobId, folder(email({ name: 'cv.pdf', data: cv() })));
    unreachable = { status: 429, retryAfter: '120' };
    await drain(jobId);
    const retry = (await queued(jobId)).at(-1);
    expect(new Date(retry?.due ?? 0).getTime() - clock.getTime()).toBe(120_000);
    expect((await card(jobId)).link).toMatchObject({ problem: 'unreachable', added: 0 });
    unreachable = null;
    clock = new Date(clock.getTime() + 120_000);
    await drain(jobId);
    expect((await card(jobId)).link).toMatchObject({ problem: null, added: 1 });
  });
});

describe('the daily cap', () => {
  it('counts the first import: what is over it waits under Needs review', async () => {
    const jobId = await newJob();
    await taken(jobId, CHANNEL_DAILY_CAP - 1);
    await link(jobId, folder(email({ name: 'a.pdf', data: cv() }, { name: 'b.pdf', data: cv() })));
    await drain(jobId);
    expect((await card(jobId)).link).toMatchObject({ added: 1, listed: 1 });
    expect((await arrivals(jobId)).find((a) => a.status === 'review')?.reason).toBe('daily_limit');
  });
});

describe('Scenario Outline: states', () => {
  it('Outlook not connected, unreachable, and a deleted folder', async () => {
    const jobId = await newJob();
    const folderId = folder(email({ name: 'cv.pdf', data: cv() }));
    // SAFETY: mutation check: asked with the folder owner's or a fixed member's connection -> this assertion failed
    // ("another member cannot pick from Layla's mailbox")
    expect(await outlook.listOutlookFolders(steps(ZAID), jobId)).toEqual({ problem: 'not_connected' });
    expect(requests).toEqual([]);
    unreachable = { status: 500 };
    expect(await outlook.listOutlookFolders(steps(LAYLA), jobId)).toEqual({ problem: 'unreachable' });
    unreachable = null;
    expect(await outlook.previewOutlookFolder(steps(LAYLA), jobId, 'gone')).toEqual({ problem: 'folder_gone' });
    await link(jobId, folderId);
    mailbox.delete(folderId);
    await drain(jobId);
    expect((await card(jobId)).link).toMatchObject({ problem: 'folder_gone' });
  });
});

describe('Scenario: Who may link', () => {
  it('a hiring owner is refused everything, before Microsoft is asked', async () => {
    const jobId = await newJob();
    const folderId = folder();
    for (const attempt of [
      () => outlook.listOutlookFolders(steps(HANA), jobId),
      () => outlook.previewOutlookFolder(steps(HANA), jobId, folderId),
      () => link(jobId, folderId, HANA),
      () => as(HANA, (ctx) => outlook.jobOutlook(ctx, jobId)),
      () => as(HANA, (ctx) => outlook.unlinkOutlookFolder(ctx, jobId)),
    ])
      await expect(attempt()).rejects.toThrow(ForbiddenError);
    expect(requests).toEqual([]);
  });

  it('a colleague sees that a folder is linked but not its name, cannot replace it, and may stop it', async () => {
    const jobId = await newJob();
    const folderId = folder();
    await link(jobId, folderId);
    expect((await as(ZAID, (ctx) => outlook.jobOutlook(ctx, jobId))).link).toMatchObject({
      mine: false,
      folderName: null,
    });
    await as(ZAID, (ctx) => outlook.unlinkOutlookFolder(ctx, jobId));
    expect((await card(jobId)).link).toBeNull();
  });

  // SAFETY: mutation check: dropped `onJob` before the mailbox is asked -> this test failed
  it('a recruiter who does not work on the job can neither link it nor read a folder for it', async () => {
    const hers = await newJob();
    const other = await newJob();
    await as(LAYLA, (ctx) =>
      workspaces.createGroup(ctx, { name: 'Falcon Pay desk', leaderUserId: RANA, jobIds: [hers] }),
    );
    const started = await as(RANA, (ctx) => outlook.startOutlookConnect(ctx));
    const state = new URL(started?.url ?? '').searchParams.get('state') ?? '';
    const answer = { state, verifier: started?.verifier ?? '', code: 'code-value' };
    expect(await outlook.finishOutlookConnect(steps(RANA), answer)).toBe('connected');
    const folderId = folder();
    requests = [];
    for (const attempt of [
      () => outlook.listOutlookFolders(steps(RANA), other),
      () => outlook.previewOutlookFolder(steps(RANA), other, folderId),
      () => link(other, folderId, RANA),
    ])
      await expect(attempt()).rejects.toThrow();
    expect(requests).toEqual([]);
    expect((await card(other)).link).toBeNull();
    // Her own job she may link.
    expect(await link(hers, folderId, RANA)).toBeNull();
  });

  // SAFETY: mutation check: accepted any folder id -> this test failed
  it.each(['..', '.', 'a/b', 'x?$select=body'])('%s is not a folder id', async (folderId) => {
    const jobId = await newJob();
    await expect(outlook.previewOutlookFolder(steps(LAYLA), jobId, folderId)).rejects.toThrow();
    await expect(link(jobId, folderId)).rejects.toThrow();
    expect(requests).toEqual([]);
  });

  it('a job has one folder', async () => {
    const jobId = await newJob();
    await link(jobId, folder());
    expect(await link(jobId, folder())).toEqual({ problem: 'already_linked' });
  });
});

/** A job with one unread email in its linked folder. */
const linked = async () => {
  const jobId = await newJob();
  await link(jobId, folder(email({ name: 'cv.pdf', data: cv() })));
  requests = [];
  return jobId;
};

describe('what stops a read', () => {
  it('turned off: nothing more is read', async () => {
    const jobId = await linked();
    await as(LAYLA, (ctx) => intake.setChannel(ctx, { jobId, channel: 'outlook', enabled: false }));
    await drain(jobId);
    expect(requests).toEqual([]);
    expect(await arrivals(jobId)).toEqual([]);
  });

  it('the owner no longer works on the job: nothing is read, and the job says so', async () => {
    const jobId = await linked();
    await admin.execute(sql`update workspaces.member set role = 'hiring_owner' where user_id = ${LAYLA}
      and workspace_id = ${w1}`);
    await drain(jobId);
    await admin.execute(sql`update workspaces.member set role = 'admin' where user_id = ${LAYLA}
      and workspace_id = ${w1}`);
    expect(requests).toEqual([]);
    expect((await card(jobId)).link).toMatchObject({ problem: 'owner_unavailable' });
  });

  it('stopped while it is read: nothing is filed', async () => {
    const jobId = await linked();
    onContent = async () => {
      await as(ZAID, (ctx) => outlook.unlinkOutlookFolder(ctx, jobId));
    };
    await drain(jobId);
    expect(await arrivals(jobId)).toEqual([]);
  });

  it('the job is closed: its mailbox is not opened', async () => {
    const jobId = await linked();
    await admin.execute(sql`update jobs.job set stage = 'closed' where id = ${jobId}`);
    await drain(jobId);
    expect(requests).toEqual([]);
  });

  // SAFETY: mutation check: restarted on any stale answer -> this test failed
  it('a stale answer to a first read waits, rather than asking again at once', async () => {
    const jobId = await linked();
    unreachable = { status: 410 };
    await drain(jobId);
    expect(requests.filter((u) => u.pathname.endsWith('/delta'))).toHaveLength(1);
    expect((await card(jobId)).link).toMatchObject({ problem: 'unreachable' });
    expect(new Date((await queued(jobId)).at(-1)?.due ?? 0).getTime() - clock.getTime()).toBe(300_000);
  });

  // SAFETY: mutation check: published the restart with no delay -> this test failed
  it('a stale later page starts again after a wait, not at once', async () => {
    const jobId = await newJob();
    await link(jobId, folder(...[1, 2, 3].map(() => email({ name: 'cv.pdf', data: cv() }))));
    requests = [];
    staleLaterPages = true;
    await deliver(jobId);
    await deliver(jobId);
    expect(new Date((await queued(jobId)).at(-1)?.due ?? 0).getTime() - clock.getTime()).toBe(300_000);
    expect(await rows(sql`select cursor from intake.outlook_links where job_id = ${jobId}`)).toEqual([
      { cursor: null },
    ]);
  });

  it('an attachment that changed under its id is skipped, and the folder is read on', async () => {
    const jobId = await newJob();
    const changed = email({ name: 'cv.pdf', data: cv() });
    const folderId = folder(changed);
    await link(jobId, folderId);
    await drain(jobId);
    (changed.attachments[0] as Attachment).data = cv();
    mailbox.set(folderId, [changed, email({ name: 'other.pdf', data: cv() })]);
    await as(LAYLA, (ctx) => outlook.unlinkOutlookFolder(ctx, jobId));
    await link(jobId, folderId);
    await drain(jobId);
    expect(await arrivals(jobId)).toHaveLength(2);
    expect((await card(jobId)).link).toMatchObject({ importing: false, problem: null });
  });
});

/** A job whose folder held one CV, filed and then erased with its person. */
async function erased() {
  const jobId = await newJob();
  const folderId = folder(email({ name: 'cv.pdf', data: cv() }));
  await link(jobId, folderId);
  await drain(jobId);
  const [filed] = await rows<{ person_id: string }>(
    sql`select person_id from intake.application where job_id = ${jobId}`,
  );
  await withWorkspace(app, w1, (tx) => personErasure.erase(tx, w1, filed?.person_id ?? ''));
  expect(await applications(jobId)).toEqual([]);
  requests = [];
  return { jobId, folderId };
}
const gone = async (jobId: string) => {
  expect(requests.some((u) => u.pathname.endsWith('$value'))).toBe(true);
  expect(await applications(jobId)).toEqual([]);
  expect(
    await rows(sql`select status, sha256, file_name, file_type, size_bytes, file_id, source_id, accepted_at
    from intake.channel_arrivals where job_id = ${jobId}`),
  ).toEqual([
    {
      status: 'dismissed',
      sha256: '',
      file_name: null,
      file_type: '',
      size_bytes: 0,
      file_id: null,
      source_id: null,
      accepted_at: null,
    },
  ]);
};

describe("Feature: an erased person's CV is not imported again (ADR-034)", () => {
  it('it is not filed again when Microsoft forgets the cursor and the folder is read from the start', async () => {
    const { jobId } = await erased();
    unreachable = { status: 410 };
    await deliver(jobId);
    unreachable = null;
    requests = [];
    await drain(jobId);
    await gone(jobId);
  });

  it('it is not filed again when the folder is linked anew', async () => {
    const { jobId, folderId } = await erased();
    await as(LAYLA, (ctx) => outlook.unlinkOutlookFolder(ctx, jobId));
    await link(jobId, folderId);
    await drain(jobId);
    await gone(jobId);
    expect((await card(jobId)).link).toMatchObject({ added: 0, listed: 0 });
    // The intake itself answers for a tombstone, whatever bytes come under its id.
    const [kept] = await rows<{ external_id: string }>(
      sql`select external_id from intake.channel_arrivals where job_id = ${jobId}`,
    );
    const again = { jobId, channel: 'outlook' as const, externalId: kept?.external_id ?? '', fileName: 'cv.pdf' };
    const answer = as(LAYLA, (ctx) => intake.receiveChannelArrival(ctx, { ...again, data: Buffer.from(cv()) }));
    await expect(answer).resolves.toMatchObject({ status: 'dismissed' });
  });
});

/** No WHERE clause: row-level security alone decides. */
const linksSeenFrom = (workspaceId: string) =>
  withWorkspace(app, workspaceId, (tx) => tx.execute(sql`select job_id from intake.outlook_links`));

/** A linked job whose first import and subscription are done, with its folder's mail and the secret Graph echoes. */
async function following() {
  const jobId = await newJob();
  const folderId = folder(email({ name: 'cv.pdf', data: cv() }));
  await link(jobId, folderId);
  await drain(jobId);
  const [id, made] = [...subscriptions].at(-1) ?? [];
  if (!id || !made) throw new Error('no subscription');
  requests = [];
  return { jobId, folderId, subscriptionId: id, made };
}
const receive = (folderId: string) => mailbox.get(folderId)?.push(email({ name: 'cv.pdf', data: cv() }));
const later = (ms: number) => (clock = new Date(clock.getTime() + ms));
const DAY = 24 * 60 * 60_000;

describe('Scenario: New mail is imported (AIV-P2-175)', () => {
  it('subscribes to the folder with a secret, and a notification files the new CV once', async () => {
    const { jobId, folderId, made } = await following();
    expect(made.notificationUrl).toBe(`https://app.credalent.example/api/webhooks/outlook/${w1}/${jobId}`);
    expect(made.clientState).toHaveLength(43);
    expect(new Date(made.expirationDateTime).getTime() - clock.getTime()).toBe(6 * DAY);
    receive(folderId);
    const before = (await queued(jobId)).length;
    // Graph may say it twice: one read is queued.
    for (let i = 0; i < 2; i++) expect(await notifications.notified(w1, jobId, [made.clientState])).toBe('accepted');
    expect((await queued(jobId)).length).toBe(before + 1);
    later(30_000);
    await drain(jobId);
    expect(await applications(jobId)).toEqual([
      { held: true, source: 'outlook' },
      { held: true, source: 'outlook' },
    ]);
  });

  it('a missed notification is caught by the sweep, filed once', async () => {
    const { jobId, folderId } = await following();
    receive(folderId);
    later(15 * 60_000);
    await sweep();
    await sweep();
    await drain(jobId);
    expect(await applications(jobId)).toHaveLength(2);
    expect(new Set((await queued(jobId)).map((m) => JSON.stringify(m.payload)))).toEqual(
      new Set([JSON.stringify({ jobId })]),
    );
  });

  // SAFETY: mutation check: accepted any clientState -> this test failed
  it('a wrong secret is refused and queues nothing', async () => {
    const mine = await following();
    const other = await following();
    const before = (await queued(mine.jobId)).length;
    for (const states of [['wrong'], [other.made.clientState], [mine.made.clientState, 'wrong'], []])
      expect(await notifications.notified(w1, mine.jobId, states)).toBe('refused');
    expect(await notifications.notified(w2, mine.jobId, [mine.made.clientState])).toBe('refused');
    expect((await queued(mine.jobId)).length).toBe(before);
  });

  it('renews with a day left, and makes a new one where Microsoft forgot it', async () => {
    const { jobId, subscriptionId, made } = await following();
    const first = made.expirationDateTime;
    later(5 * DAY + 60_000);
    await sweep();
    await drain(jobId);
    expect(subscriptions.get(subscriptionId)?.expirationDateTime).not.toBe(first);
    subscriptions.delete(subscriptionId);
    later(6 * DAY);
    await sweep();
    await drain(jobId);
    expect([...subscriptions.keys()].at(-1)).not.toBe(subscriptionId);
    expect((await card(jobId)).link).toMatchObject({ problem: null });
  });

  // SAFETY: mutation check: kept the stored subscription on reconnect -> this test failed
  it('connecting again replaces the subscription, as a renewal would keep its old secret', async () => {
    const { jobId, subscriptionId } = await following();
    await connect();
    expect(subscriptions.has(subscriptionId)).toBe(false);
    await drain(jobId);
    const [stored] = await rows<{ id: string }>(
      sql`select subscription_id as id from intake.outlook_links where job_id = ${jobId}`,
    );
    expect(stored?.id).not.toBe(subscriptionId);
    const made = subscriptions.get(stored?.id ?? '');
    expect(await notifications.notified(w1, jobId, [made?.clientState ?? ''])).toBe('accepted');
  });

  // SAFETY: mutation check: dropped the userId filter in `forgetOutlookSubscriptions` -> this test failed
  it("connecting again leaves a colleague's subscription as it is", async () => {
    await connect(ZAID);
    const jobId = await newJob();
    await link(jobId, folder(email({ name: 'cv.pdf', data: cv() })), ZAID);
    await drain(jobId);
    const stored = () =>
      rows(sql`select subscription_id, subscription_expires_at from intake.outlook_links where job_id = ${jobId}`);
    const before = await stored();
    expect(before).toEqual([expect.objectContaining({ subscription_id: expect.any(String) })]);
    await connect();
    expect(await stored()).toEqual(before);
    await as(ZAID, (ctx) => outlook.disconnectOutlook(ctx));
  });

  // SAFETY: mutation check: removed the catch on `unsubscribe` -> this test failed
  it('connects even when Microsoft fails to delete the old subscription', async () => {
    await following();
    failsDelete = true;
    await connect();
  });

  // SAFETY: mutation check: forgot the expiry as null -> this test failed
  it('a new subscription Microsoft refuses after connecting again says so', async () => {
    const { jobId } = await following();
    refusesSubscriptions = 403;
    await connect();
    await drain(jobId);
    expect((await card(jobId)).link).toMatchObject({ problem: 'reconnect' });
  });
});

describe('Scenario: Sync stops visibly (AIV-P2-175)', () => {
  it('a lapsed subscription that cannot be remade says so, and the sweep still reads the folder', async () => {
    const { jobId, folderId } = await following();
    refusesSubscriptions = 403;
    later(7 * DAY);
    receive(folderId);
    await sweep();
    await drain(jobId);
    expect((await card(jobId)).link).toMatchObject({ problem: 'reconnect', lastCheckedAt: clock });
    expect(await applications(jobId)).toHaveLength(2);
  });

  it.each([429, 503, 500, 409])('a Microsoft answering %i says nothing about reconnecting', async (status) => {
    const { jobId, folderId } = await following();
    refusesSubscriptions = status;
    later(7 * DAY);
    receive(folderId);
    await sweep();
    await drain(jobId);
    expect((await card(jobId)).link).toMatchObject({ problem: null });
    expect(await applications(jobId)).toHaveLength(2);
  });

  it('a failed renewal that has not lapsed keeps reading', async () => {
    const { jobId, folderId } = await following();
    refusesSubscriptions = 403;
    later(5 * DAY + 60_000);
    receive(folderId);
    await sweep();
    await drain(jobId);
    expect((await card(jobId)).link).toMatchObject({ problem: null });
    expect(await applications(jobId)).toHaveLength(2);
  });
});

/** The subscription the job's link holds. */
const stored = async (jobId: string) =>
  (
    await rows<{ subscription_id: string; subscription_expires_at: string }>(
      sql`select subscription_id, subscription_expires_at from intake.outlook_links where job_id = ${jobId}`,
    )
  )[0];

describe('two runs at once', () => {
  // SAFETY: mutation check: saved the subscription guarded on the cursor, as the other writes are -> this test failed
  it('a renewal while another run moved the cursor keeps the live subscription', async () => {
    const { jobId, subscriptionId } = await following();
    later(5 * DAY + 60_000);
    onSubscription = () =>
      admin.execute(sql`update intake.outlook_links set cursor = cursor || '&moved=1' where job_id = ${jobId}`);
    await deliver(jobId);
    expect(subscriptions.has(subscriptionId)).toBe(true);
    const row = await stored(jobId);
    expect(row?.subscription_id).toBe(subscriptionId);
    expect(new Date(row?.subscription_expires_at ?? 0).getTime()).toBe(clock.getTime() + 6 * DAY);
  });

  // SAFETY: mutation check: dropped the unsubscribe of the one not kept -> this test failed
  it('two that both make one leave only the one the link holds', async () => {
    const { jobId, subscriptionId, made } = await following();
    subscriptions.delete(subscriptionId);
    later(6 * DAY);
    onSubscription = () => deliver(jobId);
    await deliver(jobId);
    const live = [...subscriptions].filter(([, s]) => s.notificationUrl === made.notificationUrl).map(([id]) => id);
    expect(live).toEqual([(await stored(jobId))?.subscription_id]);
  });
});

describe('the sweep', () => {
  it('goes on past a workspace that fails', async () => {
    await following();
    const run = createOutlookSweep({ db: app, workspaceIds: async () => ['not-a-workspace', w1], now: () => clock });
    later(15 * 60_000);
    const { links, failed } = await run();
    expect(failed).toBe(1);
    expect(links).toBeGreaterThan(0);
  });
});

describe('Scenario: Turning it off (AIV-P2-175)', () => {
  // SAFETY: mutation check: left the link in place on unlink -> this test failed
  it('removes the subscription, and later mail is not read', async () => {
    const { jobId, folderId, subscriptionId, made } = await following();
    await (
      await as(LAYLA, (ctx) => outlook.unlinkOutlookFolder(ctx, jobId))
    )();
    expect(subscriptions.has(subscriptionId)).toBe(false);
    requests = [];
    receive(folderId);
    const before = (await queued(jobId)).length;
    expect(await notifications.notified(w1, jobId, [made.clientState])).toBe('accepted');
    later(15 * 60_000);
    await sweep();
    expect((await queued(jobId)).length).toBe(before);
    await drain(jobId);
    expect(requests.filter((u) => u.pathname.includes(folderId))).toEqual([]);
  });
});

// SAFETY: mutation check: disabled row-level security in migration 0029 -> this test failed
describe('isolation', () => {
  it('row-level security is forced, and another workspace reads no link', async () => {
    const [flags] = await rows<{ forced: boolean }>(sql`
      select relforcerowsecurity as forced from pg_class where oid = 'intake.outlook_links'::regclass`);
    expect(flags?.forced).toBe(true);
    expect((await linksSeenFrom(w1)).length).toBeGreaterThan(0);
    expect(await linksSeenFrom(w2)).toHaveLength(0);
  });
});

describe('the demo seed reset', () => {
  it('a purge of the synthetic workspace leaves no linked folder and no token', async () => {
    const jobId = await newJob();
    await link(jobId, folder());
    await as(LAYLA, (ctx) => intake.purgeSyntheticApplications(ctx), w1);
    // SAFETY: mutation check: dropped the links delete from `deleteAll` -> this test failed
    expect(await rows(sql`select 1 from intake.outlook_links where workspace_id = ${w1}`)).toEqual([]);
    expect(await rows(sql`select 1 from intake.outlook_connections where workspace_id = ${w1}`)).toEqual([]);
    const started = await as(LAYLA, (ctx) => outlook.startOutlookConnect(ctx));
    const state = new URL(started?.url ?? '').searchParams.get('state') ?? '';
    const answer = { state, verifier: started?.verifier ?? '', code: 'code-value' };
    await outlook.finishOutlookConnect(steps(LAYLA), answer);
  });
});

describe('Scenario: Disconnect', () => {
  it('stops her folder links and turns their switches off; applications stay', async () => {
    const jobId = await newJob();
    await link(jobId, folder(email({ name: 'cv.pdf', data: cv() })));
    await drain(jobId);
    const subscribed = [...subscriptions.keys()].at(-1) ?? '';
    await (
      await as(LAYLA, (ctx) => outlook.disconnectOutlook(ctx))
    )();
    expect(subscriptions.has(subscribed)).toBe(false);
    expect(await rows(sql`select 1 from intake.outlook_links`)).toEqual([]);
    expect(await rows(sql`select enabled from intake.channel_switches where job_id = ${jobId}`)).toEqual([
      { enabled: false },
    ]);
    // SAFETY: mutation check: dropped the switches' audit -> this test failed
    expect(
      await rows(sql`select action from audit.entry where subject_id = ${jobId} and action like 'intake.channel%'
      order by seq`),
    ).toEqual([{ action: 'intake.channel_enabled' }, { action: 'intake.channel_disabled' }]);
    expect(await applications(jobId)).toHaveLength(1);
  });
});
