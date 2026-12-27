import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createAiClient, fakeProvider } from '@credalent/ai';
import { createAudit } from '@credalent/audit/composition';
import type { AuditContract } from '@credalent/audit';
import type { CandidatesContract } from '@credalent/candidates';
import { createCandidates, readPersonAsSystem } from '@credalent/candidates/composition';
import { createDb, withWorkspace, type Db, type Envelope } from '@credalent/db';
import { createConsumer, type Delivery, type Handler, limiter } from '@credalent/db/consumer';
import { createRelay } from '@credalent/db/relay';
import { EvidenceMappingRequestedV1, type EvidenceContract, type EvidencePortal } from '@credalent/evidence';
import {
  createEvidence,
  createEvidenceMappingHandlers,
  createEvidencePortal,
  createLinkFetcher,
  createLinkReadHandler,
  createRequestAnsweredHandler,
  type Resolve,
} from '@credalent/evidence/composition';
import type { WorkspaceContext, WorkspacesContract } from '@credalent/workspaces';
import { createAiTokenBudget, createWorkspaces, workspaceActiveAsSystem } from '@credalent/workspaces/composition';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { sql } from 'drizzle-orm';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// AIV-P1-500 against real PostgreSQL as aivera_app: an unreadable CV link is offered as a request item, the candidate
// answers it on the portal through the same guarded link reader, and the address stays out of the audit entry. The
// worker's handlers run as the worker wires them, fed by the relay; the model is the fake one. Synthetic cast only.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const ALEX = '0190d4a2-0000-7000-8000-00000000a1e1';
const RECRUITER = '0190d4a2-0000-7000-8000-00000000a1f1';
const HIRING_OWNER = '0190d4a2-0000-7000-8000-00000000a1f2';
const INTERVIEWER = '0190d4a2-0000-7000-8000-00000000a1f3';
const NOW = new Date('2026-11-20T09:00:00.000Z');
const JOB = '0190d4a2-0000-7000-8000-000000000b01';
const JOB2 = '0190d4a2-0000-7000-8000-000000000b02';
const RUBRIC = '0190d4a2-0000-7000-8000-0000000a0001';
const COST = '0190d4a2-0000-7000-8000-0000000c0e02';
const PUBLIC = '93.184.215.14';
const DEAD_LINK = 'https://portfolio.credalent.example/tarek/platform-migration';
const dead = (name: string) => `https://portfolio.credalent.example/dead/${name}`;
const ANSWER_LINK = 'https://work.credalent.example/tarek/migration-write-up';
const METADATA_LINK = 'https://169.254.169.254/latest/meta-data';
const ANSWER_LINE = 'We moved forty services to the new platform in six weeks with no downtime.';

const competencies = [
  { id: COST, name: 'Cost and reliability', weightPercent: 100, evidenceExpected: 'Work someone can inspect.' },
].map((c) => ({ ...c, levelNeeded: 2, type: 'mandatory' as const }));
const approvedRubric = async () => ({
  id: RUBRIC,
  competencies: competencies.map((competency) => ({ ...competency, packKey: null })),
});

/** Every request that left, as "<Host header><path>": the metadata address must never appear. */
const sentRequests: string[] = [];
/** The `/dead/` pages that answer again: "the page is back up". */
const backUp = new Set<string>();
/** What happens while a `/dead/` page is being fetched, or while the mapping's model call runs. */
let duringFetch: (() => Promise<unknown>) | null = null;
let duringModel: (() => Promise<unknown>) | null = null;
const html = (body: string) => new HttpResponse(body, { headers: { 'content-type': 'text/html; charset=utf-8' } });
const server = setupServer(
  http.get(`https://${PUBLIC}/robots.txt`, () => new HttpResponse(null, { status: 404 })),
  http.get(`https://${PUBLIC}/tarek/platform-migration`, () => new HttpResponse('Not here', { status: 404 })),
  http.get(`https://${PUBLIC}/dead/:name`, async ({ params }) => {
    await duringFetch?.();
    return backUp.has(String(params.name))
      ? html(`<html><head><title>Back up</title></head><body><article><p>${ANSWER_LINE}</p></article></body></html>`)
      : new HttpResponse('Not here', { status: 404 });
  }),
  http.get(`https://${PUBLIC}/tarek/migration-write-up`, () =>
    html(
      `<html><head><title>Migration write-up</title></head><body><article><p>${ANSWER_LINE}</p></article></body></html>`,
    ),
  ),
);
const DNS: Record<string, string> = { 'portfolio.credalent.example': PUBLIC, 'work.credalent.example': PUBLIC };
const resolve: Resolve = async (host) => {
  const address = DNS[host];
  return address ? [{ address, family: 4 }] : [];
};

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let relayDb: Db;
let workspaces: WorkspacesContract;
let candidates: CandidatesContract;
let audit: AuditContract;
let evidence: EvidenceContract;
let portal: EvidencePortal;
let consumer: ReturnType<typeof createConsumer>;
let w1: string;
let w2: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>, userId = ALEX) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);
const rows = <T extends Record<string, unknown>>(workspaceId: string, query: ReturnType<typeof sql>) =>
  withWorkspace(app, workspaceId, async (tx) => [...(await tx.execute<T>(query))]);

