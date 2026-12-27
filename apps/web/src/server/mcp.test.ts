import {
  ForbiddenError,
  WorkspacePausedError,
  type Role,
  type WorkspaceContext,
  type WorkspaceStatus,
} from '@credalent/workspaces';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import * as assessmentTools from '@/features/mcp/services/assessment';
import * as interviewTools from '@/features/mcp/services/interviews';
import * as jobTools from '@/features/mcp/services/jobs';
import * as requestEvidenceTools from '@/features/mcp/services/requestEvidence';
import * as uploadTools from '@/features/mcp/services/uploads';
import * as whoamiTools from '@/features/mcp/services/whoami';
import * as workspaceTools from '@/features/mcp/services/workspaces';
import { personTools } from '@/features/mcp';
import { POST } from '../app/api/mcp/route';
import { mcpEndpoint, mcpTool, noAudit } from './mcp';

// AIV-P1-226: the MCP endpoint and its bearer-token workspace guard, through the real SDK transport, with the token
// store and the workspaces module faked (the store is tests/integration/src/oauth.test.ts; the workspace chain on
// PostgreSQL is tests/integration/src/mcp.test.ts). Synthetic cast only (personas.md).

const ORIGIN = 'https://app.credalent.example';
const RESOURCE = `${ORIGIN}/api/mcp`;
const MERIDIAN = '0190d4a2-0000-7000-8000-00000000e001';
const DEMO = '0190d4a2-0000-7000-8000-00000000e002';
const CANDIDATE = '0190d4a2-0000-7000-8000-00000000ca01';

const h = vi.hoisted(() => ({
  env: { APP_ENV: 'test', COMMIT_SHA: 'local' },
  // token -> the grant behind it: the user, the client, the audience it was issued for, and whether its user said which
  // workspace on it (AIV-P1-245)
  grants: {} as Record<
    string,
    {
      grantId: string;
      userId: string;
      clientId: string;
      resource: string;
      workspaceChosen: boolean;
      workspaceId: string | null;
      scope: 'read' | 'write';
    }
  >,
  members: {} as Record<string, { workspaceId: string; role: string; name: string }>,
  connectorOn: new Set<string>(),
  status: 'active' as WorkspaceStatus,
  bindWorkspace: vi.fn(),
  record: vi.fn(),
  featureLock: vi.fn(async (_ctx: unknown, _key: string): Promise<object | null> => null),
  workspaces: {
    activeWorkspace: vi.fn(),
    withWorkspace: vi.fn(),
    authorize: vi.fn(),
    getWorkspace: vi.fn(),
    getSettings: vi.fn(),
    listMyWorkspaces: vi.fn(),
    listMyPausedWorkspaces: vi.fn(async (): Promise<{ id: string; name: string }[]> => []),
    switchWorkspace: vi.fn(),
  },
  telemetry: {
    annotateSpan: vi.fn(),
    withSpan: vi.fn((_name: string, fn: () => Promise<unknown>) => fn()),
    log: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
  },
}));
// The plan allows everything here unless a test says otherwise; the guards have their own tests (features.test.ts).
vi.mock('./features', () => ({
  featureLock: h.featureLock,
  featureState: async () => ({ lock: null }),
  linkedWorkspaceHas: async () => true,
}));
vi.mock('./env', () => ({ env: () => h.env }));
vi.mock('./oauth', () => ({
  oauthServer: () => ({ issuer: ORIGIN, resource: RESOURCE, redirects: {} }),
  getOAuth: () => ({
    findAccessToken: async (token: string, resource: string) => {
      const grant = h.grants[token];
      return grant && grant.resource === resource ? grant : null;
    },
    bindWorkspace: h.bindWorkspace,
  }),
}));
vi.mock('./workspace', () => ({ getWorkspaces: () => h.workspaces }));
vi.mock('./operator', () => ({ getAudit: () => ({ record: h.record }) }));
// The tools' modules (AIV-P1-229 to 248), which the route registers; their own tests are in features/mcp.
vi.mock('./jobs', () => ({}));
vi.mock('./assessment', () => ({}));
vi.mock('./intake', () => ({}));
vi.mock('./evidence', () => ({}));
vi.mock('./files', () => ({}));
vi.mock('./interviews', () => ({}));
vi.mock('./notifications', () => ({}));
vi.mock('./people', () => ({}));
vi.mock('./auth', () => ({
  getIdentity: () => ({ getUser: async (id: string) => ({ id, displayName: h.members[id]?.name ?? null }) }),
}));
// Partial: modules the endpoint’s tools import create their metrics (`meter`) when loaded.
vi.mock('@credalent/observability', async (actual) => ({ ...(await actual<object>()), ...h.telemetry }));

// A grant whose user has already said which workspace to use on it, unless `workspaceChosen` is false (AIV-P1-245).
const member = (
  token: string,
  userId: string,
  workspaceId: string,
  role: Role,
  name: string,
  workspaceChosen = true,
) => {
  h.grants[token] = {
    grantId: `grant-${token}`,
    userId,
    clientId: 'https://claude.ai/oauth/mcp-client-metadata.json',
    resource: RESOURCE,
    workspaceChosen,
    workspaceId: null,
    scope: 'write',
  };
  h.members[userId] = { workspaceId, role, name };
};
const nameOf = (workspaceId: string) => (workspaceId === MERIDIAN ? 'Meridian Talent' : 'Demo');

const rpc = (method: string, params: object, headers: Record<string, string> = {}) =>
  new Request(RESOURCE, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
const initialize = { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'Claude', version: '1' } };

type ToolResult = { isError?: boolean; content: { text: string }[]; structuredContent?: unknown };
const callTool = async (
  endpoint: (request: Request) => Promise<Response>,
  token: string,
  name: string,
  args: object = {},
): Promise<ToolResult> => {
  const response = await endpoint(rpc('tools/call', { name, arguments: args }, { authorization: `Bearer ${token}` }));
  expect(response.status).toBe(200);
  return ((await response.json()) as { result: ToolResult }).result;
};

// A job-scoped tool as the tool tickets will write them: the job comes from the stored application, never the input.
const STORED_JOB: Record<string, string> = { 'app-1': 'job-senior-ai-engineer' };
const jobOf = vi.fn(async (_ctx: WorkspaceContext, input: { applicationId: string }) => ({
  jobId: STORED_JOB[input.applicationId] ?? 'none',
}));
const readJob = vi.fn(async (_ctx: WorkspaceContext, _input: { applicationId: string }) => ({
  title: 'Senior AI Engineer',
}));
// The tool name is the one listed today; only the guard around it is under test.
const jobTool = mcpEndpoint([
  mcpTool('job.view', readJob, {
    name: 'whoami',
    input: z.object({ applicationId: z.string() }),
    output: z.object({ title: z.string() }),
    annotations: { readOnlyHint: true },
    audit: noAudit('A test tool: no candidate data.'),
    resource: jobOf,
  }),
]);

