import { describe, expect, it } from 'vitest';
import {
  CANDIDATE_DATA_ACTIONS,
  ForbiddenError,
  JOBS_IN_REACH,
  PERMISSIONS,
  SecondFactorRequiredError,
  WorkspacePausedError,
  type Action,
  type JobResource,
} from '../domain/permissions.ts';
import { ROLES, type Member, type Role, type WorkspaceStatus } from '../domain/workspace.ts';
import { contextUseCases, type WorkspaceContext } from './context.ts';
import type { WorkspaceStore } from './workspaces.ts';

const W1 = '0190d4a2-0000-7000-8000-0000000000w1';
const J1: JobResource = { jobId: 'job-1' };
const J2: JobResource = { jobId: 'job-2' };

// A faked JobGrants port: every member holds a grant on job J1 only (the real lookup is tested in tests/integration).
const useCases = (
  member: Member | null = null,
  status: WorkspaceStatus | null = 'active',
  groups: { clientIds: string[]; jobIds: string[] }[] = [],
  scopes: unknown[] = [],
) =>
  contextUseCases<null>({
    inWorkspace: (_workspaceId, work) =>
      work(
        {
          findMember: async () => member,
          shareWorkspace: async () => status && { id: W1, status },
          listGrants: async () => [],
          groupsOf: async () => groups,
          listJobChoices: async () => [{ jobId: 'job-look', choice: 'look' }],
          setJobScope: async (reach: unknown) => void scopes.push(reach),
        } as unknown as WorkspaceStore,
        null,
      ),
    storeFor: () => ({}) as WorkspaceStore,
    grants: { covers: async (_ctx, resource) => resource.jobId === J1.jobId },
    active: { resolve: async () => null, memberships: async () => [] },
  });

const ctx = (role: Role, status: WorkspaceStatus = 'active'): WorkspaceContext<null> => ({
  userId: 'u',
  workspaceId: W1,
  role,
  status,
  tx: null,
});
const attempt = (role: Role, action: Action, resource?: JobResource, status: WorkspaceStatus = 'active') =>
  useCases()
    .authorize(ctx(role, status), action, resource)
    .then(
      () => 'allowed',
      (error: unknown) =>
        error instanceof WorkspacePausedError ? 'paused' : error instanceof ForbiddenError ? '403' : 'threw',
    );