/**
 * Relays the evidence outbox and delivers each envelope to the worker's handlers, until none is left or after `passes`;
 * `together` delivers the first batch at once, as two worker replicas do.
 */
async function pump(passes = 10, together = false) {
  for (let pass = 0; pass < passes; pass++) {
    const batch: Envelope[] = [];
    await createRelay({
      db: relayDb,
      schemas: ['evidence'],
      queueFor: () => 'worker',
      send: async (_queue, envelope) => void batch.push(envelope),
      now: () => NOW,
    })();
    if (!batch.length) return;
    const deliver = async (envelope: Envelope) => {
      const settled: string[] = [];
      await consumer.handle({
        body: envelope,
        deliveryCount: 1,
        complete: async () => void settled.push('complete'),
        abandon: async () => void settled.push('abandon'),
        deadLetter: async (reason) => void settled.push(reason),
      } satisfies Delivery);
      // Events nothing here handles (sent, opened, mapped) are dead-lettered as unknown; every other one completes.
      if (settled[0] !== 'unknown event type') expect(settled, envelope.type).toEqual(['complete']);
    };
    if (together && pass === 0) await Promise.all(batch.map(deliver));
    else for (const envelope of batch) await deliver(envelope);
  }
}

const person = (displayName: string) =>
  as(w1, async (ctx) => {
    const slug = displayName.toLowerCase().replaceAll(' ', '.');
    return (
      await candidates.findOrCreatePerson(ctx, {
        displayName,
        identifiers: [{ type: 'email', value: `${slug}@example.com` }],
        synthetic: true,
      })
    ).personId;
  });

/** A work link written in the CV, read and refused (404): the source "Link listed, could not be read". */
async function unreadableCvLink(candidateId: string, url: string) {
  const { sourceId } = await as(w1, (ctx) =>
    evidence.requestLinkRead(ctx, { candidateId, url, label: 'Work link in the CV', synthetic: true }),
  );
  await withWorkspace(app, w1, (tx) =>
    tx.execute(sql`update evidence.link_read set via = 'cv' where source_id = ${sourceId}`),
  );
  await pump();
  return sourceId;
}
const workLinks = (candidateId: string) => as(w1, (ctx) => evidence.listWorkLinks(ctx, candidateId, JOB));
const draftFor = (candidateId: string, linkSourceId: string, userId = ALEX) =>
  as(w1, (ctx) => evidence.createDraftRequest(ctx, { candidateId, jobId: JOB, linkSourceId }), userId);
const send = (requestId: string) =>
  as(w1, (ctx) =>
    evidence.sendRequest(
      ctx,
      requestId,
      { message: 'Hi, a link in your CV we could not open.', reason: 'Synthetic: unreadable link', followUp: false },
      async () => ({ messageId: crypto.randomUUID() }),
    ),
  );

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 4 });
  relayDb = createDb(urlFor('aivera_relay'), { max: 1 });
  audit = createAudit(app);
  workspaces = createWorkspaces(app, audit);
  candidates = createCandidates(workspaces, () => NOW);
  evidence = createEvidence(
    workspaces,
    audit,
    () => NOW,
    async (_ctx, _candidateId, jobId) => ({ jobId }),
    undefined,
    undefined,
    approvedRubric,
  );
  portal = createEvidencePortal({
    db: app,
    readPerson: readPersonAsSystem,
    readJobTitle: async () => 'Engineering Manager, Platform',
    readCompetencies: async () => competencies,
    cleanPortalFile: async () => false,
    workspaceActive: workspaceActiveAsSystem,
    deletePortalFiles: async () => 0,
    audit,
    now: () => NOW,
  });
  const budget = createAiTokenBudget(app);
  const scheduler = { schedule: async () => '1', cancel: async () => undefined };
  const handlers: Handler<unknown>[] = [
    createRequestAnsweredHandler({ now: () => NOW, readPerson: readPersonAsSystem }) as Handler<unknown>,
    createLinkReadHandler({ fetchPage: createLinkFetcher({ resolve }), now: () => NOW }) as Handler<unknown>,
    ...createEvidenceMappingHandlers({
      jobOpen: async () => true,
      applicationOf: async () => null,
      ai: createAiClient({
        provider: fakeProvider({
          completion: JSON.stringify({ links: [], changes: [] }),
          fixtures: [
            {
              when: ANSWER_LINE,
              completion: JSON.stringify({
                links: [
                  {
                    competencyId: COST,
                    strength: 'medium',
                    label: 'submitted',
                    level: 3,
                    limit: 'A write-up the candidate supplied: authorship unverified.',
                    citations: [{ sourceId: 'S1', quote: ANSWER_LINE }],
                  },
                ],
                changes: [],
              }),
            },
          ],
        }),
        budget: {
          ...budget,
          spentToday: async (...args) => {
            await duringModel?.();
            return budget.spentToday(...args);
          },
        },
        sleep: async () => {},
      }),
      approvedRubric,
      applications: {
        jobsForCandidate: async () => [JOB, JOB2],
        candidatesForJob: async () => [],
      },
      readPerson: readPersonAsSystem,
      scheduler,
      now: () => NOW,
    }).filter((h) => h.event.type !== 'RubricApproved.v1'),
  ];
  consumer = createConsumer({ slots: limiter(3), db: app, queue: 'worker', handlers, now: () => NOW });
  const create = (name: string) =>
    workspaces.createWorkspace({ name, company: name, hiringFocus: 'AI', synthetic: true, creatorUserId: ALEX });
  w1 = (await create('Demo hiring team')).id;
  w2 = (await create('Gulf Talent Partners')).id;
  await admin.execute(
    sql`insert into workspaces.member (workspace_id, user_id, role, status) values
      (${w1}, ${RECRUITER}, 'recruiter', 'active'), (${w1}, ${HIRING_OWNER}, 'hiring_owner', 'active'),
      (${w1}, ${INTERVIEWER}, 'interviewer', 'active') on conflict do nothing`,
  );
  // Only once Testcontainers is up: msw patches Node's HTTP stack, which its Docker API calls go through.
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url);
    if (url.hostname.endsWith('.example') || /^[\d.]+$|:/.test(url.hostname))
      sentRequests.push(`${request.headers.get('host')}${url.pathname}`);
  });
  server.listen({ onUnhandledFrame: 'bypass' });
});