beforeEach(() => {
  vi.clearAllMocks();
  h.env.APP_ENV = 'test';
  h.workspaces.activeWorkspace.mockImplementation(async (userId: string) => h.members[userId]?.workspaceId ?? null);
  h.workspaces.withWorkspace.mockImplementation(
    async ({ userId }: { userId: string }, workspaceId: string, fn: (ctx: WorkspaceContext) => unknown) =>
      fn({
        userId,
        workspaceId,
        role: h.members[userId]?.role as Role,
        status: h.status,
        tx: {} as WorkspaceContext['tx'],
      }),
  );
  // The app’s rule for a job-scoped action: a hiring owner needs a grant on the job (none here).
  h.workspaces.authorize.mockImplementation(async (ctx: WorkspaceContext, _action: string, resource?: unknown) => {
    if (ctx.role === 'hiring_owner' && resource) throw new ForbiddenError();
  });
  h.workspaces.getWorkspace.mockImplementation(async (ctx: WorkspaceContext) => ({
    id: ctx.workspaceId,
    name: nameOf(ctx.workspaceId),
  }));
  h.status = 'active';
  // A workspace admin has turned ChatGPT and Claude on in both workspaces unless a test turns them off (AIV-P1-227).
  h.connectorOn = new Set([MERIDIAN, DEMO]);
  h.workspaces.getSettings.mockImplementation(async (ctx: WorkspaceContext) => ({
    connectorEnabled: h.connectorOn.has(ctx.workspaceId),
  }));
  // Ayesha is admin of Meridian Talent and a recruiter in Demo; everyone else belongs to their one workspace only.
  const membership = (id: string, role: string) => ({
    id,
    name: nameOf(id),
    type: 'in_house',
    status: h.status,
    role,
    connectorEnabled: h.connectorOn.has(id),
  });
  h.workspaces.listMyWorkspaces.mockImplementation(async (userId: string) => {
    const own = h.members[userId];
    if (userId === 'user-ayesha') return [membership(MERIDIAN, 'admin'), membership(DEMO, 'recruiter')];
    return own ? [membership(own.workspaceId, own.role)] : [];
  });
  h.workspaces.switchWorkspace.mockImplementation(async ({ userId }: { userId: string }, workspaceId: string) => {
    const own = h.members[userId];
    if (own) own.workspaceId = workspaceId;
  });
  // As the store: a grant binds to the first workspace it is given, and never moves to another (AIV-P1-417).
  h.bindWorkspace.mockImplementation(async (grantId: string, workspaceId: string) => {
    const grant = Object.values(h.grants).find((g) => g.grantId === grantId);
    if (!grant || (grant.workspaceId && grant.workspaceId !== workspaceId)) return false;
    grant.workspaceChosen = true;
    grant.workspaceId = workspaceId;
    return true;
  });
  member('t-ayesha', 'user-ayesha', MERIDIAN, 'admin', 'Ayesha Perera');
  member('t-hana', 'user-hana', DEMO, 'hiring_owner', 'Hana Owner');
});

const listedTools = async () => {
  const response = await POST(rpc('tools/list', {}, { authorization: 'Bearer t-ayesha' }));
  return (
    (await response.json()) as {
      result: {
        tools: { name: string; description: string; annotations: object; inputSchema: { properties?: object } }[];
      };
    }
  ).result.tools;
};

describe('Scenario: A call without a token starts the OAuth flow', () => {
  const metadata = `resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/api/mcp"`;
  it.each([
    ['no Authorization header', {}, `Bearer ${metadata}`],
    ['another scheme', { authorization: 'Basic dXNlcjpwYXNz' }, `Bearer ${metadata}`],
    ['a token nobody issued', { authorization: 'Bearer not-a-token' }, `Bearer error="invalid_token", ${metadata}`],
  ])('%s: 401 with the resource metadata URL', async (_case, headers, challenge) => {
    const response = await POST(rpc('initialize', initialize, headers));
    expect(response.status).toBe(401);
    expect(response.headers.get('www-authenticate')).toBe(challenge);
  });

  it('is served in every environment, behind the workspace switch (AIV-P1-227)', async () => {
    h.env.APP_ENV = 'dev';
    expect((await POST(rpc('initialize', initialize, { authorization: 'Bearer t-ayesha' }))).status).toBe(200);
  });
});

describe('serverInfo (AIV-P1-242)', () => {
  it('names itself Credalent with the brand mark from this server’s origin (AIV-P1-242)', async () => {
    const response = await POST(rpc('initialize', initialize, { authorization: 'Bearer t-ayesha' }));
    expect(((await response.json()) as { result: { serverInfo: object } }).result.serverInfo).toMatchObject({
      name: 'credalent',
      title: 'Credalent',
      websiteUrl: ORIGIN,
      icons: [{ src: `${ORIGIN}/brand/credalent-mark.png`, mimeType: 'image/png', sizes: ['512x512'] }],
    });
  });
});

describe('Scenario: A token for another audience is refused', () => {
  // SAFETY: mutation check: refused on `!token` instead of `!grant` (findAccessToken’s answer ignored) -> this test failed
  it('a token issued for another resource is 401 and no tool runs', async () => {
    h.grants['t-other'] = {
      grantId: 'grant-other',
      userId: 'user-ayesha',
      clientId: 'https://claude.ai/c.json',
      resource: `${ORIGIN}/api/x`,
      workspaceChosen: true,
      workspaceId: null,
      scope: 'write',
    };
    const response = await jobTool(
      rpc('tools/call', { name: 'whoami', arguments: { applicationId: 'app-1' } }, { authorization: 'Bearer t-other' }),
    );
    expect(response.status).toBe(401);
    expect(readJob).not.toHaveBeenCalled();
    expect(h.workspaces.withWorkspace).not.toHaveBeenCalled();
  });
});

