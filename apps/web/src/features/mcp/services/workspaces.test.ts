import { beforeEach, describe, expect, it, vi } from 'vitest';
import { whoami } from './whoami.ts';
import { listWorkspaces, switchWorkspace } from './workspaces.ts';

// AIV-P1-229: list_workspaces and switch_workspace through the real `mcpSessionTool` guard. The workspaces module is a
// stand-in here; the module chain (membership re-check, active workspace kept on refusal) is proven against PostgreSQL
// in tests/integration/src/mcp-read-tools.test.ts. Synthetic cast only (personas.md).
const AYESHA = '0190d4a2-0000-7000-8000-00000000e229';
const MERIDIAN = '0190d4a2-0000-7000-8000-00000000c001';
const GULF = '0190d4a2-0000-7000-8000-00000000c002';
const DEMO = '0190d4a2-0000-7000-8000-00000000c003';
const caller = {
  userId: AYESHA,
  grantId: 'grant-ayesha',
  workspaceChosen: false,
  workspaceId: null,
  scope: 'write' as const,
  client: 'Claude' as const,
};

// Session tools: no workspace transaction is opened, so none of the workspace-scoped calls exist on the stand-in.
const workspaces = vi.hoisted(() => ({
  activeWorkspace: vi.fn(),
  listMyWorkspaces: vi.fn(),
  listMyPausedWorkspaces: vi.fn(),
  switchWorkspace: vi.fn(),
}));
vi.mock('@/server/workspace', () => ({ getWorkspaces: () => workspaces }));
const oauth = vi.hoisted(() => ({ bindWorkspace: vi.fn(async () => true) }));
vi.mock('@/server/oauth', () => ({
  oauthServer: () => ({ issuer: 'https://app.credalent.example' }),
  getOAuth: () => oauth,
}));
vi.mock('@/server/env', () => ({ env: () => ({}) }));
vi.mock('@/server/auth', () => ({ getIdentity: () => ({ getUser: async () => null }) }));

beforeEach(() => {
  vi.clearAllMocks();
  workspaces.activeWorkspace.mockResolvedValue(MERIDIAN);
  workspaces.listMyPausedWorkspaces.mockResolvedValue([]);
  workspaces.listMyWorkspaces.mockResolvedValue([
    {
      id: MERIDIAN,
      name: 'Meridian Talent',
      type: 'in_house',
      status: 'active',
      role: 'admin',
      connectorEnabled: true,
    },
    {
      id: GULF,
      name: 'Gulf Talent Partners',
      type: 'agency',
      status: 'active',
      role: 'recruiter',
      connectorEnabled: false,
    },
  ]);
});

describe('Scenario: List workspaces and switch', () => {
  it("list_workspaces returns the member's workspaces, read for the token's user", async () => {
    const result = await listWorkspaces.call(caller, {});
    expect(result.structuredContent).toEqual({
      workspaces: [
        { id: MERIDIAN, name: 'Meridian Talent', role: 'Workspace admin', on: true, active: true },
        { id: GULF, name: 'Gulf Talent Partners', role: 'Recruiter', on: false, active: false },
      ],
      summary:
        'Meridian Talent · Workspace admin · ChatGPT and Claude on · active\n' +
        'Gulf Talent Partners · Recruiter · ChatGPT and Claude off',
    });
    expect(workspaces.listMyWorkspaces).toHaveBeenCalledWith(AYESHA);
  });

  // AIV-P1-245: Scenario: Several workspaces are asked about once per grant.
  // SAFETY: mutation check: dropped bindWorkspace from switch_workspace -> this test failed (the grant not marked)
  it('switch_workspace moves her everywhere, audited via the connector, and answers the question on this grant', async () => {
    const result = await switchWorkspace.call(caller, { workspaceId: GULF });
    expect(result.structuredContent).toEqual({
      workspace: { id: GULF, name: 'Gulf Talent Partners' },
      summary: 'Credalent now opens Gulf Talent Partners for you everywhere, including in your browser.',
    });
    expect(workspaces.switchWorkspace).toHaveBeenCalledWith({ userId: AYESHA }, GULF, 'connector');
    // The grant the token belongs to, never one from the chat.
    expect(oauth.bindWorkspace).toHaveBeenCalledWith('grant-ayesha', GULF);
  });

  it('Scenario: Keeping the active workspace answers the question', async () => {
    await switchWorkspace.call(caller, { workspaceId: MERIDIAN });
    expect(oauth.bindWorkspace).toHaveBeenCalledWith('grant-ayesha', MERIDIAN);
  });

  // AIV-P1-417: Scenario: A grant is bound to one workspace.
  // SAFETY: mutation check: removed the bound-workspace refusal from switch_workspace -> this test failed
  it('a grant bound to one workspace is refused a switch to another, and nothing moves', async () => {
    const result = await switchWorkspace.call({ ...caller, workspaceId: MERIDIAN }, { workspaceId: GULF });
    expect(result.isError).toBe(true);
    expect((result.content[0] as { text: string }).text).toContain('This connection is for Meridian');
    expect(workspaces.switchWorkspace).not.toHaveBeenCalled();
    expect(oauth.bindWorkspace).not.toHaveBeenCalled();
  });
});

