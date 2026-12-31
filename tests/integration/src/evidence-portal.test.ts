import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { StorageSharedKeyCredential, BlobServiceClient } from '@azure/storage-blob';
import { AzuriteContainer, type StartedAzuriteContainer } from '@testcontainers/azurite';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import type { EvidenceContract, EvidencePortal, PortalAnswer, RecordEvidenceInput } from '@credalent/evidence';
import { createEvidence, createEvidencePortal } from '@credalent/evidence/composition';
import { createBlobStore, createPortalUploads } from '@credalent/files/composition';
import type { WorkspaceContext, WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces, takesAnswersAsSystem } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P1-041, the candidate upload portal, against real PostgreSQL (as the non-owner aivera_app role, and aivera_public
// for the token lookup) and Azurite. Synthetic cast only.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const ALEX = '0190d4a2-0000-7000-8000-00000000a1e1';
const SARA = '0190d4a2-0000-7000-8000-00000000c001';
const HESSA = '0190d4a2-0000-7000-8000-00000000c002';
const OMAR = '0190d4a2-0000-7000-8000-00000000c003';
const DANIEL = '0190d4a2-0000-7000-8000-00000000c004';
const YOUSSEF = '0190d4a2-0000-7000-8000-00000000c005';
const SARA_CAP = '0190d4a2-0000-7000-8000-00000000c006';
const HUDA = '0190d4a2-0000-7000-8000-00000000c007';
// AIV-P1-187: Maria Santos, whose CV's GitHub profile led to qa-suite, all 8 commits hers, capped at Medium.
const MARIA = '0190d4a2-0000-7000-8000-00000000c008';
const NOW = new Date('2026-11-20T09:00:00.000Z');
const JOB = '0190d4a2-0000-7000-8000-000000000b01';
const COST = '0190d4a2-0000-7000-8000-0000000c0e02';
const ARABIC = '0190d4a2-0000-7000-8000-0000000c0e03';
const LLM = '0190d4a2-0000-7000-8000-0000000c0e01';
const MB = 1024 * 1024;

let pg: StartedPostgreSqlContainer;
let azurite: StartedAzuriteContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let evidence: EvidenceContract;
let uploads: ReturnType<typeof createPortalUploads>;
let w1: string;
let w2: string;
let clock = NOW;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${pg.getHost()}:${pg.getPort()}/${pg.getDatabase()}`;
const as = <T>(workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId: ALEX }, workspaceId, fn);

const claim = (candidateId: string, excerpt: string, competencyId: string): RecordEvidenceInput => ({
  candidateId,
  source: { kind: 'cv', label: 'CV', url: null, blobFileId: null, capturedAt: NOW, checkedAt: null, checkMethod: null },
  items: [
    {
      excerpt,
      excerptSpan: 'page 2',
      provenance: 'claim',
      strength: 'supporting',
      limit: 'Synthetic limit statement.',
      competencies: [{ jobId: JOB, competencyId, level: 4 }],
    },
  ],
  synthetic: true,
});

/** The portal as the web app builds it, with the job, candidate and rubric reads stubbed: only the portal is under test. */
const synthetic = async (_code: string, _verifier: string) => ({ accountId: 4242, login: 'Maria-Credalent-Example' });
/** `null` for an app with no GitHub sign-in set up. */
const portal = (exchangeGitHubCode: typeof synthetic | null = synthetic): EvidencePortal =>
  createEvidencePortal({
    db: app,
    ...(exchangeGitHubCode && { exchangeGitHubCode }),
    readPerson: async () => ({ displayName: 'Sara Al Qahtani', unnamed: false, emails: [], phones: [] }),
    readJobTitle: async () => 'Senior AI Engineer',
    readCompetencies: async () => [
      { id: ARABIC, name: 'Arabic language evaluation' },
      { id: COST, name: 'Cost and reliability' },
    ],
    cleanPortalFile: (tx, workspaceId, requestId, fileId) =>
      uploads.isClean({ tx, workspaceId, userId: requestId }, fileId),
    takesAnswers: takesAnswersAsSystem,
    deletePortalFiles: (tx, workspaceId, requestId) => uploads.deleteUploads({ tx, workspaceId, userId: requestId }),
    audit: createAudit(app),
    now: () => clock,
  });

/** A request sent to Sara in `workspaceId`, and its link's token. */
async function sent(workspaceId: string, candidateId: string) {
  const draft = await as(workspaceId, (ctx) => evidence.createDraftRequest(ctx, { candidateId, jobId: JOB }));
  const { portalToken } = await as(workspaceId, (ctx) =>
    evidence.sendRequest(
      ctx,
      draft.id,
      { message: 'Hi, a link please.', reason: 'Synthetic: missing evidence', followUp: false },
      async () => ({
        messageId: crypto.randomUUID(),
      }),
    ),
  );
  return { requestId: draft.id, token: portalToken };
}

const statusOf = async (workspaceId: string, requestId: string) =>
  (await as(workspaceId, (ctx) => evidence.getRequest(ctx, requestId)))?.status;

const events = async (workspaceId: string, requestId: string) =>
  (
    await withWorkspace(app, workspaceId, (tx) =>
      tx.execute<{ type: string }>(
        sql`select type from evidence.outbox where payload->>'requestId' = ${requestId} order by type`,
      ),
    )
  ).map((r) => r.type);

/** `query` as aivera_public, the role the portal's token lookup switches to, with `hash` set as the lookup sets it. */
const asPublic = (query: ReturnType<typeof sql>, hash?: string) =>
  app.transaction(async (tx) => {
    await tx.execute(sql`set local role aivera_public`);
    if (hash) await tx.execute(sql`select set_config('app.portal_token_hash', ${hash}, true)`);
    return tx.execute(query);
  });
const hashOf = (token: string) => createHash('sha256').update(token).digest('hex');

/** Youssef's answer for the cost item: link number `n`. */
const linkNo = (n: number) => answer(COST, { link: `https://work.credalent.example/youssef/${n}` });

/** The browser's steps through the link: the upload ticket, the PUT to Blob storage, then the dev settle. */
async function uploadThrough(token: string, fileName: string, size: number) {
  const scoped = <T>(work: (u: Parameters<typeof uploads.getStatus>[0]) => Promise<T>) =>
    portal().withToken(token, (scope) =>
      work({ tx: scope.tx, workspaceId: scope.workspaceId, userId: scope.request.id }),
    );
  const ticket = await scoped((u) => uploads.requestUpload(u, { fileName, contentType: 'application/pdf', size }, 10));
  const body = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(size - 9, 0x20)]);
  const put = await fetch(ticket?.value.uploadUrl ?? '', {
    method: 'PUT',
    body: new Uint8Array(body),
    headers: { 'x-ms-blob-type': 'BlockBlob', 'x-ms-blob-content-type': 'application/pdf' },
  });
  expect(put.status).toBe(201);
  const fileId = ticket?.value.fileId ?? '';
  expect((await scoped((u) => uploads.complete(u, fileId)))?.value).toBe('clean');
  return fileId;
}

