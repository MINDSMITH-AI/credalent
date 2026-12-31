import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAssessment } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb, uuidv7, withWorkspace, type Db } from '@credalent/db';
import type { DecisionsContract } from '@credalent/decisions';
import { createDecisions } from '@credalent/decisions/composition';
import type { EvidenceContract } from '@credalent/evidence';
import {
  createEvidence,
  readInspectedItemIdsAsSystem,
  readItemIdsButNotesAsSystem,
} from '@credalent/evidence/composition';
import { createIntake } from '@credalent/intake/composition';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import type { NotificationsContract, PackResultsData } from '@credalent/notifications';
import { createNotifications, handleEventGrid, messageStatuses } from '@credalent/notifications/composition';
import { ForbiddenError, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P1-306: a decided pack's results emailed against real PostgreSQL as the non-owner aivera_app role (ADR-004,
// ADR-005): one email and one audit entry per recipient and send, all or nothing, audited last, refused for anyone but
// the job's recruiters and admins. Synthetic cast only (docs/00-product/personas.md).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const AYESHA = '0190d4a2-0000-7000-8000-00000000a7e5'; // admin of Meridian Talent
const HASSAN = '0190d4a2-0000-7000-8000-0000000a55a0'; // hiring owner named on the job
const RAMI = '0190d4a2-0000-7000-8000-00000000fa21'; // interviewer, granted the job
const OMAR = '0190d4a2-0000-7000-8000-00000000a6e0'; // admin of another workspace
const NOW = new Date('2026-12-07T08:00:00.000Z');
const OWNER = { name: 'Hassan Barakat', email: 'hassan.barakat@example.com' };
const LEAD = { name: 'Panel lead', email: 'panel.lead@example.com' };
const SENDER = {
  name: 'Ayesha Perera',
  shortName: 'Ayesha',
  email: 'ayesha@example.com',
  workspace: 'Meridian Talent',
};
const REPORT: PackResultsData = {
  title: 'Interview results: Senior AI Engineer',
  recorded: 'Decisions recorded by Ayesha Perera on 7 Dec 2026',
  people: [{ name: 'Sara Al Qahtani', decision: 'Hold', scores: ['75 of 100 backed by evidence'], sections: [] }],
  closing: ['Ranking orders attention. A person made every decision here.'],
};

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let decisions: DecisionsContract;
let evidence: EvidenceContract;
let notifications: NotificationsContract;
let w1: string;
let w2: string;
let jobId: string;
let sara: string;
let packId: string;
let undecidedPackId: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);
const now = () => NOW;

type Send = {
  sendId?: string;
  recipients?: { name: string; email: string }[];
  pack?: string;
  content?: object;
  /** Runs between the check for a recipient's email and queuing it: where two confirms could race. */
  before?: (email: string) => Promise<void>;
};
/** "Send email" as the web action wires the two modules. */
const sendAs = (userId: string, workspaceId: string, send: Send = {}) =>
  as(userId, workspaceId, (ctx) => {
    const { sendId = uuidv7(), recipients = [OWNER, LEAD], pack = packId, content = { report: REPORT } } = send;
    const scope = { tx: ctx.tx, workspaceId: ctx.workspaceId };
    return decisions.emailResults(ctx, { packId: pack, sendId, recipients }, content, async ({ email: to }) => {
      if (await notifications.hasQueued(scope, sendId, to)) return null;
      await send.before?.(to);
      return notifications.queueEmail(scope, {
        template: 'pack-results',
        to,
        causedBy: sendId,
        sender: SENDER,
        data: REPORT,
      });
    });
  });

type Entry = {
  actor_id: string;
  note: string | null;
  after: Record<string, string>;
  occurred_at: Date;
  subject_id: string;
};
const entries = (sendId: string) =>
  admin.execute<Entry>(sql`select actor_id, coalesce(note, (select n.text from audit.note n where n.id = note_id)) as note, after, occurred_at, subject_id from audit.entry
    where action = 'pack.results_emailed' and after->>'sendId' = ${sendId} order by seq`);
const emails = (sendId: string) =>
  admin.execute<{ id: string; status: string }>(
    sql`select id, status from notifications.message where caused_by = ${sendId} and template = 'pack-results'`,
  );