describe('Scenario: A user with no workspace is sent to create one', () => {
  beforeEach(() => {
    workspaces.activeWorkspace.mockResolvedValue(null);
    workspaces.listMyWorkspaces.mockResolvedValue([]);
  });

  it('list_workspaces returns no workspaces and the link', async () => {
    const result = await listWorkspaces.call(caller, {});
    expect(result.structuredContent).toEqual({
      workspaces: [],
      summary: expect.stringContaining('Create your workspace in Credalent: https://app.credalent.example/app'),
    });
  });

  it('switch_workspace returns the no-workspace copy and switches nothing', async () => {
    const result = await switchWorkspace.call(caller, { workspaceId: GULF });
    expect(result.isError).toBe(true);
    expect((result.content[0] as { text: string }).text).toContain('You are signed in and not in a workspace yet.');
    expect(workspaces.switchWorkspace).not.toHaveBeenCalled();
    expect(oauth.bindWorkspace).not.toHaveBeenCalled();
  });
});

// AIV-P2-212: a pause is told as a pause, never as "no workspace".
describe('Scenario: Pause and resume: the connected assistant', () => {
  const PAUSED = {
    content: [{ type: 'text', text: 'Your access to Demo is paused. Ask your workspace admin.' }],
    isError: true,
  };
  beforeEach(() => workspaces.listMyPausedWorkspaces.mockResolvedValue([{ id: DEMO, name: 'Demo' }]));

  // SAFETY: mutation check: removed stopIfPaused from switch_workspace, then list_workspaces, then whoami -> both rows failed each time
  it.each([
    ['this connection is for the paused workspace, and she works in others', DEMO, true],
    ['she has no other workspace', null, false],
  ])('each session tool says so when %s; nothing switches', async (_when, bound, others) => {
    if (!others) workspaces.listMyWorkspaces.mockResolvedValue([]);
    const on = { ...caller, workspaceId: bound };
    expect(await listWorkspaces.call(on, {})).toEqual(PAUSED);
    expect(await switchWorkspace.call(on, { workspaceId: GULF })).toEqual(PAUSED);
    expect(await whoami.call(on, {})).toEqual(PAUSED);
    expect(workspaces.switchWorkspace).not.toHaveBeenCalled();
    expect(oauth.bindWorkspace).not.toHaveBeenCalled();
  });

  it('a connection for a workspace where she is active is not stopped by a pause elsewhere', async () => {
    const result = await listWorkspaces.call({ ...caller, workspaceId: MERIDIAN }, {});
    expect(result.isError).toBeUndefined();
    expect(workspaces.listMyPausedWorkspaces).not.toHaveBeenCalled();
  });
});

describe('Scenario: Switching to a workspace she is not in is refused', () => {
  // SAFETY: mutation check: removed the `if (!target)` refusal from switch_workspace -> this test failed
  it('returns the fixed sentence and never asks the module to switch', async () => {
    const result = await switchWorkspace.call(caller, { workspaceId: DEMO });
    expect(result).toEqual({
      content: [{ type: 'text', text: 'You do not have access to this. Ask your workspace admin.' }],
      isError: true,
    });
    expect(workspaces.switchWorkspace).not.toHaveBeenCalled();
    expect(oauth.bindWorkspace).not.toHaveBeenCalled();
  });
});