afterAll(async () => {
  server.close();
  await app?.$client.end();
  await relayDb?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Feature: Request evidence offers an unreadable CV link as an item (AIV-P1-500)', () => {
  let tarek: string;
  let cvLink: string;
  let requestId: string;
  let token: string;

  beforeAll(async () => {
    tarek = await person('Tarek Mansour');
    cvLink = await unreadableCvLink(tarek, DEAD_LINK);
  });

  // SAFETY: mutation check: made `readLink` store an evidence item for a page it could not read -> this test failed (the unreadable link counted)
  it('Background: his CV link returned 404 and is listed as not read, counting zero', async () => {
    expect(await workLinks(tarek)).toMatchObject([
      { kind: 'link', sourceId: cvLink, via: 'cv', status: 'not_reachable', failure: 'not_found' },
    ]);
    // Nothing was read from it, so nothing backs a competency (SAFETY: it adds 0 to the backed score).
    expect(await as(w1, (ctx) => evidence.listEvidenceForCandidate(ctx, tarek, JOB))).toEqual([]);
  });

  it('Scenario: The request preview lists the link as an item, and nothing is sent until I confirm', async () => {
    const draft = await draftFor(tarek, cvLink);
    requestId = draft.id;
    expect(draft.status).toBe('draft');
    // The item names the source, no competency; its address is read from the link read, never stored on the item.
    expect(draft.items).toEqual([{ competencyId: cvLink, itemId: null, claim: DEAD_LINK, sourceId: cvLink }]);
    const stored = await rows<{ kind: string; claim: string; source_id: string }>(
      w1,
      sql`select kind, claim, source_id from evidence.request_item where request_id = ${requestId}`,
    );
    expect(stored).toEqual([{ kind: 'link', claim: '', source_id: cvLink }]);
    // Nothing went out: no token, still a draft.
    expect(await rows(w1, sql`select 1 from evidence.portal_token where request_id = ${requestId}`)).toEqual([]);
    expect((await audit.listFor(w1, { type: 'evidence_request', id: requestId })).map((e) => e.action)).toEqual([
      'evidence_request.created',
    ]);
  });

  it('Scenario: The same link is not asked for twice in one request', async () => {
    const again = await draftFor(tarek, cvLink);
    expect(again.id).toBe(requestId);
    expect(again.items).toHaveLength(1);
    expect(await rows(w1, sql`select 1 from evidence.request_item where request_id = ${requestId}`)).toHaveLength(1);
    expect((await audit.listFor(w1, { type: 'evidence_request', id: requestId })).map((e) => e.action)).toEqual([
      'evidence_request.created',
    ]);
  });

  // SAFETY: mutation check: removed the source check (this candidate, a CV link, not read) in createDraftRequest -> this test failed (another candidate's link was offered)
  it('Scenario: only an unreadable CV link of this candidate can be asked about', async () => {
    const hessa = await person('Hessa Al Mansoori');
    const hessaLink = await unreadableCvLink(hessa, dead('hessa'));
    // Another candidate's source, and one that is not a CV link at all (a made-up id).
    for (const source of [hessaLink, crypto.randomUUID()])
      await expect(draftFor(tarek, source)).rejects.toMatchObject({ code: 'link_not_requestable' });
  });

  // SAFETY: mutation check: removed `await authorize(ctx, 'candidate.create', ...)` from createDraftRequest -> this test failed (the hiring owner drafted the link item)
  it.each([
    ['recruiter', RECRUITER, true],
    ['workspace admin', ALEX, true],
    ['hiring owner', HIRING_OWNER, false],
    ['interviewer', INTERVIEWER, false],
  ])('Scenario Outline: a %s %s the request with the link item', async (_role, userId, allowed) => {
    const other = await person(`Applicant ${userId.slice(-2)}`);
    const link = await unreadableCvLink(other, dead(`role-${userId.slice(-2)}`));
    const before = await rows(w1, sql`select 1 from evidence.request where candidate_id = ${other}`);
    const attempt = draftFor(other, link, userId);
    if (allowed) expect((await attempt).items[0]?.sourceId).toBe(link);
    else {
      await expect(attempt).rejects.toThrow('Forbidden');
      expect(await rows(w1, sql`select 1 from evidence.request where candidate_id = ${other}`)).toEqual(before);
    }
  });

  it('Scenario: The database refuses a link item with no source, a claim, or a kind it does not know', async () => {
    const insert = (competencyId: string, kind: string, sourceId: string | null, claim: string) =>
      withWorkspace(app, w1, (tx) =>
        tx.execute(
          sql`insert into evidence.request_item (workspace_id, request_id, competency_id, kind, item_id, source_id, claim)
            values (${w1}, ${requestId}, ${competencyId}, ${kind}, null, ${sourceId}, ${claim})`,
        ),
      );
    const other = '0190d4a2-0000-7000-8000-0000000c0e09';
    // link with no source; link with words on it; link whose key is not its source; a claim with a source; a new kind.
    await expect(insert(other, 'link', null, '')).rejects.toThrow(/request_item_shape_check/);
    await expect(insert(cvLink, 'link', cvLink, 'words')).rejects.toThrow(/request_item_shape_check/);
    await expect(insert(other, 'link', cvLink, '')).rejects.toThrow(/request_item_shape_check/);
    await expect(insert(other, 'ask', cvLink, 'x')).rejects.toThrow(/request_item_shape_check/);
    await expect(insert(other, 'other', null, 'x')).rejects.toThrow(/request_item_kind_check/);
    // The same source twice in one request is refused.
    await expect(insert(cvLink, 'link', cvLink, '')).rejects.toThrow(/request_item_pkey/);
    // The shape that existed before (an ask) still passes; removed again so the draft keeps its one item.
    await insert(other, 'ask', null, 'Work someone can inspect.');
    await withWorkspace(app, w1, (tx) =>
      tx.execute(sql`delete from evidence.request_item where competency_id = ${other}`),
    );
  });

  // SAFETY: mutation check: ALTER POLICY request_item_tenant_isolation USING (true) -> this test failed (W2 read W1's link item)
  it('Scenario: Another workspace cannot read the item, even with the repository filter removed', async () => {
    expect(
      (await rows<{ n: number }>(w1, sql`select count(*)::int as n from evidence.request_item where kind = 'link'`))[0]
        ?.n,
    ).toBeGreaterThan(0);
    expect(await rows(w2, sql`select * from evidence.request_item`)).toEqual([]);
  });

  it('Scenario: Sending is audited by item id, last, with no link address anywhere', async () => {
    ({ portalToken: token } = await send(requestId));
    const entries = await audit.listFor(w1, { type: 'evidence_request', id: requestId });
    expect(entries.map((e) => e.action)).toEqual(['evidence_request.created', 'evidence_request.sent']);
    expect(entries.at(-1)?.after).toMatchObject({ status: 'sent', linkSources: cvLink });
    // SAFETY: the address is personal data: not in an audit entry, the portal path, or what the outbox carries.
    const outbox = await rows(
      w1,
      sql`select payload::text as p from evidence.outbox where payload::text like '%credalent.example%'`,
    );
    expect(JSON.stringify([entries, outbox])).not.toContain('credalent.example');
  });

  it('Scenario: The candidate sees the item with the link from his CV', async () => {
    const view = await portal.openPortal(token);
    expect(view?.items).toEqual([
      expect.objectContaining({ competencyId: cvLink, itemId: cvLink, link: true, ask: false, claim: DEAD_LINK }),
    ]);
  });

  // SAFETY: mutation check: deleted the `kind === 'link'` branch in portalSubmissionStore.scope -> this test failed (the answer was restricted to its own key and mapped to no competency)
  it('Scenario: He answers with a link that the same reader reads; the CV link still counts zero', async () => {
    expect(
      await portal.saveAnswers(
        token,
        [{ competencyId: cvLink, link: ANSWER_LINK, fileId: null, interview: false }],
        true,
      ),
    ).toBe('sent');
    await pump();
    const reads = await workLinks(tarek);
    expect(reads).toMatchObject([
      { sourceId: cvLink, via: 'cv', status: 'not_reachable' },
      { url: ANSWER_LINK, via: 'portal', status: 'read' },
    ]);
    // A competency the answer supports cites it, with its limit.
    const items = await as(w1, (ctx) => evidence.listEvidenceForCandidate(ctx, tarek, JOB));
    const mapped = items.filter((i) => i.competencies.length > 0);
    expect(mapped.map((i) => [i.source.kind, i.source.url, i.competencies.map((c) => c.competencyId)])).toEqual([
      ['portal_submission', ANSWER_LINK, [COST]],
    ]);
    // Stored as a claim, so it counts zero until a second, independent source (AGENTS.md 1.6).
    expect(mapped[0]).toMatchObject({
      provenance: 'claim',
      strength: 'supporting',
      limit: expect.stringMatching(/^Authorship unclear/),
    });
    // The original, unreadable link added nothing: it still counts zero.
    expect(items.some((i) => i.sourceId === cvLink)).toBe(false);
  });

  // SAFETY: mutation check: portalSubmissionStore.scope freed a link answer for every job (no empty set for another job) -> this test failed (the answer backed a competency of another job)
  it("Scenario: an answer backs competencies of the request's job only, never another job's", async () => {
    const envelope: Envelope = {
      id: crypto.randomUUID(),
      type: EvidenceMappingRequestedV1.type,
      workspaceId: w1,
      occurredAt: NOW.toISOString(),
      payload: { candidateId: tarek, jobId: JOB2 },
      correlationId: null,
    };
    const settled: string[] = [];
    await consumer.handle({
      body: envelope,
      deliveryCount: 1,
      complete: async () => void settled.push('complete'),
      abandon: async () => void settled.push('abandon'),
      deadLetter: async (reason) => Promise.reject(new Error(reason)),
    } satisfies Delivery);
    // The mapping really ran: an abandoned or rescheduled run would leave the other job empty for the wrong reason.
    expect(settled).toEqual(['complete']);
    const other = await as(w1, (ctx) => evidence.listEvidenceForCandidate(ctx, tarek, JOB2));
    expect(other.filter((i) => i.competencies.some((c) => c.jobId === JOB2))).toEqual([]);
    // The request's own job still has it.
    const own = await as(w1, (ctx) => evidence.listEvidenceForCandidate(ctx, tarek, JOB));
    expect(own.some((i) => i.competencies.some((c) => c.jobId === JOB))).toBe(true);
  });

  it('Scenario: the answer is listed under "Answers to your request" even when it backs nothing', async () => {
    const answers = await as(w1, (ctx) => evidence.getRequestAnswers(ctx, tarek, JOB));
    const row = answers?.rows.find((r) => r.linkItem);
    expect(row).toMatchObject({ competencyId: cvLink, answer: 'link', link: ANSWER_LINK });
    expect(row?.sourceIds).toHaveLength(1);
  });

  // SAFETY: mutation check: removed the private-address check in linkFetch.ts -> this test failed (the metadata address was fetched)
  it('Scenario: An answer link to an internal address is refused and nothing is fetched', async () => {
    const hessa = await person('Hessa Al Mansoori');
    const link = (await workLinks(hessa)).find((l) => l.kind === 'link')?.sourceId ?? '';
    const draft = await draftFor(hessa, link);
    const { portalToken } = await send(draft.id);
    sentRequests.length = 0;
    expect(
      await portal.saveAnswers(
        portalToken,
        [{ competencyId: link, link: METADATA_LINK, fileId: null, interview: false }],
        true,
      ),
    ).toBe('sent');
    await pump();
    expect(sentRequests.filter((r) => r.startsWith('169.254.169.254'))).toEqual([]);
    expect((await workLinks(hessa)).find((l) => l.kind === 'link' && l.via === 'portal')).toMatchObject({
      url: METADATA_LINK,
      status: 'not_reachable',
      failure: 'refused_address',
    });
  });
});