describe('Scenario: whoami answers in the member’s active workspace', () => {
  // A session tool since AIV-P1-245: her own memberships, keyed on the token’s user; no workspace is opened.
  it('returns her name, role and workspace, in her active workspace', async () => {
    const result = await callTool(POST, 't-ayesha', 'whoami');
    expect(result.structuredContent).toEqual({
      name: 'Ayesha Perera',
      role: 'Workspace admin',
      workspace: 'Meridian Talent',
    });
    expect(h.workspaces.listMyWorkspaces).toHaveBeenCalledWith('user-ayesha');
    expect(h.workspaces.withWorkspace).not.toHaveBeenCalled();
    expect((await callTool(POST, 't-hana', 'whoami')).structuredContent).toEqual({
      name: 'Hana Owner',
      role: 'Hiring owner',
      workspace: 'Demo',
    });
  });

  // SAFETY: mutation check: opened `parsed.workspaceId ?? activeWorkspace(...)` in mcpTool -> this test failed (Demo opened)
  it('a tool whose input names another workspace still runs in the caller’s active one', async () => {
    const named = mcpEndpoint([
      mcpTool('member.self', async (ctx) => ({ workspace: ctx.workspaceId }), {
        name: 'whoami',
        input: z.object({ workspaceId: z.string() }),
        output: z.object({ workspace: z.string() }),
        annotations: { readOnlyHint: true },
        audit: noAudit('A test tool: no candidate data.'),
      }),
    ]);
    const result = await callTool(named, 't-ayesha', 'whoami', { workspaceId: DEMO });
    expect(result.structuredContent).toEqual({ workspace: MERIDIAN });
    expect(h.workspaces.withWorkspace).not.toHaveBeenCalledWith(expect.anything(), DEMO, expect.anything());
  });

  // AIV-P1-532. SAFETY: mutation check: removed `csp` from the resource's _meta -> this test failed
  it('A widget resource declares no network, in the card and the ranking, and needs the bearer token', async () => {
    for (const uri of ['ui://credalent/ranking', 'ui://credalent/candidate']) {
      const response = await POST(rpc('resources/read', { uri }, { authorization: 'Bearer t-ayesha' }));
      const { contents } = ((await response.json()) as { result: { contents: Record<string, unknown>[] } }).result;
      expect(contents[0]).toMatchObject({
        uri,
        mimeType: 'text/html;profile=mcp-app',
        _meta: { ui: { csp: { connectDomains: [], resourceDomains: [] } } },
      });
      // Static: the same document for every caller, holding no token and no data.
      expect(String(contents[0]?.['text'])).not.toContain('t-ayesha');
    }
    expect((await POST(rpc('resources/read', { uri: 'ui://credalent/ranking' }))).status).toBe(401);
  });

  // AIV-P1-236, AIV-P1-237, AIV-P1-247 "No tool rejects anyone or moves many at once" (AGENTS.md 1.5).
  // SAFETY: mutation check: list_interviews_to_schedule marked readOnlyHint false (one more write tool) -> this test failed
  // SAFETY: mutation check: choose_for_interview took `candidateIds: z.array(z.uuid())` -> this test failed
  it('lists no tool that rejects, decides, scores or moves more than one candidate', async () => {
    const response = await POST(rpc('tools/list', {}, { authorization: 'Bearer t-ayesha' }));
    const { tools } = (
      (await response.json()) as {
        result: {
          tools: { name: string; annotations: { readOnlyHint?: boolean }; inputSchema: { properties: object } }[];
        };
      }
    ).result;
    // Every tool that changes anything (the upload link is issued and the workspace switched, not previewed: they change
    // no record); the others each behind a confirmed preview, and choose_for_interview alone moves a stage.
    expect(tools.filter((tool) => !tool.annotations.readOnlyHint).map((tool) => tool.name)).toEqual([
      'switch_workspace',
      'create_job_draft',
      'get_cv_upload_link',
      'add_cvs_from_chat',
      'request_evidence',
      'choose_for_interview',
      'schedule_interview',
      'send_interview_invitation',
    ]);
    expect(tools.map((tool) => tool.name).join(' ')).not.toMatch(/reject|decision|decide|scorecard|advance|stage/);
    const choose = tools.find((tool) => tool.name === 'choose_for_interview')?.inputSchema.properties;
    expect(choose).toMatchObject({ candidateId: { type: 'string' } });
    expect(Object.values(choose ?? {}).some((field: { type?: string }) => field.type === 'array')).toBe(false);
  });

  // AIV-P1-242, AIV-P1-548, AIV-P1-750, ADR-021 point 3 and 3c: the whole registry, so a new tool is placed in this
  // table or fails; all three hints are explicit, as both directories require.
  // SAFETY: mutation check: put destructiveHint false back on request_evidence -> this test failed
  // SAFETY: mutation check: put readOnlyHint true back on switch_workspace -> this test failed
  // SAFETY: mutation check: marked get_ranking readOnlyHint false -> this test failed
  it('annotates every tool by whether it writes: destructive where it contacts or moves a candidate', async () => {
    const tools = await listedTools();
    const read = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
    const write = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
    const destructive = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };
    const hints = {
      whoami: read,
      list_workspaces: read,
      switch_workspace: write,
      list_jobs: read,
      get_job: read,
      list_job_types: read,
      create_job_draft: write,
      get_cv_upload_link: write,
      add_cvs_from_chat: { ...write, openWorldHint: true },
      get_job_progress: read,
      get_ranking: read,
      get_candidate_evidence: read,
      request_evidence: { ...destructive, openWorldHint: true },
      choose_for_interview: destructive,
      list_interviews_to_schedule: read,
      schedule_interview: write,
      send_interview_invitation: { ...destructive, openWorldHint: true },
      get_interview_links: read,
    };
    expect(Object.fromEntries(tools.map((tool) => [tool.name, tool.annotations]))).toEqual(
      Object.fromEntries(Object.entries(hints).map(([name, hint]) => [name, expect.objectContaining(hint)])),
    );
  });

  // Claude's directory refuses descriptions that tell the model how to behave (AIV-P1-750).
  it('describes every tool by what it does, and says who confirms a change that reaches a candidate', async () => {
    const tools = await listedTools();
    const instruction =
      /\b(call it|ask if|ask for it|giv(e|ing)|use them|use get_|when they confirm|must say|prepare it again)\b/i;
    expect(tools.filter((tool) => instruction.test(tool.description)).map((tool) => tool.name)).toEqual([]);
    // The second call is only discoverable from the description.
    const confirming = tools.filter((tool) => 'confirmationId' in (tool.inputSchema.properties ?? {}));
    expect(confirming).not.toEqual([]);
    expect(confirming.filter((tool) => !tool.description.includes('confirmationId')).map((tool) => tool.name)).toEqual(
      [],
    );
    const byClick = tools.filter((tool) => tool.description.includes('Only the member can confirm'));
    expect(byClick.map((tool) => tool.name).toSorted()).toEqual(personTools.map((tool) => tool.name).toSorted());
  });

  it('the confirm page serves exactly the tools a person confirms', () => {
    const confirmed = [interviewTools, jobTools, requestEvidenceTools, uploadTools]
      .flatMap((module) => Object.values(module))
      .filter((tool) => tool.byPerson !== null);
    expect(personTools.map((tool) => tool.name).toSorted()).toEqual(confirmed.map((tool) => tool.name).toSorted());
    expect(confirmed.map((tool) => tool.name).toSorted()).toEqual([
      'choose_for_interview',
      'request_evidence',
      'send_interview_invitation',
    ]);
  });

  it('is listed with its description and as read-only', async () => {
    const response = await POST(rpc('tools/list', {}, { authorization: 'Bearer t-ayesha' }));
    const { tools } = (
      (await response.json()) as {
        result: { tools: { name: string; description: string; annotations: object; inputSchema: object }[] };
      }
    ).result;
    expect(tools.map((tool) => tool.name)).toEqual([
      'whoami',
      'list_workspaces',
      'switch_workspace',
      'list_jobs',
      'get_job',
      'list_job_types',
      'create_job_draft',
      'get_cv_upload_link',
      'add_cvs_from_chat',
      'get_job_progress',
      'get_ranking',
      'get_candidate_evidence',
      'request_evidence',
      'choose_for_interview',
      'list_interviews_to_schedule',
      'schedule_interview',
      'send_interview_invitation',
      'get_interview_links',
    ]);
    // ChatGPT passes attached files to the field its descriptor names (AIV-P1-232).
    expect(tools.find((tool) => tool.name === 'add_cvs_from_chat')).toMatchObject({
      _meta: { 'openai/fileParams': ['files'] },
    });
    // A write tool takes the preview’s confirmationId beside its own input (AIV-P1-230).
    expect(tools.find((tool) => tool.name === 'create_job_draft')?.inputSchema).toMatchObject({
      properties: { confirmationId: { type: 'string' }, title: { type: 'string' } },
      required: ['title', 'jobTypeId', 'description'],
      additionalProperties: false,
    });
    expect(tools[0]).toEqual(
      expect.objectContaining({
        description: expect.stringContaining('your role'),
        annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      }),
    );
  });

  // SAFETY: mutation check: dropped `title` from registerTool -> this test failed (hosts show `list_jobs`)
  it('every tool has a plain title, never its id, and the server tells the host not to invent data', async () => {
    const listed = await POST(rpc('tools/list', {}, { authorization: 'Bearer t-ayesha' }));
    const { tools } = ((await listed.json()) as { result: { tools: { name: string; title?: string }[] } }).result;
    expect(tools.find((tool) => tool.name === 'list_workspaces')?.title).toBe('List your workspaces');
    expect(tools.find((tool) => tool.name === 'get_ranking')?.title).toBe('Show a job’s ranking');
    for (const tool of tools) expect(tool.title, tool.name).toMatch(/^[A-Z][^_]+$/);
    const init = await POST(rpc('initialize', initialize, { authorization: 'Bearer t-ayesha' }));
    const { instructions } = ((await init.json()) as { result: { instructions?: string } }).result;
    expect(instructions).toContain('never by its id');
    expect(instructions).toContain('never invent example candidates, scores, jobs or any other data');
  });
});

