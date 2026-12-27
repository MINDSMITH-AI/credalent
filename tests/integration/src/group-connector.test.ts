import { join } from 'node:path';
import { ForbiddenError, type InWorkspace } from '@credalent/workspaces';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DUNE_CLAIM, startGroupWeb, type GroupWeb } from './groupWebFixture.ts';

// AIV-P2-220 (ADR-029 point 11) against real PostgreSQL, as the non-owner aivera_app role: the web app's own ChatGPT
// and Claude tools, called as the MCP endpoint calls them (`tool.call` with the token's user and grant), and its own
// confirm page, with the real modules behind them. Layla Haddad is in "Falcon Pay desk", Rana in no group. Every
// registered tool has its case here by name: apps/web/src/server/mcp.test.ts fails for one that has none.
// Synthetic cast only (personas.md).

const web = vi.hoisted(() => ({
  db: (): unknown => null,
  identity: (): unknown => null,
  /** The signed-in member on the confirm page. */
  session: null as string | null,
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
vi.mock('../../../apps/web/src/server/auth.ts', () => ({
  getIdentity: () => web.identity(),
  getSessionUserId: async () => web.session,
  sessionProof: async () => null,
}));
// The suite makes more than a minute's 60 calls as one member.
vi.mock('../../../apps/web/src/server/rateLimit.ts', () => ({ windowLimiter: () => () => true }));
// Work a tool leaves for after its response (the scoring guide's draft) is not this suite's.
vi.mock('../../../apps/web/node_modules/next/server.js', () => ({ after: () => {} }));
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

type ToolResult = {
  isError?: boolean;
  content: { text: string }[];
  structuredContent?: { confirmationId?: string };
};
type Tool = { name: string; call: (caller: object, args: object) => Promise<ToolResult> };
type View = { status: string; message: string; summary: string | null };
const webFile = (path: string) => join(import.meta.dirname, '../../../apps/web/src/features', path);
const FORBIDDEN = 'You do not have access to this. Ask your workspace admin.';
const PAGE_403 = 'NEXT_HTTP_ERROR_FALLBACK;403';
const HIDDEN = /Dune|dispatch|Mariam|Noor/;

let g: GroupWeb;
let tools: Map<string, Tool>;
let open: (id: string) => Promise<View | null>;
let click: (id: string) => Promise<View>;

/** A tool call as Claude makes it with the member's grant, bound to Gulf Talent Partners. */
const call = (userId: string, tool: string, args: object) => {
  const found = tools.get(tool);
  if (!found) throw new Error(`No tool ${tool}`);
  const grant = { grantId: crypto.randomUUID(), workspaceChosen: true, workspaceId: g.gulf, scope: 'write' };
  return found.call({ userId, ...grant, client: 'Claude' }, args);
};
/** A step of a use case that opens its own transactions, as Layla. */
const step: InWorkspace = (work) => g.as(g.layla, work);
const textOf = (result: ToolResult) => result.content[0]?.text ?? '';
/** A write tool's preview: its confirmation id. */
async function prepare(userId: string, tool: string, args: object) {
  const result = await call(userId, tool, args);
  expect(result.isError, textOf(result)).toBeFalsy();
  return result.structuredContent?.confirmationId ?? '';
}
const usedAt = async (id: string) =>
  (
    await g.admin.execute<{ used_at: string | null }>(
      sql`select used_at from workspaces.connector_confirmations where id = ${id}`,
    )
  )[0]?.used_at;
/** What the page gives, or the digest of the page it refuses with. */
const page = (work: Promise<unknown>) => work.catch((error: { digest?: string }) => error.digest ?? String(error));

/** A job, with an applicant not yet chosen, one whose evidence request is drafted, a Round 1 interview and its client. */
type On = { jobId: string; candidateId: string; askedId: string; interviewId: string; clientId: string };
const startsAt = new Date(Date.now() + 2 * 24 * 3_600_000).toISOString();
const cv = { download_url: 'https://files.credalent.example/cv.pdf', file_id: 'file-1', mime_type: 'application/pdf' };
/** Every tool that names a job, a candidate, an interview or a client: its input for one of them. */
const INPUTS: Record<string, (on: On) => object> = {
  get_job: ({ jobId }) => ({ jobId }),
  get_job_progress: ({ jobId }) => ({ jobId }),
  get_ranking: ({ jobId }) => ({ jobId }),
  get_candidate_evidence: ({ jobId, candidateId }) => ({ jobId, candidateId }),
  get_interview_links: ({ jobId }) => ({ jobId }),
  list_interviews_to_schedule: ({ jobId }) => ({ jobId }),
  get_cv_upload_link: ({ jobId }) => ({ jobId }),
  add_cvs_from_chat: ({ jobId }) => ({ jobId, reason: 'Synthetic: CVs from the client', files: [cv] }),
  schedule_interview: ({ interviewId }) => ({
    interviewId,
    startsAt,
    interviewerId: g.layla,
    reason: 'Synthetic: the panel is free',
  }),
  choose_for_interview: ({ jobId, candidateId }) => ({ jobId, candidateId, reason: 'Synthetic: strongest claim' }),
  send_interview_invitation: ({ interviewId }) => ({ interviewId }),
  request_evidence: ({ jobId, askedId }) => ({ jobId, candidateId: askedId }),
  create_job_draft: ({ clientId }) => ({
    title: 'Falcon analyst',
    jobTypeId: 'software_engineering',
    description: 'A synthetic job.',
    clientId,
  }),
};
/** The tools that change something: refused on a job she only looks at. list_interviews_to_schedule is `interview.schedule` too. */
const WRITES = [
  'list_interviews_to_schedule',
  'get_cv_upload_link',
  'add_cvs_from_chat',
  'schedule_interview',
  'choose_for_interview',
  'send_interview_invitation',
  'request_evidence',
];
let falcon: On;
let dune: On;
const unknown = (): On => ({
  jobId: crypto.randomUUID(),
  candidateId: crypto.randomUUID(),
  askedId: crypto.randomUUID(),
  interviewId: crypto.randomUUID(),
  clientId: crypto.randomUUID(),
});

/** When Sami's Round 1 is set for; null until it is scheduled. */
const scheduledAt = async () =>
  (
    await g.admin.execute<{ at: string | null }>(
      sql`select scheduled_at as at from interviews.interview where id = ${g.samiInterview}`,
    )
  )[0]?.at;

beforeAll(async () => {
  g = await startGroupWeb(web);
  const loaded = await Promise.all(
    ['jobs.ts', 'assessment.ts', 'interviews.ts', 'requestEvidence.ts', 'uploads.ts'].map(
      (file) => import(webFile(`mcp/services/${file}`)),
    ),
  );
  tools = new Map(loaded.flatMap((module) => Object.values(module) as Tool[]).map((tool) => [tool.name, tool]));
  open = (await import(webFile('mcp-confirm/services/loadConfirm.ts'))).loadConfirm;
  click = (await import(webFile('mcp-confirm/services/confirmChange.ts'))).confirmChange;
  web.session = g.layla;
  falcon = { jobId: g.f1, candidateId: g.tarek, askedId: g.huda, interviewId: g.samiInterview, clientId: g.falcon };
  dune = { jobId: g.d1, candidateId: g.noor, askedId: g.noor, interviewId: g.mariamInterview, clientId: g.dune };
}, 600_000);

afterAll(() => g?.stop());

describe("Feature: The ChatGPT and Claude tools follow a recruiter's group (AIV-P2-220)", () => {
  it('every tool that opens a workspace has its case here', () => {
    expect([...Object.keys(INPUTS), 'list_jobs', 'list_job_types'].toSorted()).toEqual([...tools.keys()].toSorted());
  });

  // SAFETY: mutation check: `memberReach` returning null for a recruiter in a group (workspaces context.ts) -> every
  // row of this outline failed (each tool answered about the Dune Logistics job; create_job_draft previewed its client)
  it.each(Object.keys(INPUTS))(
    'Scenario Outline: The assistant cannot act on hidden work. %s answers a Dune Logistics id as an unknown one, and writes nothing',
    async (tool) => {
      const input = INPUTS[tool];
      if (!input) throw new Error(tool);
      const before = await g.rows();
      const hidden = await call(g.layla, tool, input(dune));
      expect(hidden.isError, textOf(hidden)).toBe(true);
      expect(hidden).toEqual(await call(g.layla, tool, input(unknown())));
      // A new job names a client, not a job: an unknown client's sentence. Everything else: no access.
      if (tool !== 'create_job_draft') expect(textOf(hidden)).toBe(FORBIDDEN);
      expect(await g.rows()).toEqual(before);
    },
  );

  // SAFETY: mutation check: `memberReach` returning null for a recruiter in a group -> this test failed (list_jobs
  // listed "Dune dispatcher · Dune Logistics" to Layla)
  it('Scenario Outline: Nothing hidden comes back. The lists hold her jobs, their clients and their candidates only', async () => {
    const jobs = await call(g.layla, 'list_jobs', {});
    expect(textOf(jobs)).toContain('Falcon engineer · Falcon Pay');
    expect(JSON.stringify(jobs)).not.toMatch(HIDDEN);
    expect(textOf(await call(g.rana, 'list_jobs', {}))).toContain('Dune dispatcher · Dune Logistics');

    const ranking = await call(g.layla, 'get_ranking', { jobId: g.f1 });
    for (const name of ['Tarek Mansour', 'Sami Haddad', 'Huda Karim']) expect(textOf(ranking)).toContain(name);
    expect(JSON.stringify(ranking)).not.toMatch(HIDDEN);

    // One candidate, one record: Tarek on her job, with nothing of his Dune Logistics application.
    const [item] = await g.admin.execute<{ id: string }>(
      sql`select id from evidence.item where excerpt = ${DUNE_CLAIM} and candidate_id = ${g.tarek}`,
    );
    const evidence = JSON.stringify(
      await call(g.layla, 'get_candidate_evidence', { jobId: g.f1, candidateId: g.tarek }),
    );
    expect(evidence).toContain('Tarek Mansour');
    expect(evidence).not.toMatch(HIDDEN);
    expect(evidence).not.toContain(item?.id);
    expect(evidence).not.toContain(g.d1);

    const links = await call(g.layla, 'get_interview_links', { jobId: g.f1 });
    expect(textOf(links)).toContain('Sami Haddad · Round 1');
    expect(JSON.stringify(links)).not.toMatch(HIDDEN);
    expect(textOf(await call(g.layla, 'list_job_types', {}))).toContain('Software engineering');
  });

  it('list_interviews_to_schedule names who may interview on the job: not a recruiter whose group does not reach it', async () => {
    const hers = textOf(await call(g.layla, 'list_interviews_to_schedule', { jobId: g.f1 }));
    expect(hers).toContain('Sami Haddad · Round 1');
    expect(hers).toMatch(/Interviewers to choose from: Layla Haddad \(.*\), Omar Agency \(.*\), Rana Recruiter/);
    const others = textOf(await call(g.rana, 'list_interviews_to_schedule', { jobId: g.d1 }));
    expect(others).toMatch(/Interviewers to choose from: Omar Agency \(.*\), Rana Recruiter/);
    expect(others).not.toContain('Layla');
  });

  it('Scenario: No group, no change. Rana reads and prepares on the Dune Logistics job as before', async () => {
    for (const tool of ['get_job', 'get_job_progress', 'get_ranking', 'get_interview_links', 'add_cvs_from_chat']) {
      const result = await call(g.rana, tool, INPUTS[tool]?.(dune) ?? {});
      expect(result.isError, `${tool}: ${textOf(result)}`).toBeFalsy();
    }
    expect(
      textOf(await call(g.rana, 'get_candidate_evidence', INPUTS['get_candidate_evidence']?.(dune) ?? {})),
    ).toContain('Noor Aziz');
  });

  // SAFETY: mutation check: removed the lookJobIds line from `authorize` (workspaces context.ts) -> this test failed
  // (list_interviews_to_schedule answered on the job she only looks at)
  it('a job she only looks at: the read tools answer, the tools that change something are refused, nothing is written', async () => {
    await g.as(g.omar, (ctx) => g.workspaces.setJobChoice(ctx, { userId: g.layla, jobId: g.d1, choice: 'look' }));
    try {
      for (const tool of Object.keys(INPUTS).filter((name) => name !== 'create_job_draft' && !WRITES.includes(name))) {
        const result = await call(g.layla, tool, INPUTS[tool]?.(dune) ?? {});
        expect(result.isError, `${tool}: ${textOf(result)}`).toBeFalsy();
      }
      const before = await g.rows();
      for (const tool of WRITES) {
        const result = await call(g.layla, tool, INPUTS[tool]?.(dune) ?? {});
        expect(textOf(result), tool).toBe(FORBIDDEN);
      }
      expect(await g.rows()).toEqual(before);
    } finally {
      await g.as(g.omar, (ctx) => g.workspaces.setJobChoice(ctx, { userId: g.layla, jobId: g.d1, choice: null }));
    }
  });

  describe('Scenario: An old confirmation. An admin takes the job out of her reach, then she confirms', () => {
    // The model's own confirm (schedule_interview): the second call runs the whole chain again.
    // SAFETY: mutation check: `memberReach` returning null for a recruiter in a group -> this test failed (the confirm
    // scheduled the interview while the job was marked "Not on it")
    it('the assistant’s confirm is refused as an unknown interview is, and the preview is left unused', async () => {
      const args = INPUTS['schedule_interview']?.(falcon) ?? {};
      const id = await prepare(g.layla, 'schedule_interview', args);
      await g.hideFromLayla(g.f1, true);
      const before = await g.rows();
      try {
        const refused = await call(g.layla, 'schedule_interview', { ...args, confirmationId: id });
        expect(refused.isError).toBe(true);
        expect(textOf(refused)).toBe(FORBIDDEN);
        expect(await g.rows()).toEqual(before);
        expect(await usedAt(id)).toBeNull();
        expect(await scheduledAt()).toBeNull();
      } finally {
        await g.hideFromLayla(g.f1, false);
      }
      // Hers again: the same confirm now schedules it, so it was her reach that refused.
      const done = await call(g.layla, 'schedule_interview', { ...args, confirmationId: id });
      expect(done.isError, textOf(done)).toBeFalsy();
      expect(await scheduledAt()).not.toBeNull();
    });

    // Her own click on the confirm page (choose_for_interview): `byPerson` authorises on the stored job as it is now.
    // SAFETY: mutation check: removed `authorize` from `byPerson` (apps/web/src/server/mcp.ts) -> this test failed
    // (the page and the click answered with intake's "job not found" in place of 403; the modules behind still refused)
    it('her click is refused with 403, the page shows nothing of the change, and nothing is written', async () => {
      const id = await prepare(g.layla, 'choose_for_interview', INPUTS['choose_for_interview']?.(falcon) ?? {});
      expect((await open(id))?.summary).toContain('This moves Tarek Mansour to Round 1.');
      await g.hideFromLayla(g.f1, true);
      const before = await g.rows();
      try {
        expect([await page(open(id)), await page(click(id))]).toEqual([PAGE_403, PAGE_403]);
        expect(await g.rows()).toEqual(before);
        expect(await usedAt(id)).toBeNull();
      } finally {
        await g.hideFromLayla(g.f1, false);
      }
      expect((await click(id)).message).toBe('Done. You can go back to Claude.');
      const [stage] = await g.admin.execute(
        sql`select stage from intake.application where person_id = ${g.tarek} and job_id = ${g.f1}`,
      );
      expect(stage).toEqual({ stage: 'interview' });
    });
  });

  it('on her own job the tools that contact a candidate work as for anyone: an invitation and an evidence request are sent at her click', async () => {
    // The interview the scenario above scheduled.
    const invitation = await prepare(g.layla, 'send_interview_invitation', { interviewId: g.samiInterview });
    expect((await click(invitation)).message).toBe('Sent. You can go back to Claude.');
    const [queued] = await g.admin.execute(sql`select count(*)::int as n from notifications.message`);
    expect(queued).toEqual({ n: 1 });
    const request = await prepare(g.layla, 'request_evidence', INPUTS['request_evidence']?.(falcon) ?? {});
    expect((await click(request)).message).toBe('Sent. You can go back to Claude.');
    const [sent] = await g.admin.execute(
      sql`select status from evidence.request where candidate_id = ${g.huda} and job_id = ${g.f1}`,
    );
    expect(sent).toEqual({ status: 'sent' });
  });

  it('a job she adds for her group’s client is hers; one for a client outside it is never created', async () => {
    const args = INPUTS['create_job_draft']?.(falcon) ?? {};
    const id = await prepare(g.layla, 'create_job_draft', args);
    const created = await call(g.layla, 'create_job_draft', { ...args, confirmationId: id });
    expect(created.isError, textOf(created)).toBeFalsy();
    expect(textOf(await call(g.layla, 'list_jobs', {}))).toContain('Falcon analyst · Falcon Pay');
    const [made] = await g.admin.execute(sql`select count(*)::int as n from jobs.job where title = 'Falcon analyst'`);
    expect(made).toEqual({ n: 1 });
  });

  // The files it stores are linked after the response, each read naming the stored job: that is proven with the
  // files port faked in apps/web/src/features/mcp/services/uploads.test.ts (this suite has no blob storage).
  it('add_cvs_from_chat prepares on her own job', async () => {
    const preview = await call(g.layla, 'add_cvs_from_chat', INPUTS['add_cvs_from_chat']?.(falcon) ?? {});
    expect(preview.isError, textOf(preview)).toBeFalsy();
    expect(textOf(preview)).toContain('Add 1 CV (1 PDF) to Falcon engineer?');
  });

  // The web app's own profile page, with the sources recorded with no read of their own, as the demo's seed does.
  // SAFETY: mutation check: `sees` in getCvParse replaced by a refusal of a missing read -> this test failed (her own
  // job's profile was the 403 page)
  it('the profile page opens for a person on her job, with nothing of the other job, and not for one who is not', async () => {
    const { loadProfile } = await import(webFile('evidence-profile/services/loadProfile.ts'));
    const profile = await loadProfile(g.tarek, g.f1);
    expect(typeof profile).toBe('object');
    expect(JSON.stringify(profile)).toContain('Tarek Mansour');
    // His CV is one record both groups share, so its line is hers to read; nothing else of the other job is there: not
    // the job, its id, its client, its score or its competencies.
    const said = JSON.stringify(profile).replaceAll(DUNE_CLAIM, '');
    expect(said).not.toMatch(HIDDEN);
    expect(said).not.toContain(g.d1);
    expect(await loadProfile(g.mariam, g.f1)).toBe('notFound');
    expect(await loadProfile(g.tarek, g.d1)).toBe('notFound');
  });

  it('what the model writes about a candidate is refused for a person or a job she does not see', async () => {
    for (const [candidateId, jobId] of [
      [g.mariam, g.d1],
      [g.mariam, g.f1],
      [g.tarek, g.d1],
    ] as const) {
      await expect(g.assessment.explainRanking(step, candidateId, jobId)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(g.assessment.suggestInterviewQuestions(step, candidateId, jobId)).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    }
  });

  it('get_cv_upload_link gives her a link for her own job', async () => {
    const link = await call(g.layla, 'get_cv_upload_link', INPUTS['get_cv_upload_link']?.(falcon) ?? {});
    expect(link.isError, textOf(link)).toBeFalsy();
  });
});