// The migration applied to rows that already exist: claim and ask items from before it.
describe('Feature: migration 0055 on a database that already has claim and ask items', () => {
  const migration = readFileSync(
    join(
      import.meta.dirname,
      '..',
      '..',
      '..',
      'modules',
      'evidence',
      'src',
      'infrastructure',
      'migrations',
      '0055_request_item_link.sql',
    ),
    'utf8',
  );
  it('keeps every existing item', async () => {
    const sara = await person('Sara Al Qahtani');
    const claimed = await as(w1, (ctx) =>
      evidence.recordEvidence(ctx, {
        candidateId: sara,
        source: {
          kind: 'cv',
          label: 'CV',
          url: null,
          blobFileId: null,
          capturedAt: NOW,
          checkedAt: null,
          checkMethod: null,
        },
        items: [
          {
            excerpt: 'Cut the cost per request by 40%.',
            excerptSpan: 'page 1',
            provenance: 'claim',
            strength: 'supporting',
            limit: 'A claim.',
            competencies: [{ jobId: JOB, competencyId: COST, level: 3 }],
          },
        ],
        synthetic: true,
      }),
    );
    expect(claimed).toBeDefined();
    const claimDraft = await as(w1, (ctx) => evidence.createDraftRequest(ctx, { candidateId: sara, jobId: JOB }));
    const lina = await person('Lina Haddad');
    const askDraft = await as(w1, (ctx) => evidence.createDraftRequest(ctx, { candidateId: lina, jobId: JOB }));
    const kinds = () =>
      rows<{ kind: string }>(w1, sql`select kind from evidence.request_item where kind <> 'link' order by kind`);
    expect((await kinds()).map((r) => r.kind)).toEqual(['ask', 'claim']);
    expect([claimDraft.items[0]?.itemId, askDraft.items[0]?.itemId]).toEqual([expect.any(String), null]);
    // Back to the database as 0054 left it, then the migration file itself, statement by statement.
    await admin.execute(sql`delete from evidence.request_item where kind = 'link'`);
    await admin.execute(sql`update evidence.link_read set via = null where via = 'portal'`);
    for (const statement of [
      'alter table evidence.request_item drop constraint request_item_shape_check',
      'alter table evidence.request_item drop constraint request_item_kind_check',
      'alter table evidence.request_item drop constraint request_item_source_fk',
      'alter table evidence.request_item drop column source_id',
      "alter table evidence.request_item add constraint request_item_ask_check check ((kind = 'ask') = (item_id is null))",
      'alter table evidence.link_read drop constraint link_read_via_check',
      "alter table evidence.link_read add constraint link_read_via_check check (via in ('cv'))",
    ])
      await admin.$client.unsafe(statement);
    for (const statement of migration.split('--> statement-breakpoint')) await admin.$client.unsafe(statement);
    expect((await kinds()).map((r) => r.kind)).toEqual(['ask', 'claim']);
  });
});

