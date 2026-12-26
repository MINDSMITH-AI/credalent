import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import { createEvidence } from '@credalent/evidence/composition';
import { createIdentity } from '@credalent/identity/composition';
import { createCandidateJobResolver, createIntake } from '@credalent/intake/composition';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { log } from '@credalent/observability';
import type { WorkspaceContext, WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces, personErasure } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// AIV-P1-548: a person's click confirms anything that contacts or moves a candidate, on real PostgreSQL as the non-owner
// aivera_app role: the web app's own tools (the model's calls) and its own confirm page and server action (the member's
// click), with the real modules behind them. The wording of each preview is in apps/web/src/features/mcp/services.
// Synthetic cast only (personas.md).

const web = vi.hoisted(() => ({
  db: (): unknown => null,
  identity: (): unknown => null,
  /** The signed-in member; null when signed out. */
  session: null as string | null,
  /** Minutes the app's clock is ahead of the real one: only a confirmation's age is read against it here. */
  minutesLater: 0,
}));
vi.mock('../../../apps/web/src/server/env.ts', () => ({
  env: () => ({
    PILOT_MODE: 'off',
    APP_ENV: 'local',
    OUTBOUND: 'on',
    AUTH_URL: 'https://app.credalent.example',
    ADMIN_SECOND_FACTOR: 'off',
    NOTIFICATIONS_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
  }),
}));
vi.mock('../../../apps/web/src/server/db.ts', () => ({
  getDb: () => web.db(),
  getSideDb: () => web.db(),
  getProbeDb: () => web.db(),
}));
vi.mock('../../../apps/web/src/server/clock.ts', () => ({
  clock: () => new Date(Date.now() + web.minutesLater * 60_000),
}));
vi.mock('../../../apps/web/src/server/auth.ts', () => ({
  getIdentity: () => web.identity(),
  getSessionUserId: async () => web.session,
  sessionProof: async () => null,
}));
vi.mock('../../../apps/web/node_modules/next/navigation.js', () => ({
  forbidden: () => {
    throw Object.assign(new Error('forbidden'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;403' });
  },
  unauthorized: () => {
    throw Object.assign(new Error('unauthorized'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;401' });
  },
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));

type View = { status: string; message: string; summary: string | null };
type ToolResult = { isError?: boolean; content: { text: string }[]; structuredContent?: { confirmationId?: string } };
type Tool = { call: (caller: object, args: object) => Promise<ToolResult> };
/** The web app's code under test, loaded by path in beforeAll: the app's own tsconfig checks those files. */
let tools: { requestEvidence: Tool; chooseForInterview: Tool; sendInterviewInvitation: Tool };
/** The page's load and its "Confirm", as the signed-in member. */
let open: (id: string) => Promise<View | null>;
let click: (id: string) => Promise<View>;
const webFile = (path: string) => join(import.meta.dirname, '../../../apps/web/src/features', path);

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const LINK = 'https://app.credalent.example/app/connector/confirm/';
const STALE = 'This preview has expired or changed. Ask Claude to prepare it again.';
const CONFIRMED = 'Confirmed in Credalent, prepared in Claude';

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let audit: ReturnType<typeof createAudit>;
let evidence: ReturnType<typeof createEvidence>;
let intake: ReturnType<typeof createIntake>;
let meridian: string;
let demo: string;
let jobId: string;
let competencyId: string;
/** Huda admin; Ayesha and Salma recruiters in Meridian Talent; Nadia admin of another workspace. */
const people = { huda: '', ayesha: '', salma: '', nadia: '' };

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const asHuda = <T>(fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId: people.huda, secondFactor: true }, meridian, fn);

/** What Claude does with Ayesha's grant: a call as her, in Meridian Talent. */
const fromClaude = (tool: Tool, args: object) =>
  tool.call(
    {
      userId: people.ayesha,
      grantId: crypto.randomUUID(),
      workspaceChosen: true,
      workspaceId: meridian,
      scope: 'write',
      client: 'Claude',
    },
    args,
  );
const textOf = (result: ToolResult) => result.content[0]?.text ?? '';
async function prepare(tool: Tool, args: object): Promise<string> {
  const result = await fromClaude(tool, args);
  expect(result.isError, textOf(result)).toBeFalsy();
  const id = result.structuredContent?.confirmationId ?? '';
  expect(textOf(result).endsWith(`Nothing is sent until you confirm it in Credalent: ${LINK}${id}`)).toBe(true);
  return id;
}
const usedAt = async (id: string) =>
  (
    await admin.execute<{ used_at: string | null }>(
      sql`select used_at from workspaces.connector_confirmations where id = ${id}`,
    )
  )[0]?.used_at;
/** What a change would write: emails queued, stages, sent requests and every audit entry. */
const written = async () =>
  (
    await admin.execute<{ emails: number; interviewing: number; sent: number; entries: number }>(sql`
      select (select count(*)::int from notifications.message) as emails,
        (select count(*)::int from intake.application where stage = 'interview') as interviewing,
        (select count(*)::int from evidence.request where status = 'sent') as sent,
        (select count(*)::int from audit.entry) as entries`)
  )[0];

let emails = 0;
/** An applicant of the job, assessed, with an email on file and one open claim. */
async function applicant(displayName: string) {
  const email = `candidate-${++emails}@example.com`;
  const { personId } = await asHuda((ctx) =>
    intake.receiveApplication(ctx, {
      jobId,
      source: 'careers_page',
      person: { displayName, synthetic: true, identifiers: [{ type: 'email', value: email }] },
    }),
  );
  await admin.execute(sql`update intake.application set held = false where person_id = ${personId}`);
  await asHuda((ctx) =>
    evidence.recordEvidence(ctx, {
      candidateId: personId,
      source: {
        kind: 'cv',
        label: 'CV',
        url: null,
        blobFileId: null,
        capturedAt: new Date('2026-11-10T08:00:00Z'),
        checkedAt: null,
        checkMethod: null,
      },
      items: [
        {
          excerpt: 'built the evaluation harness for the support assistant',
          excerptSpan: null,
          provenance: 'claim',
          strength: 'supporting',
          limit: 'A claim until a second source supports it.',
          competencies: [{ jobId, competencyId, level: 4 }],
        },
      ],
      synthetic: true,
    }),
  );
  return personId;
}
/** An applicant whose evidence request is drafted with its message saved, so no model is asked. */
async function asked(displayName: string) {
  const candidateId = await applicant(displayName);
  const request = await asHuda(async (ctx) => {
    const draft = await evidence.createDraftRequest(ctx, { candidateId, jobId });
    await evidence.saveRequestMessage(ctx, draft.id, 'Hi, could you share a design note or a repository?');
    return draft;
  });
  return { candidateId, requestId: request.id };
}
const turnConnector = (enabled: boolean) =>
  asHuda((ctx) => workspaces.setConnector(ctx, { enabled, reason: 'Synthetic: the test turns it off and on' }));
/** What it gives, or the digest of the page it refuses with. */
const answer = (work: Promise<unknown>) => work.catch((error: { digest?: string }) => error.digest);
const setRole = (userId: string, role: string) =>
  admin.execute(
    sql`update workspaces.member set role = ${role} where user_id = ${userId} and workspace_id = ${meridian}`,
  );

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 6 });
  audit = createAudit(app);
  workspaces = createWorkspaces(app, audit);
  const jobs = createJobs(workspaces, audit);
  const identity = createIdentity(app, { trustedIssuer: 'https://tenant.credalent.example' });
  web.db = () => app;
  web.identity = () => identity;
  intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
  evidence = createEvidence(
    workspaces,
    audit,
    undefined,
    createCandidateJobResolver(jobs),
    undefined,
    undefined,
    createApprovedRubricReads().approvedRubric,
  );

  for (const [key, displayName] of [
    ['huda', 'Huda Al Mansoori'],
    ['ayesha', 'Ayesha Perera'],
    ['salma', 'Salma Pilot'],
    ['nadia', 'Nadia Freelance'],
  ] as const)
    people[key] = (
      await identity.upsertUserFromIdToken({
        issuer: 'https://tenant.credalent.example',
        subject: key,
        email: `${key}@example.com`,
        emailVerified: true,
        displayName,
      })
    ).id;
  const workspace = async (name: string, creatorUserId: string) =>
    (await workspaces.createWorkspace({ name, company: name, hiringFocus: 'AI', synthetic: true, creatorUserId })).id;
  meridian = await workspace('Meridian Talent', people.huda);
  demo = await workspace('Demo Hiring Co', people.nadia);
  for (const userId of [people.ayesha, people.salma])
    await withWorkspace(app, meridian, (tx) =>
      tx.execute(
        sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${meridian}, ${userId}, 'recruiter', 'active')`,
      ),
    );
  await asHuda(async (ctx) => {
    await workspaces.setConnector(ctx, { enabled: true, reason: 'Pilot recruiters asked for it' });
    jobId = (
      await jobs.createJob(ctx, {
        title: 'Senior AI Engineer',
        jobType: 'software_engineering',
        description: 'Synthetic role.',
        synthetic: true,
      })
    ).id;
    const rubric = await jobs.saveRubric(ctx, jobId, {
      successStatement: 'Ships.',
      competencies: ['LLM evaluation', 'Python', 'Retrieval', 'Privacy', 'Writing'].map((name) => ({
        name,
        evidenceExpected: `Evidence for ${name}`,
        weightPercent: 20,
        levelNeeded: 3,
        type: 'mandatory' as const,
        origin: 'from_description' as const,
      })),
    });
    await jobs.submitRubric(ctx, rubric.id);
    await jobs.approveRubric(ctx, rubric.id, 'Synthetic: approved for the test.');
    const approved = await createApprovedRubricReads().approvedRubric(ctx.tx, meridian, jobId);
    competencyId = approved?.competencies[0]?.id ?? '';
  });

  const [requests, interviews, load, confirm] = await Promise.all([
    import(webFile('mcp/services/requestEvidence.ts')),
    import(webFile('mcp/services/interviews.ts')),
    import(webFile('mcp-confirm/services/loadConfirm.ts')),
    import(webFile('mcp-confirm/services/confirmChange.ts')),
  ]);
  tools = { ...requests, ...interviews };
  open = load.loadConfirm;
  click = confirm.confirmChange;
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

beforeEach(() => {
  web.session = people.ayesha;
  web.minutesLater = 0;
});

// SAFETY: mutation check: mcpWriteTool let the model's confirm apply for a person-confirmed tool -> both tests below failed
const refusedThenClicked = async (tool: Tool, args: object, done: string) => {
  const id = await prepare(tool, args);
  const before = await written();
  const refused = await fromClaude(tool, { ...args, confirmationId: id });
  expect(refused.isError).toBe(true);
  expect(textOf(refused)).toBe(`Only you can confirm this, in Credalent: ${LINK}${id}. Nothing was sent or changed.`);
  expect(await written()).toEqual(before);
  expect(await usedAt(id)).toBeNull();
  expect((await click(id)).message).toBe(done);
  expect(await usedAt(id)).not.toBeNull();
};

describe('Scenario Outline: The assistant alone cannot confirm a change that contacts or moves a candidate', () => {
  it('Request evidence from a candidate', async () => {
    const { candidateId } = await asked('Priya Nair');
    await refusedThenClicked(tools.requestEvidence, { candidateId, jobId }, 'Sent. You can go back to Claude.');
  });

  it('Choose a candidate for interview, then send its invitation', async () => {
    const candidateId = await applicant('Omar Al Suwaidi');
    const reason = 'Strongest backed score on LLM evaluation';
    // Two days ahead: an invitation needs a time still to come.
    const startsAt = new Date(Date.now() + 2 * 24 * 3_600_000).toISOString();
    await refusedThenClicked(
      tools.chooseForInterview,
      { jobId, candidateId, reason, startsAt, interviewerId: people.huda },
      'Done. You can go back to Claude.',
    );
    // The recruiter's own reason and how it was confirmed, on the one entry, in the note erasure can delete (ADR-025).
    const [moved] = await admin.execute(sql`
      select e.actor_id, n.text, e.after ->> 'client' as client, e.after ->> 'tool' as tool from audit.entry e
      join audit.note n on n.id = e.note_id
      where e.action = 'application.stage_changed' and e.after ->> 'candidateId' = ${candidateId}`);
    expect(moved).toEqual({
      actor_id: people.ayesha,
      text: `${reason} · ${CONFIRMED}`,
      client: 'Claude',
      tool: 'choose_for_interview',
    });

    const [interview] = await admin.execute<{ id: string }>(
      sql`select id from interviews.interview where candidate_id = ${candidateId}`,
    );
    const interviewId = interview?.id ?? '';
    await refusedThenClicked(tools.sendInterviewInvitation, { interviewId }, 'Sent. You can go back to Claude.');
    expect((await audit.listFor(meridian, { type: 'interview', id: interviewId })).at(-1)).toMatchObject({
      action: 'interview.invitation_sent',
      actor: { type: 'user', id: people.ayesha },
      note: CONFIRMED,
      after: { via: 'connector', client: 'Claude', tool: 'send_interview_invitation' },
    });
  });
});

describe('Scenario: Ayesha’s click applies the change once, audited as prepared in Claude', () => {
  it('shows the request, sends it once at the click, and the link then opens nothing', async () => {
    const { candidateId, requestId } = await asked('Sara Al Qahtani');
    const id = await prepare(tools.requestEvidence, { candidateId, jobId });
    web.minutesLater = 3;
    const before = await written();
    const shown = await open(id);
    expect(shown).toMatchObject({ status: 'ready', message: 'Prepared in Claude. Nothing has been sent yet.' });
    expect(shown?.summary).toContain('Request evidence from Sara Al Qahtani for Senior AI Engineer.');
    expect(shown?.summary).toContain('Hi, could you share a design note or a repository?');
    // Opening the page changes nothing.
    expect(await written()).toEqual(before);

    // SAFETY: mutation check: dropped the useConfirmation check from byPerson -> this test failed (the second click
    // reached the tool instead of finding the preview used)
    const both = await Promise.all([click(id), click(id)]);
    expect(both.map((view) => view.status).toSorted()).toEqual(['done', 'stale']);
    expect(both.find((view) => view.status === 'done')?.message).toBe('Sent. You can go back to Claude.');
    const [queued] = await admin.execute(
      sql`select count(*)::int as n from notifications.message where caused_by = ${requestId}`,
    );
    expect(queued).toEqual({ n: 1 });
    const entries = await audit.listFor(meridian, { type: 'evidence_request', id: requestId });
    expect(entries.filter((e) => e.action === 'evidence_request.sent')).toEqual([
      expect.objectContaining({
        actor: { type: 'user', id: people.ayesha },
        note: CONFIRMED,
        after: expect.objectContaining({ via: 'connector', client: 'Claude', tool: 'request_evidence' }),
      }),
    ]);
    expect(await open(id)).toEqual({ status: 'stale', message: STALE, summary: null });
  });

  // SAFETY: mutation check: byPerson called useConfirmation after `apply` -> this test failed (written after the entry)
  it('the audit entry is the last write: it fails, and the send and the confirmation are undone', async () => {
    const { candidateId, requestId } = await asked('Daniel Novak');
    const id = await prepare(tools.requestEvidence, { candidateId, jobId });
    // Refuses the entry with UA001 when everything else of the send is already written, else UA002.
    await admin.$client.unsafe(`
      create function public.refuse_sent() returns trigger language plpgsql security definer as $$ begin
        raise exception using errcode = case when
          (select status = 'sent' from evidence.request where id = new.subject_id::uuid)
          and exists (select 1 from notifications.message where caused_by = new.subject_id::uuid)
          and (select used_at is not null from workspaces.connector_confirmations where id = '${id}')
          then 'UA001' else 'UA002' end;
      end $$;
      create trigger refuse_sent before insert on audit.entry for each row
        when (new.action = 'evidence_request.sent') execute function public.refuse_sent();`);
    try {
      await expect(click(id)).rejects.toThrow('UA001');
    } finally {
      await admin.$client.unsafe('drop trigger refuse_sent on audit.entry; drop function public.refuse_sent();');
    }
    expect(await usedAt(id)).toBeNull();
    const [request] = await admin.execute(sql`select status from evidence.request where id = ${requestId}`);
    expect(request).toEqual({ status: 'draft' });
    // Unused, so she can still confirm it.
    expect((await click(id)).status).toBe('done');
  });
});

describe('Scenario Outline: A click by anyone else, too late or on a changed preview changes nothing', () => {
  let id: string;
  let candidateId: string;
  let n = 0;
  beforeEach(async () => {
    ({ candidateId } = await asked(`Sara Al Qahtani ${++n}`));
    id = await prepare(tools.requestEvidence, { candidateId, jobId });
  });
  /** Opens the page, then posts its click (forged where the page shows none): nothing is written or names Sara. */
  const changesNothing = async (page: unknown, posted: unknown) => {
    const before = await written();
    const logged = (['error', 'warn', 'info'] as const).map((level) => vi.spyOn(log, level));
    const answers = [await answer(open(id)), await answer(click(id))];
    expect(answers).toEqual([page, posted]);
    expect(JSON.stringify([answers, logged.map((level) => level.mock.calls)])).not.toContain('Sara');
    expect(await written()).toEqual(before);
    expect(await usedAt(id)).toBeNull();
  };
  const stale = { status: 'stale', message: STALE, summary: null };
  const FORBIDDEN = 'NEXT_HTTP_ERROR_FALLBACK;403';
  const SIGN_IN = 'NEXT_HTTP_ERROR_FALLBACK;401';

  // SAFETY: mutation check: `open` ignored expiresAt and useConfirmation dropped gt(expiresAt) -> this test failed (sent)
  it('Ayesha, 11 minutes after the preview', async () => {
    web.minutesLater = 11;
    await changesNothing(stale, stale);
  });

  // SAFETY: mutation check: dropped `openClaims` from request_evidence's `confirms` -> this test failed (shown and sent)
  it('Ayesha, after Sara’s open claims changed', async () => {
    // A checked repository now shows the competency, so the claim is no longer open.
    await asHuda((ctx) =>
      evidence.recordEvidence(ctx, {
        candidateId,
        source: {
          kind: 'repository',
          label: 'eval-harness',
          url: `https://code.credalent.example/sara-${n}/eval-harness`,
          blobFileId: null,
          capturedAt: new Date('2026-11-10T08:00:00Z'),
          checkedAt: new Date('2026-11-12T08:00:00Z'),
          checkMethod: 'Commit history',
        },
        items: [
          {
            excerpt: 'authored 300 of 340 commits',
            excerptSpan: null,
            provenance: 'corroborated',
            strength: 'strong',
            limit: 'Shows the code, not its use.',
            competencies: [{ jobId, competencyId, level: 4 }],
          },
        ],
        synthetic: true,
      }),
    );
    await changesNothing(stale, stale);
  });

  it('Ayesha, after an admin turned ChatGPT and Claude off', async () => {
    await turnConnector(false);
    try {
      await changesNothing(stale, stale);
    } finally {
      await turnConnector(true);
    }
  });

  // The mutation check on byPerson's own `authorize` is in features/mcp/services (requestEvidence.test.ts,
  // interviews.test.ts): here the modules behind it refuse her too.
  it('Ayesha, after an admin made her an interviewer granted no job: 403', async () => {
    await setRole(people.ayesha, 'interviewer');
    try {
      await changesNothing(FORBIDDEN, FORBIDDEN);
    } finally {
      await setRole(people.ayesha, 'recruiter');
    }
  });

  // SAFETY: mutation check: dropped eq(userId) from findConfirmation -> this test failed (Salma was shown the request)
  it('Salma, a recruiter in the same workspace: the not-found page', async () => {
    web.session = people.salma;
    await changesNothing(null, FORBIDDEN);
  });

  // SAFETY: mutation check: DISABLE + NO FORCE ROW LEVEL SECURITY on connector_confirmations -> this test failed (1 row)
  it('Nadia, a member of another workspace only: the not-found page, and RLS returns no row unfiltered', async () => {
    web.session = people.nadia;
    await changesNothing(null, FORBIDDEN);
    const rows = await withWorkspace(app, demo, (tx) =>
      tx.execute(sql`select input from workspaces.connector_confirmations`),
    );
    expect([...rows]).toEqual([]);
  });

  it('someone signed out: neither the page nor the click runs', async () => {
    web.session = null;
    await changesNothing(SIGN_IN, SIGN_IN);
  });
});