// Every action × every role, on a job the member is granted, a job they are not, and no job: Y allowed, - 403.
//                      owner  admin  recruiter hiring_owner interviewer
const MATRIX: Record<Action, [string, string, string, string, string]> = {
  'job.create': ['YYY', 'YYY', 'YYY', '---', '---'],
  'job.list': ['YYY', 'YYY', 'YYY', 'YYY', 'YYY'],
  'job.view': ['YYY', 'YYY', 'YYY', 'Y--', 'Y--'],
  'rubric.edit': ['YYY', 'YYY', 'YYY', '---', '---'],
  'job.publish': ['YYY', 'YYY', 'YYY', '---', '---'],
  'workspace.settings': ['YYY', 'YYY', '---', '---', '---'],
  // SAFETY: mutation check: added hiring_owner to api_key.view -> this matrix failed (AIV-P2-171)
  'api_key.view': ['YYY', 'YYY', 'YYY', '---', '---'],
  'client.manage': ['YYY', 'YYY', 'YYY', '---', '---'],
  'job_access.manage': ['YYY', 'YYY', '---', '---', '---'],
  'job_access.view': ['YYY', 'YYY', 'YYY', '---', '---'],
  // SAFETY: mutation check: added recruiter to job.change_owner -> this matrix failed (AIV-P1-097)
  'job.change_owner': ['YYY', 'YYY', '---', '---', '---'],
  'job.assign_owner': ['YYY', 'YYY', 'YYY', '---', '---'],
  'member.invite': ['YYY', 'YYY', '---', '---', '---'],
  // SAFETY: mutation check: added interviewer to job.invite -> this matrix failed (AIV-P1-280)
  'job.invite': ['YYY', 'YYY', 'YYY', '---', '---'],
  // SAFETY: mutation check: added interviewer to job.accept_owner -> this matrix failed (AIV-P1-297)
  'job.accept_owner': ['YYY', 'YYY', '---', 'Y--', '---'],
  'rubric.approve': ['YYY', 'YYY', 'YYY', 'Y--', '---'],
  'job.change_stage': ['YYY', 'YYY', 'YYY', '---', '---'],
  // SAFETY: mutation check: added hiring_owner to job.edit_details -> this matrix failed (AIV-P1-207)
  'job.edit_details': ['YYY', 'YYY', 'YYY', '---', '---'],
  'candidate.create': ['YYY', 'YYY', 'YYY', '---', '---'],
  'candidate.view': ['YYY', 'YYY', 'YYY', 'Y--', 'Y--'],
  'candidate.duplicates': ['YYY', 'YYY', 'YYY', '---', '---'],
  // SAFETY: mutation check: added interviewer to candidate.merge -> this matrix failed (AIV-P1-018)
  'candidate.merge': ['YYY', 'YYY', 'YYY', '---', '---'],
  'candidate.unmerge': ['YYY', 'YYY', '---', '---', '---'],
  // SAFETY: mutation check: added interviewer to candidate.rename -> this matrix failed (AIV-P1-165)
  'candidate.rename': ['YYY', 'YYY', 'YYY', '---', '---'],
  // SAFETY: mutation check: added hiring_owner to candidate.archive -> this matrix failed (AIV-P2-140)
  'candidate.archive': ['YYY', 'YYY', 'YYY', '---', '---'],
  // SAFETY: mutation check: added recruiter to candidate.erase -> this matrix failed (AIV-P1-406)
  'candidate.erase': ['YYY', 'YYY', '---', '---', '---'],
  'candidate.correct': ['YYY', 'YYY', '---', '---', '---'],
  'candidate.note': ['YYY', 'YYY', 'YYY', 'Y--', 'Y--'],
  // SAFETY: mutation check: added interviewer to ai_feedback.record -> this matrix failed (AIV-P1-126)
  'ai_feedback.record': ['YYY', 'YYY', 'YYY', 'Y--', '---'],
  // SAFETY: mutation check: added interviewer to calibration.record -> this matrix failed (AIV-P2-070)
  'calibration.record': ['YYY', 'YYY', 'YYY', 'Y--', '---'],
  'calibration.view': ['YYY', 'YYY', 'YYY', 'Y--', '---'],
  'scorecard.submit': ['YYY', 'YYY', 'YYY', 'Y--', 'Y--'],
  // SAFETY: mutation check: added interviewer to interview.schedule -> this matrix failed (AIV-P2-001)
  'interview.schedule': ['YYY', 'YYY', 'YYY', '---', '---'],
  'application.triage': ['YYY', 'YYY', 'YYY', '---', '---'],
  'interview.view': ['YYY', 'YYY', 'YYY', 'Y--', 'Y--'],
  'interview.conduct': ['YYY', 'YYY', 'YYY', 'Y--', 'Y--'],
  // SAFETY: mutation check: added hiring_owner to pack.prepare -> this matrix failed (AIV-P2-009)
  'pack.prepare': ['YYY', 'YYY', 'YYY', '---', '---'],
  'pack.view': ['YYY', 'YYY', 'YYY', 'Y--', '---'],
  'evidence.matrix': ['YYY', 'YYY', 'YYY', 'Y--', '---'],
  'evidence_request.view': ['YYY', 'YYY', 'YYY', '---', '---'],
  // SAFETY: mutation check: re-added hiring_owner to decision.record -> this matrix failed (AIV-P1-217)
  'decision.record': ['YYY', 'YYY', 'YYY', '---', '---'],
  // SAFETY: mutation check: added hiring_owner and interviewer to candidate.message -> this matrix failed (AIV-P2-073)
  'candidate.message': ['YYY', 'YYY', 'YYY', '---', '---'],
  'audit.export': ['YYY', 'YYY', 'YYY', '---', '---'],
  // SAFETY: mutation check: added hiring_owner and interviewer to ranking.export -> this matrix failed (AIV-P1-209)
  'ranking.export': ['YYY', 'YYY', 'YYY', '---', '---'],
  // SAFETY: mutation check: added hiring_owner to insights.view -> this matrix failed (AIV-P2-024)
  'insights.view': ['YYY', 'YYY', 'YYY', '---', '---'],
  'insights.baseline': ['YYY', 'YYY', 'YYY', '---', '---'],
  // SAFETY: mutation check: added hiring_owner to library.read -> this matrix failed (AIV-P1-559)
  'library.read': ['YYY', 'YYY', 'YYY', '---', '---'],
  // SAFETY: mutation check: added recruiter to library.manage -> this matrix failed (AIV-P1-559)
  'library.manage': ['YYY', 'YYY', '---', '---', '---'],
  // SAFETY: mutation check: re-added hiring_owner and interviewer to application.add_link -> this matrix failed (AIV-P1-469)
  'application.add_link': ['YYY', 'YYY', 'YYY', '---', '---'],
  'file.upload': ['YYY', 'YYY', 'YYY', '---', '---'],
  // SAFETY: mutation check: re-added hiring_owner and interviewer to file.download -> this matrix failed (AIV-P1-091)
  'file.download': ['YYY', 'YYY', 'YYY', '---', '---'],
  // SAFETY: mutation check: added interviewer to assistant.ask -> this matrix failed (AIV-P2-030)
  'assistant.ask': ['YYY', 'YYY', 'YYY', '---', '---'],
  'support_access.approve': ['YYY', 'YYY', '---', '---', '---'],
  'support_access.stop': ['YYY', 'YYY', '---', '---', '---'],
  'support.request': ['YYY', 'YYY', 'YYY', 'YYY', 'YYY'],
  'member.self': ['YYY', 'YYY', 'YYY', 'YYY', 'YYY'],
  // AIV-P2-206 (ADR-029 point 9): the owner's alone; an admin may only answer a hand-over.
  // SAFETY: mutation check: added admin to workspace.plan and owner.hand_over -> this matrix failed
  'workspace.plan': ['YYY', '---', '---', '---', '---'],
  'owner.hand_over': ['YYY', '---', '---', '---', '---'],
  'owner.hand_over_answer': ['YYY', 'YYY', '---', '---', '---'],
  // AIV-P2-208: the roles page is for the people who work across the workspace.
  // SAFETY: mutation check: added hiring_owner to team.roles -> this matrix failed
  'team.roles': ['YYY', 'YYY', 'YYY', '---', '---'],
  'group.view': ['YYY', 'YYY', '---', '---', '---'],
  'group.manage': ['YYY', 'YYY', '---', '---', '---'],
  'group.lead': ['YYY', 'YYY', 'YYY', '---', '---'],
};