const fetches = (name: string) => sentRequests.filter((r) => r.endsWith(`/dead/${name}`)).length;
const queued = async (sourceId: string) =>
  (
    await rows(
      w1,
      sql`select 1 from evidence.outbox where type = 'LinkReadRequested.v1' and payload->>'sourceId' = ${sourceId}`,
    )
  ).length;
const readOf = async (candidateId: string, sourceId: string) =>
  (await workLinks(candidateId)).find((l) => l.sourceId === sourceId);
/** Drafts and sends a request for the item, and answers it with `url`; nothing is delivered to the worker yet. */
const answerWith = async (
  candidateId: string,
  item: { linkSourceId: string } | { competencyId: string },
  url: string,
  jobId = JOB,
) => {
  const draft = await as(w1, (ctx) => evidence.createDraftRequest(ctx, { candidateId, jobId, ...item }));
  const { portalToken } = await send(draft.id);
  const answers = draft.items.map((i) => ({
    competencyId: i.competencyId,
    link: url,
    fileId: null,
    interview: false,
  }));
  expect(await portal.saveAnswers(portalToken, answers, true)).toBe('sent');
  return { requestId: draft.id, token: portalToken };
};
/** Queues every unread link again with no workspace filter: row-level security alone decides which. */
const requeue = (workspaceId: string) =>
  rows(
    workspaceId,
    sql`update evidence.link_read set status = 'pending' where status = 'not_reachable' returning source_id`,
  );