describe('Scenario: The connector follows its own key (AIV-P5-070)', () => {
  // SAFETY: mutation check: asked for 'api.access' instead of 'api.connector' -> this test failed
  // SAFETY: mutation check: removed the guard from mcpTool -> this test failed (the handler ran)
  it('without it every workspace tool refuses with the key only, after authorisation, and nothing runs', async () => {
    member('t-sana', 'u-sana', DEMO, 'recruiter', 'Sana Synthetic');
    h.featureLock.mockImplementationOnce(async (_ctx, key) => ({ error: 'feature_not_in_plan', feature: key }));
    const result = await callTool(jobTool, 't-sana', 'whoami', { applicationId: 'app-1' });
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toBe(
      'Your workspace’s plan does not include this (feature_not_in_plan: api.connector). Nothing was changed. Ask your workspace admin.',
    );
    expect(h.workspaces.authorize).toHaveBeenCalled();
    expect(readJob).not.toHaveBeenCalled();
    expect(h.record).not.toHaveBeenCalled();
  });

  // AIV-P5-082: the session tools open no workspace, so a member on a plan without the connector can still move away.
  it('the session tools keep answering without it', async () => {
    h.featureLock.mockImplementation(async (_ctx, key) => ({ error: 'feature_not_in_plan', feature: key }));
    try {
      for (const [name, args] of [
        ['whoami', {}],
        ['list_workspaces', {}],
        ['switch_workspace', { workspaceId: DEMO }],
      ] as const)
        expect((await callTool(POST, 't-ayesha', name, args)).isError, name).toBeUndefined();
      // The same member's job tool is refused, so the lock was real for the calls above.
      expect((await callTool(POST, 't-ayesha', 'list_jobs')).isError).toBe(true);
    } finally {
      h.featureLock.mockImplementation(async () => null);
    }
  });
});

describe('Scenario: Role and job scoping are the same as in the app', () => {
  // SAFETY: mutation check: dropped the authorize call from mcpTool -> this test failed (the job title came back)
  // SAFETY: mutation check: authorized with no resource (`authorize(ctx, action)`) -> this test failed
  it('a hiring owner with no job granted gets the access refusal and nothing about the job', async () => {
    const result = await callTool(jobTool, 't-hana', 'whoami', { applicationId: 'app-1' });
    expect(result).toEqual({
      isError: true,
      content: [{ type: 'text', text: 'You do not have access to this. Ask your workspace admin.' }],
    });
    expect(JSON.stringify(result)).not.toContain('Senior AI Engineer');
    expect(readJob).not.toHaveBeenCalled();
    expect(h.workspaces.authorize).toHaveBeenCalledWith(expect.anything(), 'job.view', {
      jobId: 'job-senior-ai-engineer',
    });
  });

  it('authorises the stored record’s job before the handler runs', async () => {
    const result = await callTool(jobTool, 't-ayesha', 'whoami', { applicationId: 'app-1' });
    expect(result.structuredContent).toEqual({ title: 'Senior AI Engineer' });
    expect(jobOf).toHaveBeenCalledWith(expect.objectContaining({ workspaceId: MERIDIAN }), { applicationId: 'app-1' });
    const [authorized] = h.workspaces.authorize.mock.invocationCallOrder;
    const [handled] = readJob.mock.invocationCallOrder;
    expect(authorized).toBeLessThan(handled ?? 0);
  });
});

describe('Scenario: The rate limit applies per user', () => {
  // SAFETY: mutation check: removed the allowCall check from mcpTool -> this test failed (the 61st answered)
  it('the 61st call within a minute is refused; another user is not', async () => {
    member('t-noor', 'user-noor', DEMO, 'interviewer', 'Noor Panel');
    for (let i = 0; i < 60; i += 1) expect((await callTool(POST, 't-noor', 'whoami')).isError).toBeUndefined();
    expect(await callTool(POST, 't-noor', 'whoami')).toEqual({
      isError: true,
      content: [{ type: 'text', text: 'Too many requests. Try again in a minute.' }],
    });
    expect((await callTool(POST, 't-hana', 'whoami')).isError).toBeUndefined();
  });
});

const NAME = 'Sara Al Qahtani';
const candidateTool = (handler: () => Promise<{ name: string }>) =>
  mcpEndpoint([
    mcpTool('candidate.view', handler, {
      name: 'whoami',
      input: z.object({ candidateId: z.string() }),
      output: z.object({ name: z.string() }),
      annotations: { readOnlyHint: true },
      audit: noAudit('A test tool: no candidate data.'),
    }),
  ]);
/** Everything the call put on spans and in logs. */
const recorded = () =>
  JSON.stringify([
    h.telemetry.annotateSpan.mock.calls,
    h.telemetry.withSpan.mock.calls.map(([name]) => name),
    h.telemetry.log.error.mock.calls,
    h.telemetry.log.warn.mock.calls,
    h.telemetry.log.info.mock.calls,
  ]);