const answer = (competencyId: string, over: Partial<PortalAnswer> = {}): PortalAnswer => ({
  competencyId,
  link: null,
  fileId: null,
  interview: false,
  note: null,
  ...over,
});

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
  app = createDb(urlFor('aivera_app'), { max: 4 });
  const audit = createAudit(app);
  workspaces = createWorkspaces(app, audit);
  evidence = createEvidence(
    workspaces,
    audit,
    () => NOW,
    async (_ctx, candidateId, jobId) =>
      candidateId === MARIA && jobId === JOB ? { jobId: JOB, clientId: null } : null,
  );
  const sharedKey = new StorageSharedKeyCredential(azurite.getAccountName(), azurite.getAccountKey());
  const storage = new BlobServiceClient(azurite.getBlobEndpoint(), sharedKey);
  for (const name of ['uploads-quarantine', 'cvs', 'evidence']) await storage.createContainer(name);
  uploads = createPortalUploads({
    db: app,
    blobs: createBlobStore({ url: azurite.getBlobEndpoint(), sharedKey }),
    malwareScanning: false,
  });
  const create = async (name: string) =>
    (await workspaces.createWorkspace({ name, company: name, hiringFocus: 'AI', synthetic: true, creatorUserId: ALEX }))
      .id;
  w1 = await create('Demo hiring team');
  w2 = await create('Gulf Talent Partners');
  // Sara and Hessa have two open claims in each workspace; Omar, Daniel and Youssef one each.
  for (const w of [w1, w2])
    await as(w, async (ctx) => {
      for (const person of [SARA, HESSA]) {
        await evidence.recordEvidence(ctx, claim(person, 'built a Gulf Arabic evaluation set', ARABIC));
        await evidence.recordEvidence(ctx, claim(person, 'cut cost per request by 40%', COST));
      }
      for (const person of [OMAR, DANIEL, YOUSSEF, SARA_CAP])
        await evidence.recordEvidence(ctx, claim(person, 'ran the support desk on a model', COST));
    });
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await Promise.all([pg?.stop(), azurite?.stop()]);
});