describe('The stored input', () => {
  it('is on a table that keeps FORCE ROW LEVEL SECURITY, only for a person-confirmed tool: opaque ids and typed text', async () => {
    const candidateId = await applicant('Maria Santos');
    const reason = 'Clear evidence of shipped retrieval work';
    const id = await prepare(tools.chooseForInterview, { jobId, candidateId, reason });
    const model = await workspaces.withWorkspace({ userId: people.ayesha }, meridian, (ctx) =>
      workspaces.prepareConfirmation(ctx, 'create_job_draft', { title: 'Platform Engineer' }),
    );
    const inputOf = async (confirmationId: string) =>
      (
        await admin.execute<{ input: unknown }>(
          sql`select input from workspaces.connector_confirmations where id = ${confirmationId}`,
        )
      )[0]?.input;
    expect(await inputOf(id)).toEqual({ client: 'Claude', fields: { jobId, candidateId, reason } });
    expect(await inputOf(model)).toBeNull();
    // Once confirmed, the typed reason stays in the audit note alone.
    expect((await click(id)).status).toBe('done');
    expect(await inputOf(id)).toEqual({ client: 'Claude', fields: {} });
    // The model's own kind has no page.
    expect(await open(model)).toBeNull();
    const [table] = await admin.execute(sql`select relrowsecurity as rls, relforcerowsecurity as forced
      from pg_class where oid = 'workspaces.connector_confirmations'::regclass`);
    expect(table).toEqual({ rls: true, forced: true });
  });

  // SAFETY: mutation check: workspaces' personErasure deleted nothing -> this test failed (the reason stayed)
  it('goes when the person is erased, with the recruiter’s reason; nobody else’s does (ADR-025)', async () => {
    const [maria, karim] = [await applicant('Maria Santos Two'), await applicant('Karim Nasser')];
    const reason = 'Strong writing sample';
    const id = await prepare(tools.chooseForInterview, { jobId, candidateId: maria, reason });
    const other = await prepare(tools.chooseForInterview, { jobId, candidateId: karim, reason });
    expect(await withWorkspace(app, meridian, (tx) => personErasure.erase(tx, meridian, maria))).toEqual({
      connector_confirmations: 1,
    });
    expect(await open(id)).toBeNull();
    expect((await open(other))?.status).toBe('ready');
  });
});