describe("Feature: The candidate answers with the CV link's own address (AIV-P1-500, #1527)", () => {
  let lukas: string;
  let link: string;
  let requestId: string;

  // SAFETY: mutation check: removed the requeue from queueLinkRead -> this test failed (the link stayed not read)
  it('Scenario: The candidate answers with the same link, now reachable: it is read and cited, still counting zero', async () => {
    lukas = await person('Lukas Schmidt');
    link = await unreadableCvLink(lukas, dead('lukas'));
    backUp.add('lukas');
    ({ requestId } = await answerWith(lukas, { linkSourceId: link }, dead('lukas')));
    await pump();
    // Read on the source it has: no second one, and the reason it could not be read is gone.
    expect(await workLinks(lukas)).toMatchObject([{ sourceId: link, via: 'cv', status: 'read', failure: null }]);
    const cited = (await as(w1, (ctx) => evidence.listEvidenceForCandidate(ctx, lukas, JOB))).filter(
      (i) => i.competencies.length > 0,
    );
    expect(cited).toMatchObject([
      { sourceId: link, provenance: 'claim', strength: 'supporting', competencies: [{ competencyId: COST }] },
    ]);
    // "Answers to your request" names that source, so the row can say it is used.
    const answers = await as(w1, (ctx) => evidence.getRequestAnswers(ctx, lukas, JOB));
    expect(answers?.rows).toMatchObject([{ linkItem: true, answer: 'link', sourceIds: [link] }]);
  });

  // SAFETY: mutation check: removed the `not_reachable` condition from linkReadStore.requeue -> this test failed (the link was read again)
  it('a link already read is never read again: not on a redelivery, nor when it is sent again', async () => {
    const before = [await queued(link), fetches('lukas')];
    // The same answer under a new message id, past the inbox.
    await consumer.handle({
      body: {
        id: crypto.randomUUID(),
        type: 'EvidenceRequestAnswered.v1',
        workspaceId: w1,
        occurredAt: NOW.toISOString(),
        payload: { requestId, candidateId: lukas, jobId: JOB },
        correlationId: null,
      },
      deliveryCount: 2,
      complete: async () => undefined,
      abandon: async () => Promise.reject(new Error('abandoned')),
      deadLetter: async (reason) => Promise.reject(new Error(reason)),
    } satisfies Delivery);
    await pump();
    expect([await queued(link), fetches('lukas')]).toEqual(before);
    await answerWith(lukas, { competencyId: COST }, dead('lukas'), JOB2);
    await pump();
    expect([await queued(link), fetches('lukas')]).toEqual(before);
    expect(await readOf(lukas, link)).toMatchObject({ status: 'read' });
  });

  it('two answers with the same dead address, delivered at once, queue one read; a page still down counts zero', async () => {
    const imran = await person('Imran Qureshi');
    const down = await unreadableCvLink(imran, dead('imran'));
    expect([await queued(down), fetches('imran')]).toEqual([1, 1]);
    await answerWith(imran, { linkSourceId: down }, dead('imran'));
    await answerWith(imran, { linkSourceId: down }, dead('imran'), JOB2);
    await pump(10, true);
    expect([await queued(down), fetches('imran')]).toEqual([2, 2]);
    expect(await readOf(imran, down)).toMatchObject({ status: 'not_reachable', failure: 'not_found' });
    expect(await as(w1, (ctx) => evidence.listEvidenceForCandidate(ctx, imran, JOB))).toEqual([]);
  });

  // SAFETY: mutation check: removed the source kind condition from linkReadStore.requeue -> this test failed (the address was fetched again)
  it('an address first sent as an answer to another request is not fetched again: it is scoped to that request', async () => {
    const arjun = await person('Arjun Menon');
    const cvLink = await unreadableCvLink(arjun, dead('arjun'));
    await answerWith(arjun, { linkSourceId: cvLink }, dead('arjun-sent'));
    await pump();
    const sent = (await workLinks(arjun)).find((l) => l.url === dead('arjun-sent'))?.sourceId ?? '';
    backUp.add('arjun-sent');
    await answerWith(arjun, { linkSourceId: cvLink }, dead('arjun-sent'), JOB2);
    await pump();
    expect([await queued(sent), fetches('arjun-sent')]).toEqual([1, 1]);
    expect(await readOf(arjun, sent)).toMatchObject({ via: 'portal', status: 'not_reachable' });
  });

  // SAFETY: mutation check: removed the private-address check in linkFetch.ts -> this test failed (the metadata address was fetched)
  it('an internal address in the CV, sent again, goes through the same guard: nothing is fetched', async () => {
    const noura = await person('Noura Al Ketbi');
    const internal = await unreadableCvLink(noura, METADATA_LINK);
    sentRequests.length = 0;
    await answerWith(noura, { linkSourceId: internal }, METADATA_LINK);
    await pump();
    expect(await queued(internal)).toBe(2);
    expect(sentRequests).toEqual([]);
    expect(await readOf(noura, internal)).toMatchObject({ status: 'not_reachable', failure: 'refused_address' });
  });

  // SAFETY: mutation check: ALTER POLICY link_read_tenant_isolation USING (true) WITH CHECK (true) -> this test failed (W2 queued W1's read)
  it("another workspace cannot queue this one's read, even with the repository filter removed", async () => {
    expect(await requeue(w2)).toEqual([]);
    expect((await requeue(w1)).length).toBeGreaterThan(0);
  });
});