describe('Feature: Candidate evidence upload portal', () => {
  it('request_answer is owned by aivera_migrator with row-level security enabled and forced', async () => {
    const [row] = await admin.execute<{ owner: string; rls: boolean; forced: boolean }>(sql`
      select t.tableowner as owner, c.relrowsecurity as rls, c.relforcerowsecurity as forced
      from pg_tables t join pg_class c on c.oid = 'evidence.request_answer'::regclass
      where t.schemaname = 'evidence' and t.tablename = 'request_answer'`);
    expect(row).toEqual({ owner: 'aivera_migrator', rls: true, forced: true });
  });

  // SAFETY: mutation check: removed `set local role aivera_public` from findToken -> this test failed (the link opened nothing)
  it('Scenario: Opening the link: her two items only, and the request is marked "opened", once', async () => {
    clock = NOW;
    const { requestId, token } = await sent(w1, SARA);
    const view = await portal().openPortal(token);
    expect(view).toEqual({
      jobTitle: 'Senior AI Engineer',
      candidateName: 'Sara Al Qahtani',
      // AIV-P1-783: the recruiter's message as sent, which a copied link does not carry.
      message: 'Hi, a link please.',
      items: [
        {
          competencyId: COST,
          itemId: expect.any(String),
          names: ['Cost and reliability'],
          claim: 'cut cost per request by 40%',
          listedProfile: false,
          ask: false,
          link: false,
        },
        {
          competencyId: ARABIC,
          itemId: expect.any(String),
          names: ['Arabic language evaluation'],
          claim: 'built a Gulf Arabic evaluation set',
          listedProfile: false,
          ask: false,
          link: false,
        },
        // The heavier competency first, not the stored order (AIV-P1-689).
      ].toReversed(),
      answers: [],
      // AIV-P2-163: no question of the recruiter's own on this request.
      questions: [],
      questionAnswers: [],
      // No "Practical facts" block on this request (AIV-P2-163).
      facts: [],
      answered: false,
      confirmLogin: false,
      login: null,
    });
    // Scenario: Nothing beyond the request is visible: no score, ranking, recruiter or other candidate in the view.
    expect(JSON.stringify(view)).not.toMatch(/Omar|support desk|score|rank|alex/i);
    expect(await statusOf(w1, requestId)).toBe('opened');
    // A second view changes nothing and writes no second event.
    expect(await portal().openPortal(token)).not.toBeNull();
    expect(await events(w1, requestId)).toEqual(['EvidenceRequestOpened.v1', 'EvidenceRequestSent.v1']);
  });

  it('Scenario: Save and finish later: the saved link is there when she opens the link again; nothing is answered', async () => {
    clock = NOW;
    const { requestId, token } = await sent(w2, SARA);
    const link = 'https://work.credalent.example/sara/gulf-arabic-eval';
    expect(await portal().saveAnswers(token, [answer(ARABIC, { link })], false)).toBe('saved');
    expect((await portal().openPortal(token))?.answers).toEqual([answer(ARABIC, { link })]);
    expect(await statusOf(w2, requestId)).toBe('opened');
  });

  it('Scenario: Sharing a link and a file: a 3 MB PDF uploaded through the link is sent; the link takes nothing after', async () => {
    clock = NOW;
    const { requestId, token } = await sent(w1, OMAR);
    const fileId = await uploadThrough(token, 'cost-dashboard.pdf', 3 * MB);
    expect(await portal().saveAnswers(token, [answer(COST, { fileId })], true)).toBe('sent');
    expect(await statusOf(w1, requestId)).toBe('answered');
    expect(await events(w1, requestId)).toContain('EvidenceRequestAnswered.v1');
    // Used up: the same link now opens only as sent (AIV-P1-042: "Delete what I sent") and takes nothing; a second send
    // is told it went already.
    expect((await portal().openPortal(token))?.answered).toBe(true);
    expect(await portal().saveAnswers(token, [answer(COST, { fileId })], true)).toBe('answered');
  });

  it('Scenario: Choosing to discuss in the interview: that item needs no link or file, and the request counts as answered', async () => {
    clock = NOW;
    const { requestId, token } = await sent(w1, HESSA);
    const interview = answer(ARABIC, { interview: true });
    // Every other item still needs something: nothing is saved and nothing is answered.
    expect(await portal().saveAnswers(token, [interview], true)).toBe('incomplete');
    expect((await portal().openPortal(token))?.answers).toEqual([]);
    const link = answer(COST, { link: 'https://work.credalent.example/hessa/cost' });
    expect(await portal().saveAnswers(token, [interview, link], true)).toBe('sent');
    expect(await statusOf(w1, requestId)).toBe('answered');
  });

  // SAFETY: mutation check: cleanPortalFile answered true for any file -> this test failed
  it("an item or a file that is not this request's own is refused, and nothing is saved", async () => {
    clock = NOW;
    const mine = await sent(w1, DANIEL);
    const other = await sent(w1, YOUSSEF);
    const othersFile = await uploadThrough(other.token, 'not-mine.pdf', MB);
    expect(await portal().saveAnswers(mine.token, [answer(COST, { fileId: othersFile })], false)).toBe('invalid');
    expect(await portal().saveAnswers(mine.token, [answer(LLM, { interview: true })], false)).toBe('invalid');
    expect((await portal().openPortal(mine.token))?.answers).toEqual([]);
  });

  // SAFETY: mutation check: dropped the expiry comparison from portalOpen -> this test failed
  it('Scenario: Expired or wrong link: an unknown or expired token opens nothing and records nothing', async () => {
    const { requestId, token } = await sent(w2, OMAR);
    clock = new Date(NOW.getTime() + 31 * 86_400_000);
    expect(await portal().openPortal(token)).toBeNull();
    expect(await portal().saveAnswers(token, [answer(COST, { interview: true })], true)).toBeNull();
    clock = NOW;
    expect(await portal().openPortal('A'.repeat(43))).toBeNull();
    expect(await statusOf(w2, requestId)).toBe('sent');
  });

  it('Scenario: File too large: a 25 MB upload is refused before anything is stored', async () => {
    clock = NOW;
    const { token } = await sent(w2, HESSA);
    await expect(uploadThrough(token, 'too-large.pdf', 25 * MB)).rejects.toMatchObject({
      name: 'FileError',
      code: 'limits.evidence',
    });
    const [row] = await withWorkspace(app, w2, (tx) =>
      tx.execute<{ n: number }>(sql`select count(*)::int as n from files.file where file_name = 'too-large.pdf'`),
    );
    expect(row?.n).toBe(0);
  });

  // SAFETY: mutation check: request_answer_tenant_isolation set to USING (true) in migration 0036 -> this test failed
  it('a saved answer is not visible from another workspace, even with no WHERE clause', async () => {
    const counts = await Promise.all(
      [w1, w2].map(async (w) => {
        const [row] = await withWorkspace(app, w, (tx) =>
          tx.execute<{ n: number }>(sql`select count(*)::int as n from evidence.request_answer`),
        );
        return row?.n;
      }),
    );
    // W1 holds Omar's and Hessa's sent answers; W2 Sara's saved link only.
    expect(counts).toEqual([3, 1]);
  });

  // AIV-P1-783: a request sent before one line was asked once, stored with a part and the whole of it as two items.
  // SAFETY: mutation check: joined a part to its whole in claimGroups -> this test failed (one item, one answer left)
  it('a request sent with one line as two items keeps both, and every answer saved on them, through a save and the send', async () => {
    clock = NOW;
    const open = await as(w1, (ctx) => evidence.getOpenRequest(ctx, SARA, JOB));
    if (open) await as(w1, (ctx) => evidence.closeRequest(ctx, open.id));
    const { requestId, token } = await sent(w1, SARA);
    const whole = 'Rebuilt the nightly export so that finance could close the month earlier.';
    await withWorkspace(app, w1, (tx) =>
      tx.execute(sql`update evidence.request_item
        set claim = case when competency_id = ${COST} then ${whole} else 'Rebuilt the nightly export' end
        where request_id = ${requestId}`),
    );
    const saved = [
      answer(ARABIC, { note: 'I wrote the export job.' }),
      answer(COST, { link: 'https://work.credalent.example/sara/export' }),
    ];
    const kept = async () => (await portal().openPortal(token))?.answers ?? [];
    expect(await portal().saveAnswers(token, saved, false)).toBe('saved');
    expect((await portal().openPortal(token))?.items.map((i) => i.competencyId).toSorted()).toEqual(
      [ARABIC, COST].toSorted(),
    );
    // As the page saves and sends what it opened with.
    expect(await portal().saveAnswers(token, await kept(), false)).toBe('saved');
    expect(await portal().saveAnswers(token, await kept(), true)).toBe('sent');
    const left = await kept();
    expect(left).toHaveLength(2);
    expect(left).toEqual(expect.arrayContaining(saved.map((a) => expect.objectContaining(a))));
  });

  // 42501: insufficient_privilege.
  it("aivera_public reads only the token columns: never the request, its items, or the token row's other columns", async () => {
    await expect(asPublic(sql`select created_at from evidence.portal_token`)).rejects.toThrow(/42501/);
    await expect(asPublic(sql`select id from evidence.request`)).rejects.toThrow(/42501/);
    await expect(asPublic(sql`select claim from evidence.request_item`)).rejects.toThrow(/42501/);
  });

  // SAFETY: mutation check: portal_token_public_read put back to USING (current_user = 'aivera_public') in migration 0036 -> this test failed
  it('aivera_public cannot list the links: with no hash set it sees no row, with a hash only that one', async () => {
    const { requestId, token } = await sent(w2, DANIEL);
    const count = sql`select count(*)::int as n, min(request_id::text) as id from evidence.portal_token`;
    expect([...(await asPublic(count))]).toEqual([{ n: 0, id: null }]);
    expect([...(await asPublic(count, hashOf(token)))]).toEqual([{ n: 1, id: requestId }]);
    expect([...(await asPublic(count, hashOf('A'.repeat(43))))]).toEqual([{ n: 0, id: null }]);
  });

  // SAFETY: mutation check: dropped `forUpdate` from the portal's write lock (scoped(token, true, ...)) -> this test failed
  it('two sends at once: one is sent, the other is told it was answered already, and nothing is overwritten', async () => {
    clock = NOW;
    const { requestId, token } = await sent(w2, YOUSSEF);
    const outcomes = await Promise.all([1, 2].map((n) => portal().saveAnswers(token, [linkNo(n)], true)));
    expect(outcomes.toSorted()).toEqual(['answered', 'sent']);
    const [saved] = await withWorkspace(app, w2, (tx) =>
      tx.execute<{ link: string }>(sql`select link from evidence.request_answer where request_id = ${requestId}`),
    );
    expect(saved?.link).toBe(linkNo(outcomes[0] === 'sent' ? 1 : 2).link);
    // A later "Save and finish later" from another tab overwrites nothing either.
    expect(await portal().saveAnswers(token, [linkNo(3)], false)).toBe('answered');
    expect(await statusOf(w2, requestId)).toBe('answered');
  });

  // SAFETY: mutation check: removed the countUploads check from createPortalUploads.requestUpload -> this test failed
  it('a link uploads at most its cap of files: the next is refused with too_many and stores nothing', async () => {
    clock = NOW;
    const { token } = await sent(w2, SARA_CAP);
    const ask = (fileName: string) =>
      portal().withToken(token, (scope) =>
        uploads.requestUpload(
          { tx: scope.tx, workspaceId: scope.workspaceId, userId: scope.request.id },
          { fileName, contentType: 'application/pdf', size: MB },
          2,
        ),
      );
    await ask('one.pdf');
    await ask('two.pdf');
    await expect(ask('three.pdf')).rejects.toMatchObject({ name: 'FileError', code: 'too_many' });
    const [row] = await withWorkspace(app, w2, (tx) =>
      tx.execute<{ n: number }>(sql`select count(*)::int as n from files.file where file_name = 'three.pdf'`),
    );
    expect(row?.n).toBe(0);
  });

  // SAFETY: mutation check: takesAnswersAsSystem answered for `active` only -> this test failed
  it("AIV-P2-037: a suspended workspace's link still takes the candidate's answer; a rejected one opens nothing", async () => {
    clock = NOW;
    const w3 = (
      await workspaces.createWorkspace({
        name: 'Paused hiring team',
        company: 'Paused hiring team',
        hiringFocus: 'AI',
        synthetic: true,
        creatorUserId: ALEX,
      })
    ).id;
    await as(w3, (ctx) => evidence.recordEvidence(ctx, claim(OMAR, 'ran the support desk on a model', COST)));
    const { token } = await sent(w3, OMAR);
    expect(await portal().openPortal(token)).not.toBeNull();
    await admin.execute(sql`update workspaces.workspace set status = 'suspended' where id = ${w3}`);
    expect(await portal().openPortal(token)).not.toBeNull();
    expect(await portal().saveAnswers(token, [answer(COST, { interview: true })], true)).toBe('sent');
    await admin.execute(sql`update workspaces.workspace set status = 'rejected' where id = ${w3}`);
    expect(await portal().openPortal(token)).toBeNull();
  });
});