describe('authorize: the permission map', () => {
  it('the matrix lists every action in the map', () => {
    expect(Object.keys(MATRIX).toSorted()).toEqual(Object.keys(PERMISSIONS).toSorted());
  });

  // SAFETY: mutation check: treated a missing resource as allowed (`if (resource && ...)`) -> the "no job" cells failed
  it.each(
    Object.entries(MATRIX).flatMap(([action, cells]) => ROLES.map((role, i) => [action, role, cells[i]] as const)),
  )('%s as %s: granted job, other job, no job = %s', async (action, role, cells) => {
    const results = await Promise.all([J1, J2, undefined].map((r) => attempt(role, action as Action, r)));
    expect(results.map((r) => (r === 'allowed' ? 'Y' : r === '403' ? '-' : '?')).join('')).toBe(cells);
  });
});

describe('Scenario Outline: Actions are allowed by role (grant on job J1)', () => {
  it.each([
    ['recruiter', 'job.create', 'allowed'],
    ['interviewer', 'job.create', '403'],
    ['hiring_owner', 'rubric.approve', 'allowed'],
    ['recruiter', 'rubric.approve', 'allowed'],
    ['interviewer', 'rubric.approve', '403'],
    ['interviewer', 'scorecard.submit', 'allowed'],
    ['hiring_owner', 'decision.record', '403'],
    ['interviewer', 'decision.record', '403'],
  ] as const)('%s attempting %s on J1 is %s', async (role, action, result) => {
    expect(await attempt(role, action, J1)).toBe(result);
  });
});