/** Everything stored from the page behind `sourceId`, with the vectors of any item in the workspace. */
const leftOf = async (sourceId: string) =>
  (
    await rows<{ items: number; links: number; chunks: number; title: string | null; fingerprint: string | null }>(
      w1,
      sql`select
        (select count(*)::int from evidence.item where source_id = ${sourceId}) as items,
        (select count(*)::int from evidence.competency_link l join evidence.item i on i.id = l.item_id
          where i.source_id = ${sourceId}) as links,
        (select count(*)::int from search.chunk) as chunks,
        r.title, s.text_fingerprint as fingerprint
        from evidence.link_read r join evidence.source s on s.id = r.source_id where r.source_id = ${sourceId}`,
    )
  )[0];
const NOTHING = { items: 0, links: 0, chunks: 0, title: null, fingerprint: null };

/** A CV link that could not be read, back up, whose address the candidate sends for the job. */
const resent = async (name: string, page: string) => {
  const candidateId = await person(name);
  const sourceId = await unreadableCvLink(candidateId, dead(page));
  backUp.add(page);
  return { candidateId, sourceId, ...(await answerWith(candidateId, { linkSourceId: sourceId }, dead(page))) };
};
/** Whether a statement waits for another transaction's lock. */
const waiting = async () =>
  (await admin.execute(sql`select 1 from pg_stat_activity where wait_event_type = 'Lock' and datname = 'aivera'`))
    .length > 0;