describe('Scenario: Arguments and results stay out of telemetry', () => {
  // SAFETY: mutation check: added annotateSpan({ 'credalent.mcp.args': JSON.stringify(args) }) to mcpTool -> this test failed
  it('the span holds the tool name, outcome, workspace id and client only; no log line', async () => {
    const result = await callTool(
      candidateTool(async () => ({ name: NAME })),
      't-ayesha',
      'whoami',
      {
        candidateId: CANDIDATE,
      },
    );
    expect(result.structuredContent).toEqual({ name: NAME });
    expect(h.telemetry.withSpan).toHaveBeenCalledWith('mcp tool whoami', expect.any(Function));
    expect(Object.assign({}, ...h.telemetry.annotateSpan.mock.calls.map(([a]) => a))).toEqual({
      'credalent.mcp.tool': 'whoami',
      'credalent.mcp.client': 'Claude',
      'workspace.id': MERIDIAN,
      'credalent.mcp.outcome': 'ok',
    });
    expect(recorded()).not.toContain(CANDIDATE);
    expect(recorded()).not.toContain(NAME);
    expect(h.telemetry.log.error).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: rethrew the error from mcpTool (the SDK sends its message) -> this test failed
  it('a failing tool sends a fixed sentence, and logs the error’s type, never its message', async () => {
    const result = await callTool(
      candidateTool(async () => {
        throw new TypeError(`${NAME} (${CANDIDATE}) not found`);
      }),
      't-ayesha',
      'whoami',
      { candidateId: CANDIDATE },
    );
    expect(result).toEqual({
      isError: true,
      content: [{ type: 'text', text: 'Credalent could not finish this. Try again.' }],
    });
    expect(h.telemetry.log.error).toHaveBeenCalledWith({ area: 'mcp', 'error.type': 'TypeError' }, 'mcp tool failed');
    expect(recorded()).not.toContain(NAME);
    expect(recorded()).toContain('"credalent.mcp.outcome":"error"');
  });

  // SAFETY: mutation check: returned the handler’s result without output.parse -> this test failed (the email left)
  it('a result field the output schema does not name never leaves', async () => {
    const result = await callTool(
      candidateTool(async () => ({ name: NAME, email: 'sara@example.com' }) as { name: string }),
      't-ayesha',
      'whoami',
      { candidateId: CANDIDATE },
    );
    expect(JSON.stringify(result)).not.toContain('sara@example.com');
  });
});

// AIV-P1-233 (ADR-021 point 5): a tool that returns candidate data is audited `connector.tool_called`, last.
describe('The call is audited, last', () => {
  const handler = vi.fn(async () => ({ name: NAME }));
  const audited = mcpEndpoint([
    mcpTool('candidate.view', handler, {
      name: 'whoami',
      input: z.object({ candidateId: z.string() }),
      output: z.object({ name: z.string() }),
      annotations: { readOnlyHint: true },
      resource: async () => ({ jobId: 'job-senior-ai-engineer' }),
      audit: ({ candidateId }) => ({ subject: { type: 'candidate', id: candidateId }, after: { count: 1 } }),
    }),
  ]);

  // SAFETY: mutation check: dropped the getAudit().record call from mcpTool -> this test failed
  it('records the tool, the client and opaque ids after the handler, in its transaction, never the result', async () => {
    const result = await callTool(audited, 't-ayesha', 'whoami', { candidateId: CANDIDATE });
    expect(result.structuredContent).toEqual({ name: NAME });
    expect(h.record).toHaveBeenCalledExactlyOnceWith(
      { tx: expect.anything(), workspaceId: MERIDIAN, actor: { type: 'user', id: 'user-ayesha' } },
      {
        action: 'connector.tool_called',
        subject: { type: 'candidate', id: CANDIDATE },
        after: { count: 1, tool: 'whoami', client: 'Claude' },
      },
    );
    expect(JSON.stringify(h.record.mock.calls)).not.toContain(NAME);
    const [handled] = handler.mock.invocationCallOrder;
    const [recordedAt] = h.record.mock.invocationCallOrder;
    expect(handled).toBeLessThan(recordedAt ?? 0);
  });

  // SAFETY: mutation check: recorded the entry without awaiting it -> this test failed (the name came back)
  it('a failed entry fails the call, and nothing about the candidate comes back', async () => {
    h.record.mockRejectedValueOnce(new Error('audit down'));
    const result = await callTool(audited, 't-ayesha', 'whoami', { candidateId: CANDIDATE });
    expect(result).toEqual({
      isError: true,
      content: [{ type: 'text', text: 'Credalent could not finish this. Try again.' }],
    });
  });

  it('a refused call is not audited as a tool call', async () => {
    const result = await callTool(audited, 't-hana', 'whoami', { candidateId: CANDIDATE });
    expect(result.isError).toBe(true);
    expect(h.record).not.toHaveBeenCalled();
  });
});

// AIV-P1-227 (ADR-021 point 2): off until a workspace admin turns it on. A tool the switch governs, under list_jobs’s
// name with a stand-in handler; the real list_jobs and get_job are refused through the route below (AIV-P1-229).
const listJobs = vi.fn(async () => ({ titles: ['Senior AI Engineer'] }));
const governed = mcpEndpoint([
  mcpTool('job.view', listJobs, {
    name: 'list_jobs',
    input: z.object({}),
    output: z.object({ titles: z.array(z.string()) }),
    annotations: { readOnlyHint: true },
    audit: noAudit('A test tool: no candidate data.'),
  }),
]);
const OFF = 'ChatGPT and Claude are off for Meridian Talent. Ask your workspace admin to turn them on in Settings.';

describe('Scenario: A new workspace starts with the connector off', () => {
  // SAFETY: mutation check: removed the connectorEnabled check from mcpTool -> this test failed (the job titles came back)
  it('"list_jobs" returns the off message, no data, and runs nothing', async () => {
    h.connectorOn.clear();
    const result = await callTool(governed, 't-ayesha', 'list_jobs');
    expect(result).toEqual({ isError: true, content: [{ type: 'text', text: OFF }] });
    expect(listJobs).not.toHaveBeenCalled();
    expect(h.workspaces.authorize).not.toHaveBeenCalled();
    expect(Object.assign({}, ...h.telemetry.annotateSpan.mock.calls.map(([a]) => a))).toMatchObject({
      'credalent.mcp.outcome': 'connector_off',
    });
  });
});

describe('Scenario: Turning it off stops every tool at once', () => {
  it('on, the tool answers; off, the next call returns the off message and no data', async () => {
    expect((await callTool(governed, 't-ayesha', 'list_jobs')).structuredContent).toEqual({
      titles: ['Senior AI Engineer'],
    });
    h.connectorOn.delete(MERIDIAN);
    const result = await callTool(governed, 't-ayesha', 'list_jobs');
    expect(result).toEqual({ isError: true, content: [{ type: 'text', text: OFF }] });
    expect(JSON.stringify(result)).not.toContain('Senior AI Engineer');
    expect(listJobs).toHaveBeenCalledTimes(1);
  });

  // SAFETY: mutation check: put whoami back on mcpTool('member.self') -> this test failed (the off message came back)
  it('whoami still answers while it is off, about the caller only', async () => {
    h.connectorOn.clear();
    expect((await callTool(POST, 't-ayesha', 'whoami')).structuredContent).toEqual({
      name: 'Ayesha Perera',
      role: 'Workspace admin',
      workspace: 'Meridian Talent',
    });
  });
});

// AIV-P1-229: list_workspaces and switch_workspace are session tools (`mcpSessionTool`): they open no workspace, so the
// switch never stops them, and the member can see where it is on and move there. The job tools stay refused.
describe('With ChatGPT and Claude off, the workspace tools answer and the job tools refuse', () => {
  beforeEach(() => h.connectorOn.clear());

  // SAFETY: mutation check: put list_workspaces back on mcpTool('member.self') -> this test failed (the off message came back)
  // SAFETY: mutation check: made the text content JSON.stringify(result) again -> this test failed (no summary text)
  it('list_workspaces lists her workspaces, each shown off, with the summary as its text', async () => {
    const result = await callTool(POST, 't-ayesha', 'list_workspaces');
    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toMatchObject({
      workspaces: [
        { id: MERIDIAN, on: false, active: true },
        { id: DEMO, on: false, active: false },
      ],
    });
    expect(result.content).toEqual([
      {
        type: 'text',
        text: 'Meridian Talent · Workspace admin · ChatGPT and Claude off · active\nDemo · Recruiter · ChatGPT and Claude off',
      },
    ]);
    expect(h.workspaces.withWorkspace).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: put switch_workspace back on mcpTool('member.self') -> this test failed (the off message came back)
  it('switch_workspace moves her, through the module, without opening a workspace', async () => {
    const result = await callTool(POST, 't-ayesha', 'switch_workspace', { workspaceId: DEMO });
    expect(result.content).toEqual([
      { type: 'text', text: 'Credalent now opens Demo for you everywhere, including in your browser.' },
    ]);
    expect(h.workspaces.switchWorkspace).toHaveBeenCalledWith({ userId: 'user-ayesha' }, DEMO, 'connector');
    expect(h.workspaces.withWorkspace).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: added list_jobs and get_job to CONNECTOR_OFF_TOOLS -> these cases failed (no off message)
  it.each([
    ['list_jobs', {}],
    ['get_job', { jobId: '0190d4a2-0000-7000-9000-000000001001' }],
  ])('%s returns the off message and no data', async (name, args) => {
    const result = await callTool(POST, 't-ayesha', name, args);
    expect(result).toEqual({ isError: true, content: [{ type: 'text', text: OFF }] });
    expect(h.workspaces.authorize).not.toHaveBeenCalled();
  });
});

// AIV-P1-245: the first call after a recruiter connects ChatGPT or Claude lands in the right workspace. The real tools
// through the route, and a stand-in workspace tool under list_jobs’s name (`ran`) that reports where it ran.
const ran = vi.fn(async (ctx: WorkspaceContext) => ({ workspace: ctx.workspaceId }));
const standIn = mcpEndpoint([
  mcpTool('job.list', ran, {
    name: 'list_jobs',
    input: z.strictObject({}),
    output: z.object({ workspace: z.string() }),
    annotations: { readOnlyHint: true },
    audit: noAudit('A test tool: no candidate data.'),
  }),
]);
const NO_WORKSPACE =
  'You are signed in and not in a workspace yet. Create your workspace in Credalent: https://app.credalent.example/app\n' +
  'Joining a team instead? Ask your workspace admin to add you to their workspace.';
const outcome = () =>
  Object.assign({}, ...h.telemetry.annotateSpan.mock.calls.map(([a]) => a))['credalent.mcp.outcome'] as string;

describe('Scenario: A user with no workspace is sent to create one', () => {
  beforeEach(() => {
    h.grants['t-nadia'] = {
      grantId: 'grant-nadia',
      userId: 'user-nadia',
      clientId: 'https://claude.ai/oauth/mcp-client-metadata.json',
      resource: RESOURCE,
      workspaceChosen: false,
      workspaceId: null,
      scope: 'read',
    };
  });

  // SAFETY: mutation check: removed the first-run stop (`throw new FirstRunStop`) from mcpTool -> this test failed (list_jobs and get_job opened a workspace)
  // SAFETY: mutation check: dropped the `mine.length === 0` stop from switch_workspace -> this test failed (the access refusal came back)
  it.each([
    ['list_jobs', {}],
    ['get_job', { jobId: '0190d4a2-0000-7000-9000-000000001001' }],
    ['switch_workspace', { workspaceId: MERIDIAN }],
  ])('%s returns the no-workspace copy and the link, and opens no workspace', async (name, args) => {
    const result = await callTool(POST, 't-nadia', name, args);
    expect(result).toEqual({ isError: true, content: [{ type: 'text', text: NO_WORKSPACE }] });
    expect(h.workspaces.withWorkspace).not.toHaveBeenCalled();
    expect(h.workspaces.switchWorkspace).not.toHaveBeenCalled();
    expect(h.bindWorkspace).not.toHaveBeenCalled();
    expect(outcome()).toBe('no_workspace');
  });

  it('whoami and list_workspaces still answer: who she is, and no workspaces with the same link', async () => {
    expect((await callTool(POST, 't-nadia', 'whoami')).structuredContent).toEqual({
      name: null,
      role: null,
      workspace: null,
    });
    const listed = await callTool(POST, 't-nadia', 'list_workspaces');
    expect(listed.structuredContent).toEqual({ workspaces: [], summary: NO_WORKSPACE });
    expect(listed.content).toEqual([{ type: 'text', text: NO_WORKSPACE }]);
    expect(h.workspaces.withWorkspace).not.toHaveBeenCalled();
  });
});

describe('Scenario: One workspace runs without asking', () => {
  it('Zaid, in Meridian Talent only, on a new grant: list_jobs runs there, and the grant is bound to it', async () => {
    member('t-zaid', 'user-zaid', MERIDIAN, 'recruiter', 'Zaid Recruiter', false);
    expect((await callTool(standIn, 't-zaid', 'list_jobs')).structuredContent).toEqual({ workspace: MERIDIAN });
    // AIV-P1-417: a grant approved before its person had a workspace is bound by its first run.
    expect(h.bindWorkspace).toHaveBeenCalledWith('grant-t-zaid', MERIDIAN);
  });
});

const grantOf = (token: string) => h.grants[token] as NonNullable<(typeof h.grants)[string]>;

// AIV-P1-417: narrow connector grants.
describe('Scenario: Narrow connector grants', () => {
  const writeTool = mcpEndpoint([
    mcpTool('job.create', ran, {
      name: 'create_job_draft',
      input: z.strictObject({}),
      output: z.object({ workspace: z.string() }),
      annotations: { readOnlyHint: false, destructiveHint: false },
      audit: noAudit('A test tool: no candidate data.'),
    }),
  ]);

  // Scenario: A read-only grant refuses a write tool.
  // SAFETY: mutation check: removed the readOnly refusal from mcpTool -> this test failed (create_job_draft ran)
  it('a read-only grant refuses a tool that changes state, before any workspace opens; its reads still run', async () => {
    grantOf('t-ayesha').scope = 'read';
    const refused = await callTool(writeTool, 't-ayesha', 'create_job_draft');
    expect(refused.isError).toBe(true);
    expect(refused.content[0]?.text).toMatch(/^This connector is read only\./);
    expect(ran).not.toHaveBeenCalled();
    expect(h.workspaces.withWorkspace).not.toHaveBeenCalled();
    expect((await callTool(standIn, 't-ayesha', 'list_jobs')).structuredContent).toEqual({ workspace: MERIDIAN });
  });

  it('a grant that may prepare changes runs the same tool', async () => {
    expect((await callTool(writeTool, 't-ayesha', 'create_job_draft')).structuredContent).toEqual({
      workspace: MERIDIAN,
    });
  });

  // SAFETY: mutation check: ignored bindWorkspace's false in mcpTool -> this test failed (the tool ran)
  it('a first run that loses the race to bind the grant elsewhere runs nowhere', async () => {
    h.bindWorkspace.mockResolvedValueOnce(false);
    const result = await callTool(standIn, 't-ayesha', 'list_jobs');
    expect(result.isError).toBe(true);
    expect(ran).not.toHaveBeenCalled();
  });

  // Scenario: A grant is bound to one workspace.
  // SAFETY: mutation check: workspace binding check removed from the MCP tool guard -> grant-bound-to-one-workspace test failed
  it("grant-bound-to-one-workspace: a grant for Demo runs in Demo, whatever her active workspace, never in Meridian's", async () => {
    grantOf('t-ayesha').workspaceId = DEMO;
    expect(h.members['user-ayesha']?.workspaceId).toBe(MERIDIAN);
    expect((await callTool(standIn, 't-ayesha', 'list_jobs')).structuredContent).toEqual({ workspace: DEMO });
    expect(h.workspaces.withWorkspace).toHaveBeenCalledTimes(1);
    expect(h.workspaces.withWorkspace).toHaveBeenCalledWith(
      { userId: 'user-ayesha', secondFactor: false },
      DEMO,
      expect.any(Function),
    );
    // Asking to move it is refused, and nothing switches.
    const moved = await callTool(POST, 't-ayesha', 'switch_workspace', { workspaceId: MERIDIAN });
    expect(moved.content[0]?.text).toBe(
      'This connection is for Demo only. To use another workspace, connect again and choose it.',
    );
    expect(h.workspaces.switchWorkspace).not.toHaveBeenCalled();
  });
});

// Ayesha’s calls: list_jobs is the stand-in; switch_workspace is the real tool, through the route.
const call = (name: string, args: object = {}) =>
  callTool(name === 'list_jobs' ? standIn : POST, 't-ayesha', name, args);

describe('Scenario: Several workspaces are asked about once per grant', () => {
  beforeEach(() => member('t-ayesha', 'user-ayesha', MERIDIAN, 'admin', 'Ayesha Perera', false));

  // SAFETY: mutation check: removed `if (mine.length > 1 && !chosen)` from firstRun -> this test failed (list_jobs ran in Meridian)
  it('asks which one, runs nothing, then runs in the one she chose without asking again', async () => {
    expect(await call('list_jobs')).toEqual({
      isError: true,
      content: [
        { type: 'text', text: 'You are in 2 workspaces: Meridian Talent (active) and Demo. Which one should I use?' },
      ],
    });
    expect(ran).not.toHaveBeenCalled();
    expect(h.workspaces.withWorkspace).not.toHaveBeenCalled();
    expect(outcome()).toBe('choose_workspace');
    // Scenario: Nothing personal in URLs or logs: the question names her workspaces to her, never to telemetry.
    // SAFETY: mutation check: logged `error.mine` names in the FirstRunStop branch of toolCall -> this test failed
    expect(recorded()).not.toContain('Meridian Talent');
    expect(recorded()).not.toContain('Demo');

    const switched = await call('switch_workspace', { workspaceId: DEMO });
    expect(switched.content).toEqual([
      { type: 'text', text: 'Credalent now opens Demo for you everywhere, including in your browser.' },
    ]);
    // The pointer the app reads, so her next page load opens Demo (on PostgreSQL: tests/integration/src/mcp.test.ts).
    expect(h.workspaces.switchWorkspace).toHaveBeenCalledWith({ userId: 'user-ayesha' }, DEMO, 'connector');
    expect(h.bindWorkspace).toHaveBeenCalledWith('grant-t-ayesha', DEMO);

    expect((await call('list_jobs')).structuredContent).toEqual({ workspace: DEMO });
  });

  it('Scenario: Keeping the active workspace answers the question', async () => {
    await call('switch_workspace', { workspaceId: MERIDIAN });
    expect(h.members['user-ayesha']?.workspaceId).toBe(MERIDIAN);
    expect((await call('list_jobs')).structuredContent).toEqual({ workspace: MERIDIAN });
  });

  it('a reconnect (a new grant) asks again', async () => {
    await call('switch_workspace', { workspaceId: MERIDIAN });
    member('t-ayesha', 'user-ayesha', MERIDIAN, 'admin', 'Ayesha Perera', false);
    expect((await call('list_jobs')).isError).toBe(true);
    expect(ran).not.toHaveBeenCalled();
  });
});

describe('Scenario Outline: A workspace that is not open says why', () => {
  // Under get_job’s name: a write tool, as create_job_draft will be (AIV-P1-231). The module refuses a write while the
  // workspace is not active (`allowedWhile`, proven in modules/workspaces/src/application/context.test.ts).
  const write = vi.fn(async () => ({ id: 'draft' }));
  const writeTool = mcpEndpoint([
    mcpTool('job.create', write, {
      name: 'get_job',
      input: z.strictObject({}),
      output: z.object({ id: z.string() }),
      annotations: { readOnlyHint: false },
      audit: noAudit('A test tool: no candidate data.'),
    }),
  ]);
  beforeEach(() => {
    h.workspaces.authorize.mockImplementation(async (ctx: WorkspaceContext, action: string) => {
      if (ctx.status !== 'active' && action === 'job.create') throw new WorkspacePausedError(ctx.status);
    });
  });

  // SAFETY: mutation check: dropped the pending_approval stop from firstRun -> this test failed (the read ran)
  it('waiting for approval: list_jobs says an operator reviews it, and nothing runs', async () => {
    h.status = 'pending_approval';
    expect(await callTool(standIn, 't-hana', 'list_jobs')).toEqual({
      isError: true,
      content: [{ type: 'text', text: 'A Credalent operator reviews every new workspace before it opens.' }],
    });
    expect(ran).not.toHaveBeenCalled();
    expect(outcome()).toBe('pending_approval');
  });

  // SAFETY: mutation check: removed the WorkspacePausedError branch from toolCall -> this test failed (the access refusal came back)
  it('paused: a write tool says new work is paused, and the write never runs', async () => {
    h.status = 'suspended';
    expect(await callTool(writeTool, 't-hana', 'get_job')).toEqual({
      isError: true,
      content: [{ type: 'text', text: 'New work is paused until Credalent reactivates the workspace.' }],
    });
    expect(write).not.toHaveBeenCalled();
    expect(outcome()).toBe('paused');
  });

  it('Scenario: A paused workspace still answers read tools', async () => {
    h.status = 'suspended';
    expect((await callTool(standIn, 't-hana', 'list_jobs')).structuredContent).toEqual({ workspace: DEMO });
  });
});

describe('Scenario: The workspace never comes from the tool input', () => {
  // SAFETY: mutation check: made listJobsInput z.object again (unknown keys stripped) -> this test failed (list_jobs ran)
  it.each([
    ['list_jobs', { workspaceId: DEMO }],
    ['get_job', { jobId: '0190d4a2-0000-7000-9000-000000001001', workspaceId: DEMO }],
    ['whoami', { workspaceId: DEMO }],
    ['list_workspaces', { workspaceId: DEMO }],
  ])('%s with a workspaceId in its arguments is refused by its schema and runs nowhere', async (name, args) => {
    const result = await callTool(POST, 't-ayesha', name, args);
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain('workspaceId');
    expect(h.workspaces.withWorkspace).not.toHaveBeenCalled();
    expect(h.workspaces.listMyWorkspaces).not.toHaveBeenCalled();
  });
});

// AIV-P1-547: the audit choice is named in the code, and candidate data is never returned without an entry.
describe('Every tool makes a named audit choice', () => {
  const declared = [
    assessmentTools,
    interviewTools,
    jobTools,
    requestEvidenceTools,
    uploadTools,
    whoamiTools,
    workspaceTools,
  ].flatMap((module) => Object.values(module));
  /** Whether any property of the JSON Schema, at any depth, is a candidate's id or name. */
  const namesACandidate = (schema: unknown): boolean =>
    typeof schema === 'object' &&
    schema !== null &&
    Object.entries(schema).some(
      ([key, value]) =>
        (key === 'properties' && Object.keys(value as object).some((name) => /^(candidate|applicant)/.test(name))) ||
        namesACandidate(value),
    );

  it('covers every tool the server registers', async () => {
    const response = await POST(rpc('tools/list', {}, { authorization: 'Bearer t-ayesha' }));
    const { tools } = ((await response.json()) as { result: { tools: { name: string }[] } }).result;
    expect(declared.map((tool) => tool.name).toSorted()).toEqual(tools.map((tool) => tool.name).toSorted());
  });

  // SAFETY: mutation check: declared noAudit on get_candidate_evidence -> this test failed
  it('no tool whose output carries a candidate id or name declares noAudit', () => {
    const withCandidates = declared.filter((tool) => namesACandidate(z.toJSONSchema(tool.config.outputSchema)));
    expect(withCandidates.map((tool) => tool.name)).toContain('get_candidate_evidence');
    expect(withCandidates.filter((tool) => tool.noAudit !== null).map((tool) => tool.name)).toEqual([]);
  });

  it('the tools with no entry of their own are exactly these, each with its reason', () => {
    const exempt = declared.filter((tool) => tool.noAudit !== null);
    expect(exempt.map((tool) => tool.name).toSorted()).toEqual([
      'create_job_draft',
      'get_job',
      'get_job_progress',
      'list_job_types',
      'list_jobs',
      'list_workspaces',
      'switch_workspace',
      'whoami',
    ]);
    for (const tool of exempt) expect(tool.noAudit?.trim(), tool.name).not.toBe('');
  });

  it('a tool declared with no choice does not type-check', () => {
    const options = {
      name: 'whoami' as const,
      input: z.object({}),
      output: z.object({}),
      annotations: { readOnlyHint: true },
    };
    // Never run: `pnpm typecheck` is the test.
    // @ts-expect-error `audit` is required: an entry builder or noAudit(why).
    const undeclared = () => mcpTool('member.self', async () => ({}), options);
    expect(undeclared).toBeTypeOf('function');
  });
});

// AIV-P2-220 (ADR-029 point 11): every registered tool says how a recruiter in a group is kept to their jobs: the test
// that proves it on PostgreSQL, or why it needs none. A new tool with no case fails here.
describe('Every tool has a scope case for a recruiter in a group', () => {
  const PROOF = '../../../../tests/integration/src/group-connector.test.ts';
  const BY_ID = 'answers a Dune Logistics id as an unknown one, and writes nothing';
  const LISTS = 'The lists hold her jobs, their clients and their candidates only';
  const SCOPE: Record<string, { test: string } | { exempt: string }> = {
    whoami: { exempt: "The member's own name, role and workspace: no job or candidate." },
    list_workspaces: { exempt: "The member's own memberships: it opens no workspace." },
    switch_workspace: { exempt: "The member's own memberships: it opens no workspace." },
    list_job_types: { exempt: 'The published catalogue, the same for every member: no job or candidate.' },
    list_jobs: { test: LISTS },
    get_job: { test: BY_ID },
    create_job_draft: { test: BY_ID },
    get_cv_upload_link: { test: BY_ID },
    add_cvs_from_chat: { test: BY_ID },
    get_job_progress: { test: BY_ID },
    get_ranking: { test: BY_ID },
    get_candidate_evidence: { test: BY_ID },
    request_evidence: { test: BY_ID },
    choose_for_interview: { test: BY_ID },
    list_interviews_to_schedule: { test: BY_ID },
    schedule_interview: { test: BY_ID },
    send_interview_invitation: { test: BY_ID },
    get_interview_links: { test: BY_ID },
  };

  // SAFETY: mutation check: removed get_ranking from SCOPE -> this test failed
  it('covers every tool the server registers', async () => {
    const response = await POST(rpc('tools/list', {}, { authorization: 'Bearer t-ayesha' }));
    const { tools } = ((await response.json()) as { result: { tools: { name: string }[] } }).result;
    expect(Object.keys(SCOPE).toSorted()).toEqual(tools.map((tool) => tool.name).toSorted());
  });

  // SAFETY: mutation check: removed get_ranking from the integration suite's INPUTS -> this test failed
  it('each case is a test of the integration suite that runs the tool by name', () => {
    const suite = readFileSync(new URL(PROOF, import.meta.url), 'utf8');
    for (const [name, scope] of Object.entries(SCOPE)) {
      if ('exempt' in scope) {
        expect(scope.exempt.trim(), name).not.toBe('');
        continue;
      }
      expect(suite, name).toContain(scope.test);
      // The outline runs every tool in the suite's INPUTS table; the lists test calls its tools by name.
      expect(suite, name).toMatch(scope.test === BY_ID ? new RegExp(`^  ${name}: \\(`, 'm') : `'${name}'`);
    }
  });
});