/** Everything a send could write: emails, queued events and audit entries. */
const written = async () =>
  (
    await admin.execute<Record<string, number>>(sql`select
      (select count(*)::int from notifications.message) as emails,
      (select count(*)::int from notifications.outbox) as events,
      (select count(*)::int from audit.entry where action like 'pack.%') as audits`)
  )[0];

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 4 });
  const audit = createAudit(app, now);
  workspaces = createWorkspaces(app, audit);
  const jobs = createJobs(workspaces, audit, now);
  const intake = createIntake(workspaces, createCandidates(workspaces, now), jobs, displayNamesInWorkspace, audit, now);
  evidence = createEvidence(workspaces, audit, now);
  const assessment = createAssessment(workspaces, audit, jobs, now);
  decisions = createDecisions(workspaces, jobs, assessment, audit, now);
  notifications = createNotifications({
    encryptionKey: randomBytes(32).toString('base64'),
    origin: 'https://credalent.example',
    synthetic: true,
    now,
  });
  const newWorkspace = async (name: string, creatorUserId: string) =>
    (await workspaces.createWorkspace({ name, company: name, hiringFocus: 'AI', synthetic: true, creatorUserId })).id;
  w1 = await newWorkspace('Meridian Talent', AYESHA);
  w2 = await newWorkspace('Gulf Talent Partners', OMAR);
  await as(AYESHA, w1, async (ctx) => {
    await ctx.tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status) values
      (${w1}, ${HASSAN}, 'hiring_owner', 'active'), (${w1}, ${RAMI}, 'interviewer', 'active')`);
    ({ id: jobId } = await jobs.createJob(ctx, {
      title: 'Senior AI Engineer',
      jobType: 'ai_llm_engineering',
      description: 'Senior AI Engineer, synthetic.',
      synthetic: true,
      hiringOwnerUserId: HASSAN,
    }));
    await workspaces.grantJobAccess(ctx, { userId: RAMI, jobId });
    const saved = await jobs.saveRubric(ctx, jobId, {
      successStatement: 'Ships reliable AI features.',
      competencies: [
        {
          name: 'LLM systems in production',
          evidenceExpected: 'A repository',
          weightPercent: 100,
          levelNeeded: 3,
          type: 'mandatory',
          origin: 'from_description',
        },
      ],
    });
    const sent = await jobs.submitRubric(ctx, saved.id);
    await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
    const rubric = await createApprovedRubricReads().approvedRubric(ctx.tx, w1, jobId);
    if (!rubric) throw new Error('No approved rubric');
    ({ personId: sara } = await intake.receiveApplication(ctx, {
      jobId,
      person: {
        displayName: 'Sara Al Qahtani',
        identifiers: [{ type: 'email', value: 'sara.alqahtani@example.com' }],
        synthetic: true,
      },
      source: 'careers_page',
    }));
    await assessment.assessCandidate(ctx, {
      candidateId: sara,
      jobId,
      rubric: { versionId: rubric.id, competencies: rubric.competencies },
      evidence: await evidence.listEvidenceForCandidate(ctx, sara, jobId),
    });
    const newPack = async () =>
      (
        await decisions.createPack(ctx, {
          reason: 'Shortlist for the hiring decision',
          jobId,
          name: 'Round 2 shortlist: Senior AI Engineer',
          members: [{ candidateId: sara }],
        })
      ).packId;
    packId = await newPack();
    undecidedPackId = await newPack();
    await decisions.recordDecisions(ctx, {
      packId,
      decisions: [{ candidateId: sara, decision: 'hold', note: 'Waiting for the cost evidence' }],
    });
  });
}, 180_000);

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Scenario: Preview, confirm, send', () => {
  it('the check behind the preview writes nothing', async () => {
    const before = await written();
    await as(AYESHA, w1, (ctx) => decisions.checkResults(ctx, packId, { report: REPORT }));
    expect(await written()).toEqual(before);
  });

  it('queues one sealed email per recipient and audits who, when, the pack and the name, never the address or text', async () => {
    const sendId = uuidv7();
    expect(await sendAs(AYESHA, w1, { sendId })).toEqual({ queued: 2 });
    const queued = await emails(sendId);
    expect(queued.map((m) => m.status)).toEqual(['queued', 'queued']);
    const audited = await entries(sendId);
    expect(audited.map((e) => [e.actor_id, e.subject_id, e.note, new Date(String(e.occurred_at))])).toEqual([
      [AYESHA, packId, OWNER.name, NOW],
      [AYESHA, packId, LEAD.name, NOW],
    ]);
    expect(audited.map((e) => Object.keys(e.after).toSorted())).toEqual([
      ['jobId', 'messageId', 'sendId'],
      ['jobId', 'messageId', 'sendId'],
    ]);
    expect(new Set(audited.map((e) => e.after['messageId']))).toEqual(new Set(queued.map((m) => m.id)));
    // Nothing in the clear anywhere the send wrote: the row, its event and its audit entry.
    const rows = await admin.execute(sql`select m.*, o.payload from notifications.message m
      join notifications.outbox o on o.payload->>'messageId' = m.id::text where m.caused_by = ${sendId}`);
    expect(rows).toHaveLength(2);
    // The email itself is sealed (v1 ciphertext). Ciphertext is random base64, so it can hold "Sara" by chance: it is
    // checked to be sealed, and everything else for clear text.
    expect(rows.every((r) => typeof r['sealed'] === 'string' && r['sealed'].startsWith('v1.'))).toBe(true);
    const readable = rows.map(({ sealed: _sealed, ...rest }) => rest);
    expect(JSON.stringify([...readable, ...audited])).not.toMatch(/example\.com|Sara|backed by evidence/);
  });

  // SAFETY: mutation check: audited each recipient inside the queue loop -> this test failed (an audit before the last email)
  it('the audit entries are the last writes of the transaction', async () => {
    const sendId = uuidv7();
    const auditedBefore: number[] = [];
    await as(AYESHA, w1, async (ctx) => {
      await decisions.emailResults(
        ctx,
        { packId, sendId, recipients: [OWNER, LEAD] },
        { report: REPORT },
        async (r) => {
          const [row] = await ctx.tx.execute<{ n: number }>(
            sql`select count(*)::int as n from audit.entry where after->>'sendId' = ${sendId}`,
          );
          auditedBefore.push(Number(row?.n));
          return notifications.queueEmail(
            { tx: ctx.tx, workspaceId: w1 },
            { template: 'pack-results', to: r.email, causedBy: sendId, sender: SENDER, data: REPORT },
          );
        },
      );
    });
    expect(auditedBefore).toEqual([0, 0]);
    expect(await entries(sendId)).toHaveLength(2);
  });

  it('all or nothing: a failure on the second recipient leaves no email, event or entry', async () => {
    const before = await written();
    await expect(
      sendAs(AYESHA, w1, {
        before: async (to) => {
          if (to === LEAD.email) throw new Error('queue failed');
        },
      }),
    ).rejects.toThrow('queue failed');
    expect(await written()).toEqual(before);
  });
});

describe('Scenario: Sending twice sends once', () => {
  // SAFETY: mutation check: read the pack without its lock in emailResults -> this test failed (both confirms passed the
  // check, and one broke on message_pack_results_key)
  it('two concurrent confirms of one send give each recipient one email and one audit entry', async () => {
    const sendId = uuidv7();
    // The first confirm holds its transaction open until the second is waiting on the pack.
    let started!: () => void;
    const first = new Promise<void>((resolve) => (started = resolve));
    const one = sendAs(AYESHA, w1, {
      sendId,
      before: async () => {
        started();
        await new Promise((resolve) => setTimeout(resolve, 300));
      },
    });
    await first;
    const two = sendAs(AYESHA, w1, { sendId });
    expect(await Promise.all([one, two])).toEqual([{ queued: 2 }, { queued: 0 }]);
    expect(await emails(sendId)).toHaveLength(2);
    expect((await entries(sendId)).map((e) => e.note)).toEqual([OWNER.name, LEAD.name]);
  });

  it('a repeated confirm with one person more reaches only that person', async () => {
    const sendId = uuidv7();
    await sendAs(AYESHA, w1, { sendId, recipients: [OWNER] });
    expect(await sendAs(AYESHA, w1, { sendId, recipients: [OWNER, LEAD] })).toEqual({ queued: 1 });
    expect((await entries(sendId)).map((e) => e.note)).toEqual([OWNER.name, LEAD.name]);
  });

  // SAFETY: mutation check: dropped message_pack_results_key -> this test failed (the second email was stored)
  it('the database refuses a second email to one address for one send, whatever its case; a new send may go', async () => {
    const sendId = uuidv7();
    const queue = (to: string, causedBy = sendId) =>
      withWorkspace(app, w1, (tx) =>
        notifications.queueEmail(
          { tx, workspaceId: w1 },
          { template: 'pack-results', to, causedBy, sender: SENDER, data: REPORT },
        ),
      );
    await queue(OWNER.email);
    await expect(queue(OWNER.email.toUpperCase())).rejects.toMatchObject({
      constraint: 'message_pack_results_key',
    });
    expect(await emails(sendId)).toHaveLength(1);
    await expect(queue(OWNER.email, uuidv7())).resolves.toBeDefined();
  });
});

describe('Scenario Outline: Nothing is sent', () => {
  // SAFETY: mutation check: removed the decided check from releasing() -> this test failed (the undecided pack was sent)
  it('refuses an undecided pack: on the preview, the send and the copy', async () => {
    const before = await written();
    const refused = { code: 'pack_not_ready' };
    const content = { report: REPORT };
    await expect(sendAs(AYESHA, w1, { pack: undecidedPackId })).rejects.toMatchObject(refused);
    await expect(as(AYESHA, w1, (ctx) => decisions.checkResults(ctx, undecidedPackId, content))).rejects.toMatchObject(
      refused,
    );
    await expect(as(AYESHA, w1, (ctx) => decisions.exportResults(ctx, undecidedPackId, content))).rejects.toMatchObject(
      refused,
    );
    expect(await written()).toEqual(before);
  });

  // SAFETY: mutation check: removed the carriesRawFileOrContact check from releasing() -> this test failed (each was sent)
  it.each([
    ['a phone number in a quoted source', { summaries: [{ quote: 'call me on +971 50 123 4567' }] }],
    // SAFETY: mutation check: put back the international pattern alone -> this case failed (it was sent)
    ['a local phone number in a quoted source', { summaries: [{ quote: 'call me on 050 123 4567' }] }],
    ['a local phone number in a source label', { summaries: [{ label: 'CV 0501234567' }] }],
    ["a candidate's email", { summaries: [{ quote: 'sara.alqahtani@example.com' }] }],
    ['a file link', { summaries: [{ quote: 'https://stcredalent.blob.core.windows.net/cv/sara.pdf' }] }],
  ])('refuses %s, queuing nothing', async (_what, extra) => {
    const before = await written();
    await expect(sendAs(AYESHA, w1, { content: { report: REPORT, ...extra } })).rejects.toMatchObject({
      code: 'raw_data_in_view',
    });
    expect(await written()).toEqual(before);
  });

  it('refuses an address listed twice, or an address as the name', async () => {
    const before = await written();
    await expect(
      sendAs(AYESHA, w1, { recipients: [OWNER, { ...LEAD, email: 'Hassan.Barakat@example.com' }] }),
    ).rejects.toThrow('duplicate_email');
    await expect(sendAs(AYESHA, w1, { recipients: [{ ...OWNER, name: OWNER.email }] })).rejects.toThrow();
    expect(await written()).toEqual(before);
  });
});

describe('Scenario Outline: Only the job recruiters and admins', () => {
  // SAFETY: mutation check: removed authorize from preparing() -> this test failed (the hiring owner's email was queued)
  it.each([
    ['Hassan Barakat, the hiring owner', HASSAN],
    ['Rami Panel, an interviewer on the job', RAMI],
  ])('%s is refused (403), with nothing queued or audited', async (_who, userId) => {
    const before = await written();
    await expect(sendAs(userId, w1)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      as(userId, w1, (ctx) => decisions.checkResults(ctx, packId, { report: REPORT })),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      as(userId, w1, (ctx) => decisions.exportResults(ctx, packId, { report: REPORT })),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(await written()).toEqual(before);
  });

  it("another workspace's pack and its emails are not found, also with the repository filter removed", async () => {
    const sendId = uuidv7();
    await sendAs(AYESHA, w1, { sendId });
    await expect(sendAs(OMAR, w2)).rejects.toMatchObject({ code: 'pack_not_found' });
    const [pack, messages, statuses] = await withWorkspace(app, w2, async (tx) => [
      await tx.execute(sql`select id from decisions.pack where id = ${packId}`),
      await tx.execute(sql`select id from notifications.message where caused_by = ${sendId}`),
      // Its own workspace's filter given W1's id: only row-level security stands in the way.
      await messageStatuses({ tx, workspaceId: w1 }, [(await emails(sendId))[0]?.id ?? '']),
    ]);
    expect([pack.length, messages.length, statuses.size]).toEqual([0, 0, 0]);
  });
});

describe('Scenario: An email that does not arrive', () => {
  it("a bounce report marks only that recipient's send", async () => {
    const sendId = uuidv7();
    await sendAs(AYESHA, w1, { sendId });
    const [owner, lead] = (await entries(sendId)).map((e) => e.after['messageId'] ?? '');
    if (!owner || !lead) throw new Error('Two entries expected');
    await admin.execute(sql`update notifications.message set status = 'sent', provider_message_id = 'acs-' || id
      where caused_by = ${sendId}`);
    await handleEventGrid(app, [
      {
        id: uuidv7(),
        eventType: 'Microsoft.Communication.EmailDeliveryReportReceived',
        subject: 'sender/DoNotReply@credalent.example/message/x',
        eventTime: NOW.toISOString(),
        dataVersion: '1.0',
        data: {
          sender: 'DoNotReply@credalent.example',
          recipient: OWNER.email,
          messageId: `acs-${owner}`,
          status: 'Bounced',
        },
      },
    ]);
    const statuses = await withWorkspace(app, w1, (tx) => messageStatuses({ tx, workspaceId: w1 }, [owner, lead]));
    expect([statuses.get(owner), statuses.get(lead)]).toEqual(['bounced', 'sent']);
  });
});

describe('Scenario: Email is off in the pilot', () => {
  it('the copy is audited as pack.exported with "text", and queues nothing', async () => {
    const before = await written();
    await as(AYESHA, w1, (ctx) => decisions.exportResults(ctx, packId, { report: REPORT }));
    expect(await written()).toEqual({ ...before, audits: Number(before?.['audits']) + 1 });
    const [entry] = await admin.execute<Entry>(
      sql`select actor_id, subject_id, coalesce(note, (select n.text from audit.note n where n.id = note_id)) as note, after from audit.entry where action = 'pack.exported'`,
    );
    expect(entry).toEqual({ actor_id: AYESHA, subject_id: packId, note: null, after: { jobId, format: 'text' } });
  });
});

describe("What is only the candidate's word", () => {
  // SAFETY: mutation check: readInspectedItemIdsAsSystem kept every row -> this test failed (the note and the CV listed)
  it('a typed portal note and a CV are not inspected, submitted work and an interviewer note are; another workspace reads none', async () => {
    const ids = await as(AYESHA, w1, async (ctx) => {
      const made: string[] = [];
      for (const [kind, provenance, strength] of [
        ['portal_submission', 'claim', 'claim'],
        ['cv', 'claim', 'supporting'],
        ['document', 'submitted', 'medium'],
        ['interview_note', 'submitted', 'claim'],
      ] as const) {
        const { itemIds } = await evidence.recordEvidence(ctx, {
          candidateId: sara,
          source: {
            kind,
            label: kind,
            url: null,
            blobFileId: null,
            capturedAt: NOW,
            checkedAt: null,
            checkMethod: null,
          },
          items: [{ excerpt: `Synthetic ${kind}`, excerptSpan: null, provenance, strength, limit: 'Synthetic.' }],
          synthetic: true,
        });
        made.push(...itemIds);
      }
      return made;
    });
    const inspected = await withWorkspace(app, w1, (tx) => readInspectedItemIdsAsSystem(tx, w1, [...ids, uuidv7()]));
    expect(ids.map((itemId) => inspected.has(itemId))).toEqual([false, false, true, true]);
    expect(inspected.size).toBe(2);
    expect((await withWorkspace(app, w2, (tx) => readInspectedItemIdsAsSystem(tx, w1, ids))).size).toBe(0);
    // AIV-P1-785: every held item but the interviewer's; one no longer held is not among them.
    // SAFETY: mutation check: dropped the source kind condition from readItemIdsButNotesAsSystem -> this test failed
    const quotable = await withWorkspace(app, w1, (tx) => readItemIdsButNotesAsSystem(tx, w1, [...ids, uuidv7()]));
    expect(ids.map((itemId) => quotable.has(itemId))).toEqual([true, true, true, false]);
    expect(quotable.size).toBe(3);
    expect((await withWorkspace(app, w2, (tx) => readItemIdsButNotesAsSystem(tx, w1, ids))).size).toBe(0);
  });
});