// Last: its answers would change the row counts the isolation test above reads.
describe('Feature: One ask per claim (AIV-P1-172)', () => {
  // AIV-P1-172 "A claim that maps to two competencies is asked once".
  // SAFETY: mutation check: dropped spreadAnswers from the portal's answer check -> this test failed (incomplete)
  it("Scenario: a claim on two competencies is one item naming both, and Huda's one answer covers both", async () => {
    clock = NOW;
    const rag = 'built and ran the retrieval-augmented support assistant';
    const input = claim(HUDA, rag, COST);
    await as(w1, (ctx) =>
      evidence.recordEvidence(ctx, {
        ...input,
        items: input.items.map((item) => ({
          ...item,
          competencies: [...(item.competencies ?? []), { jobId: JOB, competencyId: ARABIC, level: 4 }],
        })),
      }),
    );
    const { requestId, token } = await sent(w1, HUDA);
    const view = await portal().openPortal(token);
    expect(view?.items).toEqual([
      {
        competencyId: expect.any(String),
        itemId: expect.any(String),
        names: expect.arrayContaining(['Cost and reliability', 'Arabic language evaluation']),
        claim: rag,
        listedProfile: false,
        ask: false,
        link: false,
      },
    ]);
    const first = view?.items[0]?.competencyId ?? '';
    const link = 'https://work.credalent.example/huda/assistant';
    expect(await portal().saveAnswers(token, [answer(first, { link })], true)).toBe('sent');
    expect(await statusOf(w1, requestId)).toBe('answered');
  });
});