describe("Scenario Outline: Job-scoped roles need a grant on the record's job", () => {
  it.each([
    ['hiring_owner', J1, 'allowed'],
    ['hiring_owner', J2, '403'],
    ['hiring_owner', undefined, '403'],
    ['interviewer', J2, '403'],
    ['recruiter', J2, 'allowed'],
    ['admin', undefined, 'allowed'],
  ] as const)('%s viewing a candidate on %o is %s', async (role, resource, result) => {
    expect(await attempt(role, 'candidate.view', resource)).toBe(result);
  });
});

// AIV-P2-037 (owner, 17 Dec 2026): a suspended workspace refuses every action, reads too. A workspace waiting for
// approval keeps its reads.
describe('Scenario: Members of a suspended workspace can neither read nor start work', () => {
  const reads: Action[] = [
    'job.list',
    'job.view',
    'job_access.view',
    'candidate.view',
    'candidate.duplicates',
    'interview.view',
    'pack.view',
    'evidence.matrix',
    'calibration.view',
    'evidence_request.view',
    'audit.export',
    'ranking.export',
    'insights.view',
    'file.download',
    'api_key.view',
    'library.read',
    'support_access.stop',
    'support.request',
    'member.self',
    'workspace.plan',
    'team.roles',
    'group.view',
  ];

  // SAFETY: mutation check: allowedWhile let a suspended workspace keep its reads -> this test failed
  it.each(Object.keys(PERMISSIONS) as Action[])('%s as owner while suspended', async (action) => {
    expect(await attempt('owner', action, J1, 'suspended')).toBe('paused');
  });

  // SAFETY: mutation check: removed the allowedWhile check from authorize -> this test failed (writes allowed)
  it.each(Object.keys(PERMISSIONS) as Action[])('%s as owner while waiting for approval', async (action) => {
    expect(await attempt('owner', action, J1, 'pending_approval')).toBe(reads.includes(action) ? 'allowed' : 'paused');
  });

  it('a role refusal still comes first, as a plain 403', async () => {
    expect(await attempt('interviewer', 'job.create', J1, 'suspended')).toBe('403');
  });

  it('withWorkspace hands the status read in its transaction to the context', async () => {
    const member: Member = { userId: 'u', workspaceId: W1, role: 'admin', status: 'active', title: null };
    expect(await useCases(member, 'suspended').withWorkspace({ userId: 'u' }, W1, async (c) => c.status)).toBe(
      'suspended',
    );
  });

  it('refuses when the workspace itself is gone', async () => {
    const member: Member = { userId: 'u', workspaceId: W1, role: 'admin', status: 'active', title: null };
    await expect(useCases(member, null).withWorkspace({ userId: 'u' }, W1, async () => 'ran')).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });
});