describe('Feature: "Delete what I sent" removes a page read because of the answer (AIV-P1-500, #1527)', () => {
  // SAFETY: mutation check: queueLinkRead returned `queued: false` for a link read again, so no portal_submission row -> this test failed (the page text stayed)
  // SAFETY: mutation check: removeOwnersInTx call removed from deleteSources -> this test failed (the vector stayed)
  it('after the page was read again: its text, vectors and competency links go, and the recruiter can ask again', async () => {
    const hala = await resent('Hala Saleh', 'hala');
    await pump();
    await rows(
      w1,
      sql`insert into search.chunk (id, workspace_id, owner_module, owner_id, chunk_index, start_offset, end_offset, text_hash, embedding, created_at)
        select gen_random_uuid(), workspace_id, 'evidence', id, 0, 0, 10, 'h', array_fill(0, array[3072])::halfvec, now()
        from evidence.item where source_id = ${hala.sourceId}`,
    );
    // The page's own item, and one mapped from it for each of her jobs.
    expect(await leftOf(hala.sourceId)).toMatchObject({ items: 3, links: 2, chunks: 3, title: 'Back up' });

    expect(await portal.deleteSubmission(hala.token)).toBe('deleted');
    expect(await leftOf(hala.sourceId)).toEqual(NOTHING);
    await pump();
    expect(await leftOf(hala.sourceId)).toEqual(NOTHING);
    // Both jobs that counted it are assessed without it.
    for (const jobId of [JOB, JOB2])
      expect((await as(w1, (ctx) => evidence.getEvidenceMapping(ctx, hala.candidateId, jobId)))?.gaps).toMatchObject([
        { competencyId: COST },
      ]);
    // The CV still lists the link, as not read; the request keeps its item.
    expect(await workLinks(hala.candidateId)).toMatchObject([
      { sourceId: hala.sourceId, url: dead('hala'), via: 'cv', status: 'not_reachable', failure: null },
    ]);
    expect(
      await rows(w1, sql`select source_id from evidence.request_item where request_id = ${hala.requestId}`),
    ).toEqual([{ source_id: hala.sourceId }]);

    // Asked again and sent again, it is read and cited again.
    await as(w1, (ctx) => evidence.closeRequest(ctx, hala.requestId));
    await answerWith(hala.candidateId, { linkSourceId: hala.sourceId }, dead('hala'));
    await pump();
    expect(await leftOf(hala.sourceId)).toMatchObject({ items: 3, links: 2 });
  });

  // SAFETY: mutation check: removed the link_read reset at the top of deleteSources -> both rows failed (the page was stored after the deletion)
  it.each([
    ['before the worker takes it', 'Kristine Dela Cruz', 'kristine', false],
    ['while the page is being fetched', 'Maria Santos', 'maria', true],
  ])('while the read is pending, %s: nothing is stored', async (_when, name, page, inFlight) => {
    const sent = await resent(name, page);
    const remove = async () => expect(await portal.deleteSubmission(sent.token)).toBe('deleted');
    await pump(1);
    expect(await readOf(sent.candidateId, sent.sourceId)).toMatchObject({ status: 'pending' });
    // My desk waits for the read before it says her answer is in.
    const desk = await as(w1, (ctx) => evidence.listAnsweredRequests(ctx));
    expect(desk.map((r) => r.requestId)).not.toContain(sent.requestId);
    if (inFlight) duringFetch = remove;
    else await remove();
    try {
      await pump();
    } finally {
      duringFetch = null;
    }
    expect(fetches(page)).toBe(inFlight ? 2 : 1);
    expect(await leftOf(sent.sourceId)).toEqual(NOTHING);
    // It reads as it did before she answered, with the reason.
    expect(await readOf(sent.candidateId, sent.sourceId)).toMatchObject({
      status: 'not_reachable',
      failure: 'not_found',
    });
  });

  // SAFETY: mutation check: removed the holdItems check from mapEvidence -> this test failed (the run stored the deleted text again)
  it('while a mapping run is asking the model about the page: the run stores nothing of it', async () => {
    const youssef = await resent('Youssef Aziz', 'youssef');
    let deleted = false;
    duringModel = async () => {
      if (deleted) return;
      deleted = true;
      expect(await portal.deleteSubmission(youssef.token)).toBe('deleted');
    };
    try {
      await pump();
    } finally {
      duringModel = null;
    }
    expect(deleted).toBe(true);
    expect(await leftOf(youssef.sourceId)).toEqual(NOTHING);
  });

  // SAFETY: mutation check: removed the item lock at the top of deleteSources -> this test failed (the item the run stored stayed)
  it('while a mapping run is storing its links: the deletion waits for it and removes them', async () => {
    const maya = await resent('Maya Haddad', 'maya');
    await pump();
    let deletion: Promise<unknown> = Promise.resolve();
    // What the run's write step does: holds the items it read, then stores its own.
    await withWorkspace(app, w1, async (tx) => {
      await tx.execute(sql`select 1 from evidence.item where source_id = ${maya.sourceId} for key share`);
      await tx.execute(sql`insert into evidence.item
        (id, workspace_id, source_id, candidate_id, excerpt, provenance, strength, limit_statement, synthetic, created_at)
        select gen_random_uuid(), workspace_id, source_id, candidate_id, excerpt, provenance, strength, limit_statement, synthetic, created_at
        from evidence.item where source_id = ${maya.sourceId} limit 1`);
      deletion = portal.deleteSubmission(maya.token);
      await vi.waitFor(async () => expect(await waiting()).toBe(true), { timeout: 8_000 });
    });
    expect(await deletion).toBe('deleted');
    expect(await leftOf(maya.sourceId)).toEqual(NOTHING);
  });

  // SAFETY: mutation check: sourcesOf returned only the request's own rows -> this test failed (the page text stayed)
  // SAFETY: mutation check: removed the candidate condition from sourcesOf -> this test failed (the other candidate's page went too)
  it("from any of her requests that gave the address, and never another candidate's page at the same address", async () => {
    const sneha = await person('Sneha Iyer');
    const link = await unreadableCvLink(sneha, dead('shared'));
    const first = await answerWith(sneha, { linkSourceId: link }, dead('shared'));
    await pump();
    // Still down then; read for her second request, whose row it now is.
    const other = await resent('Huda Al Mansoori', 'shared');
    await answerWith(sneha, { linkSourceId: link }, dead('shared'), JOB2);
    await pump();
    expect((await leftOf(link))?.items).toBe(3);
    expect(await portal.deleteSubmission(first.token)).toBe('deleted');
    expect(await leftOf(link)).toEqual(NOTHING);
    expect((await leftOf(other.sourceId))?.items).toBe(3);
  });
});