/** Maria's request as stored: the login she confirmed and the source it asks about (AIV-P1-187). */
const stored = async (workspaceId = w1) => [
  ...(await withWorkspace(app, workspaceId, (tx) =>
    tx.execute<{ login: string | null; source: string | null }>(
      sql`select confirmed_login as login, login_source_id as source from evidence.request where candidate_id = ${MARIA}`,
    ),
  )),
];

// The scenarios run in order on one request: drafted, sent, answered, then deleted and closed.
describe('Feature: The candidate proves control of a GitHub account (AIV-P2-111)', () => {
  let sourceId = '';
  let requestId = '';
  let token = '';
  beforeAll(async () => {
    // A CV-profile read of qa-suite, measured as the worker would: 8 of 8 commits the candidate's, no login supplied.
    ({ sourceId } = await as(w1, (ctx) =>
      evidence.requestRepositoryRead(ctx, {
        candidateId: MARIA,
        url: 'https://github.com/maria-credalent-example/qa-suite',
        githubLogin: null,
        emails: ['maria.santos@example.com'],
        synthetic: true,
        via: 'cv_profile',
      }),
    ));
    await admin.execute(sql`update evidence.repository_read set status = 'read', total_commits = 8,
      authored_commits = 8, generated_only_commits = 0, generated_checked = 8, commits_truncated = false
      where source_id = ${sourceId}`);
  });

  it('Scenario: The draft asks for the login, naming the source only; sending is audited without it', async () => {
    const draft = await as(w1, (ctx) => evidence.createDraftRequest(ctx, { candidateId: MARIA, jobId: JOB }));
    requestId = draft.id;
    expect(draft).toMatchObject({ items: [], loginSourceId: sourceId });
    const [made] = await as(w1, (ctx) =>
      evidence.sendRequests(ctx, [
        {
          requestId,
          message: 'Hi Maria, please confirm your login.',
          reason: 'Synthetic: missing evidence',
          followUp: false,
          channel: 'link',
        },
      ]),
    );
    token = made?.portalToken ?? '';
    const entries = await createAudit(app).listFor(w1, { type: 'evidence_request', id: requestId });
    expect(entries.map((e) => e.action)).toEqual(['evidence_request.created', 'evidence_request.sent']);
    expect(entries[0]?.after).toMatchObject({ confirmLogin: true });
    expect(JSON.stringify(entries)).not.toContain('maria-credalent-example');
    expect((await portal().openPortal(token))?.confirmLogin).toBe(true);
  });

  const begin = async () => (await portal().startGitHubProof(token)) ?? '';
  const finish = (state: string, code: string | null = 'synthetic') =>
    portal().finishGitHubProof(token, state, code, 'verifier');
  it('rejects unknown, replaced and expired states without recording a login', async () => {
    expect(await finish('x'.repeat(43))).toBe('expired');
    const old = await begin();
    const current = await begin();
    expect(current).toMatch(/^[a-zA-Z0-9_-]{43}$/);
    expect(await finish(old)).toBe('expired');
    const before = clock;
    try {
      clock = new Date(before.getTime() + 660000);
      expect(await finish(current)).toBe('expired');
    } finally {
      clock = before;
    }
    expect(await portal().saveAnswers(token, [], true)).toBe('incomplete');
  });
  // SAFETY: mutation check: dropped `p.canProve &&` from saveAnswers' proof check -> this test failed ('incomplete')
  it('where GitHub sign-in is not set up, she can still send, and no login is recorded', async () => {
    expect(await portal(null).saveAnswers(token, [], true)).toBe('sent');
    expect(await stored()).toEqual([{ login: null, source: sourceId }]);
    await admin.execute(sql`update evidence.request set status='opened' where id=${requestId}`);
  });
  // SAFETY: mutation check: dropped isNull(state.usedAt) from proofStore.consume -> this test and the concurrent one failed
  it('cancelling consumes the state and leaves the item open', async () => {
    const state = await begin();
    expect(await finish(state, null)).toBe('cancelled');
    expect(await finish(state)).toBe('expired');
    expect(await stored()).toEqual([{ login: null, source: sourceId }]);
  });
  it('rechecks closure after exchange and refuses an already closed link', async () => {
    const state = await begin();
    const call = portal(async () => {
      await admin.execute(sql`update evidence.request set status='closed' where id=${requestId}`);
      return { accountId: 4242, login: 'maria-credalent-example' };
    });
    try {
      expect(await call.finishGitHubProof(token, state, 'synthetic', 'verifier')).toBe('expired');
      expect(await finish(state)).toBe('expired');
      expect(await stored()).toEqual([{ login: null, source: sourceId }]);
    } finally {
      await admin.execute(sql`update evidence.request set status='opened' where id=${requestId}`);
    }
  });
  it('records one GitHub proof under concurrent callbacks, audits only IDs and sends through the normal path', async () => {
    const state = await begin();
    expect((await Promise.all([finish(state), finish(state)])).toSorted()).toEqual(['expired', 'proven']);
    const entries = await createAudit(app).listFor(w1, { type: 'evidence_request', id: requestId });
    expect(entries.filter((e) => e.action === 'github_login.proven')).toMatchObject([
      { actor: { type: 'system' }, after: { candidateId: MARIA, requestId } },
    ]);
    expect(JSON.stringify(entries)).not.toContain('maria-credalent-example');
    expect(await as(w1, (ctx) => evidence.getGitHubProofs(ctx, MARIA, JOB))).toMatchObject([
      { login: 'maria-credalent-example', accountId: 4242, requestId },
    ]);
    expect(await as(w1, (ctx) => evidence.getGitHubProofs(ctx, MARIA, LLM))).toEqual([]);
    expect((await portal().openPortal(token))?.login).toBe('maria-credalent-example');
    // The proof asks for her evidence to be read and mapped again, marked so the score change says why (AIV-P2-112).
    expect(
      await withWorkspace(app, w1, (tx) =>
        tx.execute(sql`select 1 from evidence.outbox
          where type = 'EvidenceRecorded.v1' and payload->>'githubProven' = 'true'`),
      ),
    ).toHaveLength(1);
    expect(await portal().saveAnswers(token, [], true)).toBe('sent');
    expect(await stored()).toEqual([{ login: 'maria-credalent-example', source: sourceId }]);
  });
  // SAFETY: mutation check: github_proof_tenant_isolation USING (true) WITH CHECK (true) -> this test failed
  it('isolates proof and state without a repository filter and forbids direct proof changes', async () => {
    const unfiltered = (workspaceId: string) =>
      withWorkspace(app, workspaceId, (tx) =>
        tx.execute(
          sql`select request_id from evidence.github_proof union all select request_id from evidence.github_proof_state`,
        ),
      );
    expect(await unfiltered(w1)).toHaveLength(2);
    expect(await unfiltered(w2)).toHaveLength(0);
    await expect(
      withWorkspace(app, w1, (tx) => tx.execute(sql`update evidence.github_proof set login='other-credalent-example'`)),
    ).rejects.toThrow();
    await expect(withWorkspace(app, w1, (tx) => tx.execute(sql`delete from evidence.github_proof`))).rejects.toThrow();
  });

  // AIV-P1-459: had no commit been matched to her, her confirmed login (above) would not make the read count either.
  it('Scenario: Confirming the login does not make unmatched commits count', async () => {
    await admin.execute(sql`update evidence.repository_read set authored_commits = 0, generated_checked = 0
      where source_id = ${sourceId}`);
    try {
      expect(await stored()).toEqual([{ login: 'maria-credalent-example', source: sourceId }]);
      expect(await as(w1, (ctx) => evidence.getRepositoryRead(ctx, sourceId))).toMatchObject({
        authorship: 'unmatched',
        strengthCap: null,
      });
    } finally {
      await admin.execute(sql`update evidence.repository_read set authored_commits = 8, generated_checked = 8
        where source_id = ${sourceId}`);
    }
  });

  it('the database refuses a login GitHub would, and one on a request that asks for none', async () => {
    await expect(
      withWorkspace(app, w1, (tx) =>
        tx.execute(sql`update evidence.request set confirmed_login = 'Maria--X' where id = ${requestId}`),
      ),
    ).rejects.toThrow('request_confirmed_login_check');
    await expect(
      withWorkspace(app, w1, (tx) =>
        tx.execute(sql`update evidence.request set login_source_id = null where id = ${requestId}`),
      ),
    ).rejects.toThrow('request_confirmed_login_check');
  });

  it('Scenario: The login never leaves the database: no outbox event of the request carries it', async () => {
    const payloads = await withWorkspace(app, w1, (tx) =>
      tx.execute<{ type: string; payload: unknown }>(
        sql`select type, payload from evidence.outbox where payload->>'requestId' = ${requestId}`,
      ),
    );
    expect([...payloads].map((r) => r.type)).toContain('EvidenceRequestAnswered.v1');
    expect(JSON.stringify([...payloads])).not.toContain('maria-credalent-example');
  });

  // SAFETY: mutation check: removed the setConfirmedLogin(…, null) call from deleteSubmission -> this test failed (the login stayed)
  it('"Delete what I sent" deletes the login she confirmed, even when it is all she sent', async () => {
    expect(await portal().deleteSubmission(token)).toBe('deleted');
    expect(await as(w1, (ctx) => evidence.getGitHubProofs(ctx, MARIA, JOB))).toEqual([]);
    expect(await stored()).toEqual([{ login: null, source: sourceId }]);
  });

  // SAFETY: mutation check: removed `await authorize(ctx, 'candidate.create')` from createDraftRequest -> this test failed (the hiring owner made a draft)
  it('Scenario: A hiring owner cannot ask for the login (requests are for admins and recruiters): refused, no request made', async () => {
    const CAMILLE = '0190d4a2-0000-7000-8000-00000000a1e9';
    await admin.execute(
      sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${w1}, ${CAMILLE}, 'hiring_owner', 'active')`,
    );
    await as(w1, (ctx) => evidence.closeRequest(ctx, requestId));
    await expect(
      workspaces.withWorkspace({ userId: CAMILLE }, w1, (ctx) =>
        evidence.createDraftRequest(ctx, { candidateId: MARIA, jobId: JOB }),
      ),
    ).rejects.toThrow('Forbidden');
    expect((await stored()).length).toBe(1);
  });

  // SAFETY: mutation check: ALTER POLICY request_tenant_isolation USING (true) WITH CHECK (true) -> this test failed (W2 read Maria's request)
  it('Scenario: Another workspace reads neither the request nor the read, with the repository filter removed', async () => {
    expect(await stored(w2)).toEqual([]);
    expect([
      ...(await withWorkspace(app, w2, (tx) =>
        tx.execute(sql`select source_id from evidence.repository_read where source_id = ${sourceId}`),
      )),
    ]).toEqual([]);
  });

  const redraft = async () => {
    await admin.execute(sql`update evidence.request set status = 'closed' where id = ${requestId}`);
    // A proven read asks for nothing, so the next draft is made while the read names an account nobody proved.
    const url = (owner: string) =>
      admin.execute(sql`update evidence.repository_read set url = ${`https://github.com/${owner}/qa-suite`}
        where source_id = ${sourceId}`);
    await url('unproven-credalent-example');
    const draft = await as(w1, (ctx) => evidence.createDraftRequest(ctx, { candidateId: MARIA, jobId: JOB }));
    await url('maria-credalent-example');
    const [made] = await as(w1, (ctx) =>
      evidence.sendRequests(ctx, [
        {
          requestId: draft.id,
          message: 'Hi Maria, please confirm your login.',
          reason: 'Synthetic: missing evidence',
          followUp: false,
          channel: 'link',
        },
      ]),
    );
    requestId = draft.id;
    token = made?.portalToken ?? '';
  };
  const signInAs = async (login: string) => {
    const state = await begin();
    return portal(async () => ({ accountId: 4242, login })).finishGitHubProof(token, state, 'synthetic', 'verifier');
  };

  it('a renamed GitHub account is proven again under its new login', async () => {
    await redraft();
    expect(await signInAs('maria-credalent-example')).toBe('proven');
    await redraft();
    expect(await signInAs('maria-santos-credalent-example')).toBe('proven');
    expect((await proofs()).toSorted()).toEqual([
      [4242, 'maria-credalent-example'],
      [4242, 'maria-santos-credalent-example'],
    ]);
  });

  // SAFETY: mutation check: remove() deleted only this request's sign-in state -> this test and the next failed
  it('"Delete what I sent" removes every proof of the account it proved, those of earlier requests too', async () => {
    expect(await portal().saveAnswers(token, [], true)).toBe('sent');
    expect(await portal().deleteSubmission(token)).toBe('deleted');
    expect(await proofs()).toEqual([]);
    expect(await as(w1, (ctx) => evidence.getRepositoryRead(ctx, sourceId))).toMatchObject({ strengthCap: 'medium' });
    expect((await stored()).every((r) => r.login === null)).toBe(true);
    await redraft();
    expect(await signInAs('maria-credalent-example')).toBe('proven');
    expect(await portal().saveAnswers(token, [], true)).toBe('sent');
  });

  it('deleting a sign-in state takes its proof with it, though the app may not delete a proof', async () => {
    const count = async () =>
      (await withWorkspace(app, w1, (tx) => tx.execute(sql`select 1 from evidence.github_proof`))).length;
    const before = await count();
    await withWorkspace(app, w1, (tx) =>
      tx.execute(sql`delete from evidence.github_proof_state where request_id = ${requestId}`),
    );
    expect(await count()).toBe(before - 1);
    // Proven again for the scenarios below.
    await redraft();
    expect(await signInAs('maria-credalent-example')).toBe('proven');
    expect(await portal().saveAnswers(token, [], true)).toBe('sent');
  });

  // SAFETY: mutation check: remove() left reads that took the proof login as they were -> this test failed
  it('deleting also clears the login a read took from the proof, so a different account can settle it', async () => {
    const read = async () =>
      (
        await withWorkspace(app, w1, (tx) =>
          tx.execute(sql`select github_login, login_matched, login_from_proof from evidence.repository_read
            where source_id = ${sourceId}`),
        )
      )[0];
    // As the worker stores a re-read the proof settled.
    await admin.execute(sql`update evidence.repository_read set github_login = 'maria-credalent-example',
      login_matched = true, login_from_proof = true where source_id = ${sourceId}`);
    expect(await portal().deleteSubmission(token)).toBe('deleted');
    expect(await read()).toEqual({ github_login: null, login_matched: false, login_from_proof: false });
    await redraft();
    expect(await signInAs('maria-credalent-example')).toBe('proven');
    expect(await portal().saveAnswers(token, [], true)).toBe('sent');
  });

  // SAFETY: mutation check: one proof row per request (unique index on workspace and request) -> this test failed
  it('a request a merge left on the other record can prove again', async () => {
    await redraft();
    expect(await signInAs('maria-credalent-example')).toBe('proven');
    // As a duplicate merge moves a proof, leaving this request on the record it was made for.
    await admin.execute(sql`update evidence.github_proof set candidate_id = ${HUDA} where candidate_id = ${MARIA}`);
    expect((await portal().openPortal(token))?.login).toBeNull();
    clock = new Date(clock.getTime() + 1000);
    try {
      expect(await signInAs('maria-credalent-example')).toBe('proven');
      expect((await portal().openPortal(token))?.login).toBe('maria-credalent-example');
      // Each sign-in asks for its own re-score: the second is not swallowed by the first one's key.
      const asked = await withWorkspace(app, w1, (tx) =>
        tx.execute(sql`select id from evidence.outbox where dedupe_key like ${`proof:${requestId}%`}
          and occurred_at = ${clock.toISOString()}`),
      );
      expect(asked).toHaveLength(1);
      expect(await portal().saveAnswers(token, [], true)).toBe('sent');
    } finally {
      clock = NOW;
    }
  });
});

const proofs = async () =>
  (await as(w1, (ctx) => evidence.getGitHubProofs(ctx, MARIA, JOB))).map((p) => [p.accountId, p.login]);

/** The upload page's branding for a link, as the web app reads it (AIV-P2-079). */
const brandOf = (token: string) =>
  portal().readAsLink(token, ({ tx, workspaceId }) => workspaces.getBranding({ tx, workspaceId }));

// AIV-P2-079: the upload page's branding is the link's own workspace's, read only while the link opens the page.
describe('Feature: Branded candidate pages (AIV-P2-079)', () => {
  const NADIA = '0190d4a2-0000-7000-8000-00000000c009';
  const TARIQ = '0190d4a2-0000-7000-8000-00000000c00a';
  const LOGO = '0190d4a2-0000-7000-8000-000000002079';

  it("Scenario: The upload page: a live link reads its own workspace's branding, and keeps it once sent", async () => {
    clock = NOW;
    await as(w2, (ctx) =>
      workspaces.saveBranding(ctx, {
        name: 'Gulf Talent Partners',
        accent: 'teal',
        logoFileId: LOGO,
        brandColor: null,
      }),
    );
    await as(w2, (ctx) => evidence.recordEvidence(ctx, claim(NADIA, 'ran the support desk on a model', COST)));
    const { requestId, token } = await sent(w2, NADIA);
    expect((await brandOf(token))?.value).toEqual({
      name: 'Gulf Talent Partners',
      accent: 'teal',
      logoFileId: LOGO,
      brandColor: null,
    });
    // Reading the branding records nothing: the request is still only sent.
    expect(await statusOf(w2, requestId)).toBe('sent');
    expect(await portal().saveAnswers(token, [answer(COST, { interview: true })], true)).toBe('sent');
    expect((await brandOf(token))?.value.accent).toBe('teal');
    // A workspace that saved none reads its own name on the default accent, with no logo.
    await as(w1, (ctx) => evidence.recordEvidence(ctx, claim(TARIQ, 'ran the support desk on a model', COST)));
    const other = await sent(w1, TARIQ);
    expect((await brandOf(other.token))?.value).toEqual({
      name: 'Demo hiring team',
      accent: 'ink',
      logoFileId: null,
      brandColor: null,
    });
  });

  // SAFETY: mutation check: readAsLink ran `work` in the token's workspace without the link's expiry check -> this test failed
  it('Scenario: An expired or unknown token reads no workspace at all', async () => {
    clock = NOW;
    await as(w2, (ctx) => evidence.recordEvidence(ctx, claim(TARIQ, 'ran the support desk on a model', COST)));
    const { token } = await sent(w2, TARIQ);
    clock = new Date(NOW.getTime() + 31 * 86_400_000);
    expect(await brandOf(token)).toBeNull();
    clock = NOW;
    expect(await brandOf('A'.repeat(43))).toBeNull();
  });
});