describe('withWorkspace', () => {
  it.each([
    ['not a member', null],
    ['invited', { userId: 'u', workspaceId: W1, role: 'admin', status: 'invited', title: null }],
    ['removed', { userId: 'u', workspaceId: W1, role: 'admin', status: 'removed', title: null }],
  ] as const)('refuses a user who is %s and never runs the handler', async (_label, member) => {
    let ran = false;
    await expect(
      useCases(member).withWorkspace({ userId: 'u' }, W1, async () => {
        ran = true;
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(ran).toBe(false);
  });

  it('passes an active member their role and the scoped transaction', async () => {
    const member: Member = { userId: 'u', workspaceId: W1, role: 'interviewer', status: 'active', title: null };
    expect(await useCases(member).withWorkspace({ userId: 'u' }, W1, async (c) => c)).toEqual(ctx('interviewer'));
  });
});

// AIV-P1-295: an empty workspace's My desk points to the member's own synthetic workspace, so each membership says.
describe('listMyWorkspaces', () => {
  it("says whether each of the user's workspaces is synthetic, oldest first", async () => {
    const rows = {
      own: { name: 'Pilot Hiring Co', synthetic: false },
      demo: { name: 'Meridian Talent', synthetic: true },
    };
    const mine = await contextUseCases<null>({
      inWorkspace: (_workspaceId, work) =>
        work(
          {
            findWorkspace: async (id: 'own' | 'demo') => ({ id, type: 'in_house', status: 'active', ...rows[id] }),
            readSettings: async () => null,
          } as unknown as WorkspaceStore,
          null,
        ),
      storeFor: () => ({}) as WorkspaceStore,
      grants: { covers: async () => false },
      active: {
        resolve: async () => null,
        memberships: async () => [
          { workspaceId: 'own', role: 'admin' },
          { workspaceId: 'demo', role: 'recruiter' },
        ],
      },
    }).listMyWorkspaces('u');
    expect(mine.map(({ id, name, synthetic }) => ({ id, name, synthetic }))).toEqual([
      { id: 'own', name: 'Pilot Hiring Co', synthetic: false },
      { id: 'demo', name: 'Meridian Talent', synthetic: true },
    ]);
  });
});

const asAdmin = (secondFactor: boolean | undefined, action: Action, role: Role = 'admin') =>
  useCases()
    .authorize({ ...ctx(role), ...(secondFactor !== undefined && { secondFactor }) }, action)
    .then(
      () => 'allowed',
      (error: unknown) => (error instanceof SecondFactorRequiredError ? 'second factor' : 'other'),
    );

// Scenario Outline: Admin actions need a fresh second factor (AIV-P1-396).
describe('authorize: admin-only actions need a second factor', () => {
  // SAFETY: mutation check: removed the secondFactor check from authorize -> this test failed
  it('refuses an admin-only action from a session without one', async () => {
    expect(await asAdmin(false, 'workspace.settings')).toBe('second factor');
    expect(await asAdmin(false, 'member.invite')).toBe('second factor');
  });

  // AIV-P2-206: the owner holds every admin action, so "only admins" now means "only the owner and admins".
  // SAFETY: mutation check: adminOnly back to `role === 'admin'` -> this test failed (the owner's and the admin's
  // admin-only actions ran without a second factor)
  it('still refuses the owner, and an admin, once the owner holds every admin action', async () => {
    for (const action of ['workspace.settings', 'member.invite', 'owner.hand_over', 'workspace.plan'] as const)
      expect(await asAdmin(false, action, 'owner')).toBe('second factor');
    expect(await asAdmin(false, 'owner.hand_over_answer')).toBe('second factor');
    expect(await asAdmin(true, 'owner.hand_over', 'owner')).toBe('allowed');
    expect(await asAdmin(false, 'job.create', 'owner')).toBe('allowed');
  });

  it('allows it with one, and leaves shared actions and callers with no session as they were', async () => {
    expect(await asAdmin(true, 'workspace.settings')).toBe('allowed');
    expect(await asAdmin(false, 'job.create')).toBe('allowed');
    expect(await asAdmin(undefined, 'workspace.settings')).toBe('allowed');
  });

  it('withWorkspace carries the session proof onto the context', async () => {
    const member = { userId: 'u', role: 'admin', status: 'active' } as Member;
    const seen = await useCases(member).withWorkspace({ userId: 'u', secondFactor: false }, W1, async (c) => c);
    expect(seen.secondFactor).toBe(false);
  });
});

const member = (role: Role): Member => ({ workspaceId: W1, userId: 'u', role, status: 'active', title: null });

// AIV-P2-215 (ADR-029 point 11): a recruiter in a group reaches only that group's jobs.
describe('a recruiter in a group', () => {
  const reach = {
    jobIds: ['job-1', 'job-look'],
    clientIds: ['client-1'],
    hiddenJobIds: ['job-hidden'],
    lookJobIds: ['job-look'],
  };
  const grouped = (action: Action, resource?: JobResource) =>
    useCases()
      .authorize({ ...ctx('recruiter'), reach }, action, resource)
      .then(
        () => 'allowed',
        () => '403',
      );

  // SAFETY: mutation check: removed the `ctx.reach` branch from authorize -> this test failed (job-2 was allowed)
  it('is refused a job outside their reach, by a job action and by a workspace action that names the job', async () => {
    expect(await grouped('job.view', J1)).toBe('allowed');
    expect(await grouped('job.view', J2)).toBe('403');
    expect(await grouped('candidate.create', J2)).toBe('403');
    expect(await grouped('job.view', { jobId: 'job-9', clientId: 'client-1' })).toBe('allowed');
  });

  it('is refused a job action that names no job, and keeps workspace actions that name none', async () => {
    expect(await grouped('job.view')).toBe('403');
    expect(await grouped('job.list')).toBe('allowed');
    expect(await grouped('job.create')).toBe('allowed');
    // An entry point whose reads are narrowed says so, and passes on the role; nobody else gains from it.
    expect(await grouped('interview.view', JOBS_IN_REACH)).toBe('allowed');
    expect(await attempt('interviewer', 'interview.view', JOBS_IN_REACH)).toBe('403');
  });

  // SAFETY: mutation check: `refused` false for every workspace action in authorize -> this test failed (each action
  // on candidate data was allowed with no job named)
  it.each(CANDIDATE_DATA_ACTIONS)('takes %s only on a job they name and reach', async (action) => {
    expect(await grouped(action)).toBe('403');
    expect(await grouped(action, JOBS_IN_REACH)).toBe('403');
    expect(await grouped(action, J2)).toBe('403');
    expect(await grouped(action, J1)).toBe('allowed');
    // A recruiter in no group, and an admin, are not asked for a job.
    expect(await attempt('recruiter', action)).toBe('allowed');
    if ('reads' in PERMISSIONS[action]) expect(await grouped(action, { jobId: 'job-look' })).toBe('allowed');
    else expect(await grouped(action, { jobId: 'job-look' })).toBe('403');
  });

  // SAFETY: mutation check: dropped `!reach.hiddenJobIds.includes(jobId)` from reachCovers -> this test failed
  it('never reaches a job marked "Not on it", even through its client', async () => {
    expect(await grouped('job.view', { jobId: 'job-hidden', clientId: 'client-1' })).toBe('403');
  });

  it('asks the assistant with no job named: each read behind it is checked by its own module (AIV-P2-220)', async () => {
    expect(await grouped('assistant.ask')).toBe('allowed');
    expect(await attempt('hiring_owner', 'assistant.ask')).toBe('403');
  });

  // SAFETY: mutation check: removed the lookJobIds line from authorize -> this test failed (rubric.edit was allowed)
  it('reads a job they "Can look" at and writes nothing on it', async () => {
    const look = { jobId: 'job-look' };
    expect(await grouped('job.view', look)).toBe('allowed');
    expect(await grouped('ranking.export', look)).toBe('allowed');
    for (const action of ['rubric.edit', 'candidate.note', 'decision.record', 'candidate.create'] as const)
      expect(await grouped(action, look)).toBe('403');
  });

  // SAFETY: mutation check: `setJobScope(null)` for every member in withWorkspace -> this test failed (scope was null)
  it('gets the reach of their groups and choices from withWorkspace, and the database scope with it', async () => {
    const scopes: unknown[] = [];
    const seen = await useCases(
      member('recruiter'),
      'active',
      [{ clientIds: ['client-1'], jobIds: ['job-1'] }],
      scopes,
    ).withWorkspace({ userId: 'u' }, W1, async (c) => c.reach);
    expect(seen).toEqual({
      jobIds: ['job-1', 'job-look'],
      clientIds: ['client-1'],
      hiddenJobIds: [],
      lookJobIds: ['job-look'],
    });
    expect(scopes).toEqual([seen]);
  });

  it('in no group sees every job, as do the owner and an admin who are in one', async () => {
    const groups = [{ clientIds: [], jobIds: ['job-1'] }];
    for (const [role, of] of [
      ['recruiter', []],
      ['admin', groups],
      ['owner', groups],
    ] as const) {
      const scopes: unknown[] = [];
      const seen = await useCases(member(role), 'active', [...of], scopes).withWorkspace(
        { userId: 'u' },
        W1,
        async (c) => c.reach,
      );
      expect(seen).toBeUndefined();
      expect(scopes).toEqual([null]);
    }
  });

  it('a hiring owner keeps their grants as the database scope, with no reach on the context', async () => {
    const scopes: unknown[] = [];
    const seen = await useCases(member('hiring_owner'), 'active', [], scopes).withWorkspace(
      { userId: 'u' },
      W1,
      async (c) => c.reach,
    );
    expect(seen).toBeUndefined();
    expect(scopes).toEqual([{ jobIds: [], clientIds: [], hiddenJobIds: [], lookJobIds: [] }]);
  });
});
