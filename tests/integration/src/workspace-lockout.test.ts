import { join } from 'node:path';
import { createAudit } from '@credalent/audit/composition';
import { withWorkspace } from '@credalent/db/with-workspace';
import { createPublicJobs } from '@credalent/jobs/composition';
import { WorkspacePausedError, type StatusChange } from '@credalent/workspaces';
import { createWorkspaceDirectory } from '@credalent/workspaces/composition';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startGroupWeb, type GroupWeb } from './groupWebFixture.ts';

// AIV-P2-037 (owner, 17 Dec 2026): a suspended workspace opens nothing. Over the web app's own pages' loaders, server
// actions, file and export routes, API key endpoint and ChatGPT and Claude tools, on real PostgreSQL as the non-owner
// aivera_app role. Synthetic cast only (personas.md).

const web = vi.hoisted(() => ({
  db: (): unknown => null,
  identity: (): unknown => null,
  session: null as string | null,
  fileLink: vi.fn(),
}));
vi.mock('../../../apps/web/src/server/env.ts', () => ({
  env: () => ({
    PILOT_MODE: 'off',
    APP_ENV: 'local',
    OUTBOUND: 'on',
    AUTH_URL: 'https://app.credalent.example',
    ADMIN_SECOND_FACTOR: 'off',
    OAUTH_TEST_CLIENT: 'on',
    auth: { secret: ['local-only-not-a-secret-local-only-not-a-secret'] },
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
  signedInRecently: async () => true,
}));
vi.mock('../../../apps/web/src/server/unauthorizedJson.ts', () => ({ hasSession: async () => true }));
// No Blob store here: what matters is whether a link is ever asked for.
vi.mock('../../../apps/web/src/server/files.ts', () => ({
  getFiles: () => ({ files: { issueReadLink: web.fileLink } }),
}));
vi.mock('../../../apps/web/src/server/rateLimit.ts', () => ({ windowLimiter: () => () => true }));
vi.mock('../../../apps/web/node_modules/next/server.js', () => ({ after: () => {} }));
vi.mock('../../../apps/web/node_modules/next/cache.js', () => ({ revalidatePath: () => {} }));
const stops = vi.hoisted(() => (digest: string) => () => {
  throw Object.assign(new Error(digest), { digest });
});
vi.mock('../../../apps/web/node_modules/next/navigation.js', () => ({
  forbidden: stops('403'),
  unauthorized: stops('401'),
  notFound: stops('404'),
  redirect: (to: string) => stops(`redirect ${to}`)(),
  unstable_rethrow: (error: { digest?: string }) => {
    if (error.digest) throw error;
  },
}));

const PIA = '0190d4a2-0000-7000-8000-00000000a0f1'; // operator
const REASON = 'Pilot ended on 30 Nov 2026';
const at = (path: string) => join(import.meta.dirname, '../../../apps/web/src', path);
const load = (path: string) => import(at(path));
/** What refused `work`; 'allowed' when nothing did, so a success is never read as a refusal. */
const refusal = (work: Promise<unknown>) =>
  work.then(
    () => 'allowed',
    (error: { digest?: string }) => error.digest ?? error,
  );

let g: GroupWeb;
let key: string;
let other: string;
let ranked: unknown;

const change = (to: StatusChange, reason = REASON) =>
  g.workspaces.changeStatus(
    { operatorId: PIA, workspaceId: g.gulf, change: to, reason, reasonForMembers: true },
    (tx) => g.jobs.pausePublicListings(tx, g.gulf, to === 'suspend'),
  );

beforeAll(async () => {
  g = await startGroupWeb(web);
  web.session = g.omar;
  const { getApiKeys } = await load('server/apiKeys.ts');
  key = (
    await g.as<{ key: string }>(g.omar, (ctx) => getApiKeys().create(ctx.workspaceId, ctx.userId, 'Job board', ctx))
  ).key;
  other = (
    await g.workspaces.createWorkspace({
      name: 'Nadia Freelance',
      company: 'Nadia Freelance',
      hiringFocus: 'several',
      synthetic: true,
      creatorUserId: g.omar,
    })
  ).id;
  await g.workspaces.switchWorkspace({ userId: g.omar }, g.gulf);
  ranked = await (await load('features/ranking/services/loadRanking.ts')).loadRanking(g.f1);
  await change('suspend');
}, 600_000);

afterAll(() => g?.stop());

describe('Feature: Suspend and reactivate a workspace: nothing of a suspended one opens', () => {
  // SAFETY: mutation check: removed the throw in server/workspace.ts `unlessPaused` -> this test failed
  // SAFETY: mutation check: workspaceSteps ran `work` without `unlessPaused` -> this test failed
  it('a page, an action and a route are refused, to the owner and a recruiter, and nothing is written', async () => {
    const { loadRanking } = await load('features/ranking/services/loadRanking.ts');
    const { addNote } = await load('features/evidence-profile/services/notes.ts');
    const { openEvidenceRequest } = await load('features/evidence-requests/services/evidenceRequest.ts');
    const ranking = await load('app/(recruiter)/app/jobs/(job)/[jobId]/ranking/export/route.ts');
    const audit = await load('app/(recruiter)/app/jobs/(job)/[jobId]/audit/export/route.ts');
    const file = await load('app/api/files/[id]/link/route.ts');
    const before = await g.rows();
    const jobParams = { params: Promise.resolve({ jobId: g.f1 }) };
    const get = new Request('https://app.credalent.example/x');
    for (const userId of [g.omar, g.layla]) {
      web.session = userId;
      expect(await refusal(loadRanking(g.f1))).toBe('403');
      // The steps of a model-asking use case, whose first one reads before anything is authorised.
      const { workspaceSteps } = await load('server/workspace.ts');
      expect(await refusal(workspaceSteps()(async () => 'read'))).toBe('403');
      expect(await refusal(addNote({ candidateId: g.tarek, jobId: g.f1, body: 'Synthetic note' }))).toBe('403');
      expect(await refusal(openEvidenceRequest({ candidateId: g.tarek, jobId: g.f1 }))).toBe('403');
      expect(await refusal(ranking.GET(get, jobParams))).toMatch(/403|no-access/);
      expect(await refusal(audit.GET(get, jobParams))).toMatch(/403|no-access/);
      expect(await refusal(file.GET(get, { params: Promise.resolve({ id: crypto.randomUUID() }) }))).toBe('403');
    }
    web.session = g.omar;
    expect(web.fileLink).not.toHaveBeenCalled();
    const after = await g.rows();
    // Her active-workspace pointer is written on a first visit: it is not the workspace's data.
    delete before['workspaces.active_workspace'];
    delete after['workspaces.active_workspace'];
    expect(after).toEqual(before);
  });

  // SAFETY: mutation check: allowedWhile let a suspended workspace keep its reads -> this test failed
  it('the modules themselves refuse its reads, whoever calls them', async () => {
    await expect(g.as(g.omar, (ctx) => g.jobs.listJobs(ctx))).rejects.toBeInstanceOf(WorkspacePausedError);
    await expect(g.as(g.omar, (ctx) => g.candidates.listPeople(ctx))).rejects.toBeInstanceOf(WorkspacePausedError);
  });

  // SAFETY: mutation check: allowedWhile let a suspended workspace keep its reads -> this test failed
  it('ChatGPT and Claude tools are refused, reads too', async () => {
    const modules = await Promise.all(
      ['jobs.ts', 'assessment.ts', 'requestEvidence.ts'].map((name) => load(`features/mcp/services/${name}`)),
    );
    const tools = new Map(
      modules
        .flatMap(
          (m) => Object.values(m as object) as { name: string; call: (c: object, a: object) => Promise<object> }[],
        )
        .map((tool) => [tool.name, tool]),
    );
    const caller = { userId: g.omar, grantId: crypto.randomUUID(), client: 'Claude', scope: 'write' };
    const chosen = { ...caller, workspaceChosen: true, workspaceId: g.gulf };
    const before = await g.rows();
    for (const [name, args] of [
      ['list_jobs', {}],
      ['get_ranking', { jobId: g.f1 }],
      ['request_evidence', { jobId: g.f1, candidateId: g.tarek }],
    ] as const) {
      const result = await tools.get(name)?.call(chosen, args);
      expect(result).toMatchObject({ isError: true });
      expect(JSON.stringify(result)).toContain('This workspace is paused by Credalent.');
      expect(JSON.stringify(result)).not.toMatch(/Falcon engineer|Tarek/);
    }
    expect((await g.rows())['candidates.person']).toBe(before['candidates.person']);
  });

  // SAFETY: mutation check: removed the suspended throw in decideConsent's `issue` -> this test failed
  it('ChatGPT and Claude cannot be connected to it: no grant and no audit entry', async () => {
    const { decideConsent } = await load('features/oauth-consent/services/decideConsent.ts');
    const { stampStarted, TEST_CLIENT } = await load('server/oauth.ts');
    const form = new FormData();
    for (const [name, value] of stampStarted(
      new URLSearchParams({
        response_type: 'code',
        client_id: TEST_CLIENT.id,
        redirect_uri: TEST_CLIENT.redirect,
        code_challenge: 'x'.repeat(43),
        code_challenge_method: 'S256',
        resource: 'https://app.credalent.example/api/mcp',
        state: 'state-1',
      }),
    ))
      form.set(name, value);
    form.set('decision', 'allow');
    form.set('grant_scope', 'write');
    form.set('grant_workspace', g.gulf);
    const before = await g.rows();
    expect(await refusal(decideConsent(form))).toBe('redirect /no-access');
    expect(await g.rows()).toEqual(before);
  });

  // SAFETY: mutation check: apiKeyEndpoint ran the handler for any status -> this test failed
  it("a company's API key is refused", async () => {
    const { apiKeyEndpoint } = await load('server/apiKeyEndpoint.ts');
    const handler = vi.fn(async () => new Response(null));
    const answer: Response = await apiKeyEndpoint(handler)(
      new Request('https://app.credalent.example/api/v1/x', {
        method: 'POST',
        headers: { authorization: `Bearer ${key}` },
      }),
      {},
    );
    expect(answer.status).toBe(403);
    expect(await answer.json()).toEqual({ error: 'workspace_unavailable' });
    expect(handler).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: operatorReason no longer asked for `reasonForMembers` -> this test failed
  it('the member is still told which workspace it is and why, and an older reason is never shown', async () => {
    const { currentMembership, operatorReason } = await load('server/workspace.ts');
    expect(await currentMembership()).toMatchObject({ workspaceName: 'Gulf Talent Partners', status: 'suspended' });
    expect(await operatorReason()).toBe(REASON);
    // A suspension recorded while the console said "Members do not see it" carries no flag. The log is append-only, so
    // it is written as a later entry of that shape.
    await withWorkspace(g.app, g.gulf, (tx) =>
      createAudit(g.app).record(
        { tx, workspaceId: g.gulf, actor: { type: 'operator', id: PIA } },
        { action: 'workspace.suspended', subject: { type: 'workspace', id: g.gulf }, note: 'Internal: invoice unpaid' },
      ),
    );
    expect(await operatorReason()).toBeNull();
  });

  it('a member of another workspace switches to it and works there', async () => {
    await g.workspaces.switchWorkspace({ userId: g.omar }, other);
    const { inActiveWorkspace } = await load('server/workspace.ts');
    expect(await inActiveWorkspace(async (ctx: { workspaceId: string }) => ctx.workspaceId)).toEqual({ value: other });
    await g.workspaces.switchWorkspace({ userId: g.omar }, g.gulf);
  });

  it('operators still read it, and the candidate site lists none of its jobs', async () => {
    expect(await createWorkspaceDirectory(g.app).getSummary(g.gulf)).toMatchObject({ status: 'suspended' });
    expect((await createAudit(g.app).listOperatorEntries(g.gulf)).map((e) => e.action)).toContain(
      'workspace.suspended',
    );
    expect(await createPublicJobs(g.app).listPublicJobs()).toEqual([]);
  });

  it('reactivated, the same page, route and key work again', async () => {
    await change('reactivate', 'Pilot extended to 31 Dec 2026');
    const { loadRanking } = await load('features/ranking/services/loadRanking.ts');
    // The same candidates, in the same order, with the same scores (AGENTS.md 1.5).
    expect(ranked).not.toBeNull();
    expect(await loadRanking(g.f1)).toEqual(ranked);
    const { apiKeyEndpoint } = await load('server/apiKeyEndpoint.ts');
    const handler = vi.fn(async () => new Response(null));
    const answer: Response = await apiKeyEndpoint(handler)(
      new Request('https://app.credalent.example/api/v1/x', { headers: { authorization: `Bearer ${key}` } }),
      {},
    );
    expect(answer.status).toBe(200);
    expect(handler).toHaveBeenCalledOnce();
  });
});
