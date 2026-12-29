import type { IdentityContract, User } from '@credalent/identity';
import {
  ForbiddenError,
  JOBS_IN_REACH,
  SecondFactorRequiredError,
  WorkspacePausedError,
  type Member,
  type WorkspaceContext,
} from '@credalent/workspaces';
import { JobClosedError } from '@credalent/jobs';
import { beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { z } from 'zod';
import { SCORECARD_LOST } from '@/features/job-header/domain/scorecardLost.ts';
import { clientName, currentMembership, freshSecondFactor, inActiveWorkspace, workspaceAction } from './workspace.ts';

const W1 = '0190d4a2-0000-7000-8000-000000000001';
const session = vi.fn<() => Promise<string | null>>();
const fake = {
  activeWorkspace: vi.fn<() => Promise<string | null>>(),
  withWorkspace: vi.fn(),
  authorize: vi.fn(),
  getWorkspace: vi.fn(),
  listClients: vi.fn(async () => [{ id: 'c1', name: 'Falcon Pay' }]),
};

const telemetry = vi.hoisted(() => ({
  annotateSpan: vi.fn(),
  withSpan: vi.fn((_name: string, fn: () => Promise<unknown>) => fn()),
}));
vi.mock('@credalent/observability', () => telemetry);
const proof = vi.fn(async () => ({
  operator: false,
  mfaAt: Math.floor(Date.now() / 1000) as number | null,
  google: false,
}));
vi.mock('./auth', () => ({
  getSessionUserId: () => session(),
  getIdentity: () => ({ getUser: async () => ({ email: 'omar.agency@example.com', displayName: 'Omar Agency' }) }),
  sessionProof: () => proof(),
}));
const config = vi.hoisted(() => ({ ADMIN_SECOND_FACTOR: 'on', PILOT_MODE: 'off' }));
vi.mock('./env', () => ({ env: () => config }));
vi.mock('./db', () => ({ getDb: () => ({}) }));
vi.mock('./jobs', () => ({ getJobs: () => ({}) }));
const revalidated = vi.hoisted(() => vi.fn());
vi.mock('next/cache', () => ({ revalidatePath: revalidated }));
const referer = vi.hoisted(() => ({ value: null as string | null }));
vi.mock('next/headers', () => ({ headers: async () => new Headers(referer.value ? { referer: referer.value } : {}) }));
vi.mock('@credalent/audit/composition', () => ({ createAudit: () => ({}) }));
const made = vi.hoisted(() => vi.fn());
vi.mock('@credalent/workspaces/composition', () => ({
  createWorkspaces: (...args: unknown[]) => {
    made(...args);
    return fake;
  },
}));
vi.mock('next/navigation', () => ({
  forbidden: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;403');
  },
  unauthorized: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;401');
  },
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT;${to}`);
  },
}));

const ctx: WorkspaceContext = {
  userId: 'u1',
  workspaceId: W1,
  role: 'interviewer',
  status: 'active',
  tx: {} as WorkspaceContext['tx'],
};
const handler = vi.fn(async (_ctx: WorkspaceContext, input: { candidateId: string }) => `ok ${input.candidateId}`);
// Stands in for a lookup of the stored record's job through ctx.tx: candidate C2 is on job J2.
const jobOf = vi.fn(async (_ctx: WorkspaceContext, { candidateId }: { candidateId: string }) => ({
  jobId: candidateId === 'C2' ? 'J2' : 'J1',
}));
const viewCandidate = workspaceAction('candidate.view', handler, {
  input: z.object({ candidateId: z.string() }),
  resource: jobOf,
});

beforeEach(() => {
  vi.clearAllMocks();
  referer.value = null;
  session.mockResolvedValue('u1');
  fake.activeWorkspace.mockResolvedValue(W1);
  fake.withWorkspace.mockImplementation((_s, _w, fn: (c: WorkspaceContext) => unknown) => fn(ctx));
  fake.authorize.mockResolvedValue(undefined);
});

// Scenario Outline: Admin actions need a fresh second factor (AIV-P1-396).
const now = () => Math.floor(Date.now() / 1000);

describe('the second factor in the workspace context', () => {
  it.each([
    ['proven an hour ago', () => now() - 3600, true],
    ['proven 13 hours ago', () => now() - 13 * 3600, false],
    ['never proven', () => null, false],
  ])('a session whose second factor was %s opens the context with secondFactor %s', async (_case, at, secondFactor) => {
    const mfaAt = at();
    proof.mockResolvedValueOnce({ operator: false, mfaAt, google: false });
    await viewCandidate({ candidateId: 'C1' });
    expect(fake.withWorkspace).toHaveBeenCalledWith({ userId: 'u1', secondFactor }, W1, expect.any(Function));
  });

  // SAFETY: mutation check: dropped the ADMIN_SECOND_FACTOR=off test from proofFresh -> the first expectation failed; made
  // it ignore `on` (always waived) -> the second failed
  it('ADMIN_SECOND_FACTOR=off waives the proof; on still needs it', async () => {
    const unproven = { operator: false, mfaAt: null, google: false };
    try {
      config.ADMIN_SECOND_FACTOR = 'off';
      proof.mockResolvedValueOnce(unproven);
      await viewCandidate({ candidateId: 'C1' });
      expect(fake.withWorkspace).toHaveBeenLastCalledWith(
        { userId: 'u1', secondFactor: true },
        W1,
        expect.any(Function),
      );
      config.ADMIN_SECOND_FACTOR = 'on';
      proof.mockResolvedValueOnce(unproven);
      await viewCandidate({ candidateId: 'C1' });
      expect(fake.withWorkspace).toHaveBeenLastCalledWith(
        { userId: 'u1', secondFactor: false },
        W1,
        expect.any(Function),
      );
    } finally {
      config.ADMIN_SECOND_FACTOR = 'on';
    }
  });

  // AIV-P1-480 "A deep link comes back to its section": the redirect carries the page the action was posted from.
  // SAFETY: mutation check: carried the referer's path unchecked (no safeSettingsNext) -> the evil.example and /app/jobs
  // rows failed
  it.each([
    ['no page known', null, '%2Fapp%2Fsettings'],
    ['a Settings section', 'https://app.credalent.example/app/settings/members?x=1', '%2Fapp%2Fsettings%2Fmembers'],
    ['a page outside Settings', 'https://app.credalent.example/app/jobs', '%2Fapp%2Fsettings'],
    ['another site', 'https://evil.example/', '%2Fapp%2Fsettings'],
    ['a page that is not a URL', 'not a url', '%2Fapp%2Fsettings'],
  ])(
    'an admin-only action refused for want of a second factor sends the admin to sign in again (%s)',
    async (_case, from, next) => {
      referer.value = from;
      fake.authorize.mockRejectedValueOnce(new SecondFactorRequiredError());
      await expect(viewCandidate({ candidateId: 'C1' })).rejects.toThrow(
        `NEXT_REDIRECT;/sign-in?next=${next}&error=mfa_required`,
      );
    },
  );

  // AIV-P1-517 "A stale tab on a closed job says the job is closed".
  // SAFETY: mutation check: dropped the JobClosedError branch from refused -> this test failed (the 403 page instead)
  it('a closed job sends the stale tab to the job, which says it is closed; any other refusal is the 403 page', async () => {
    const JOB = '0190d4a2-0000-7000-8000-00000000000b';
    fake.authorize.mockRejectedValueOnce(new JobClosedError(JOB));
    await expect(viewCandidate({ candidateId: 'C1' })).rejects.toThrow(`NEXT_REDIRECT;/app/jobs/${JOB}`);
    // Its pages are read again, so they say it is closed and offer nothing.
    expect(revalidated).toHaveBeenCalledWith(`/app/jobs/${JOB}`, 'layout');
    // A scorecard names the page that also says its changes were not saved (AIV-P1-766).
    const refused = inActiveWorkspace(async () => Promise.reject(new JobClosedError(JOB)), SCORECARD_LOST);
    await expect(refused).rejects.toThrow(`NEXT_REDIRECT;/app/jobs/${JOB}/rubric?lost=scorecard`);
    fake.authorize.mockRejectedValueOnce(new JobClosedError());
    await expect(viewCandidate({ candidateId: 'C1' })).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    fake.authorize.mockRejectedValueOnce(new ForbiddenError());
    await expect(viewCandidate({ candidateId: 'C1' })).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
  });
});

// SAFETY: mutation check: dropped the 12-hour age from freshSecondFactor (any mfaAt counted) -> this test failed
it('a second factor is fresh for 12 hours after it was proven', () => {
  expect(freshSecondFactor(1000, 1000 + 12 * 3600)).toBe(true);
  expect(freshSecondFactor(1000, 1001 + 12 * 3600)).toBe(false);
  expect(freshSecondFactor(null, 1000)).toBe(false);
});

describe('the app’s workspaces', () => {
  // Without the hooks a hand-over's request would tell nobody and its bell row would never close (AIV-P2-233).
  it('are built with the bell’s half of a hand-over', async () => {
    vi.resetModules();
    const { getWorkspaces } = await import('./workspace.ts');
    getWorkspaces();
    expect(made.mock.calls.at(-1)?.[5]).toEqual({ asked: expect.any(Function), closed: expect.any(Function) });
  });
});

describe('workspaceAction', () => {
  it("runs the handler in the active workspace after authorising the action on the record's job", async () => {
    expect(await viewCandidate({ candidateId: 'C2' })).toBe('ok C2');
    expect(fake.withWorkspace).toHaveBeenCalledWith({ userId: 'u1', secondFactor: true }, W1, expect.any(Function));
    expect(jobOf).toHaveBeenCalledWith(ctx, { candidateId: 'C2' });
    expect(fake.authorize).toHaveBeenCalledWith(ctx, 'candidate.view', { jobId: 'J2' });
  });

  // AIV-P2-215: with no job named, a recruiter in a group passes the role's gate by saying so; nobody else changes.
  it('names JOBS_IN_REACH for a recruiter in a group when the entry point names no job', async () => {
    const bare = workspaceAction('interview.schedule', handler, { input: z.object({ candidateId: z.string() }) });
    await bare({ candidateId: 'C1' });
    expect(fake.authorize).toHaveBeenLastCalledWith(ctx, 'interview.schedule', undefined);
    const reach = { jobIds: ['J1'], clientIds: [], hiddenJobIds: [], lookJobIds: [] };
    fake.withWorkspace.mockImplementation((_s, _w, fn: (c: WorkspaceContext) => unknown) => fn({ ...ctx, reach }));
    await bare({ candidateId: 'C1' });
    expect(fake.authorize).toHaveBeenLastCalledWith({ ...ctx, reach }, 'interview.schedule', JOBS_IN_REACH);
    await viewCandidate({ candidateId: 'C2' });
    expect(fake.authorize).toHaveBeenLastCalledWith({ ...ctx, reach }, 'candidate.view', { jobId: 'J2' });
  });

  // Correlation (AIV-P0-018): the span carries the workspace id, never the user's email.
  it('runs in a span named after the action, tagged with the workspace id', async () => {
    await viewCandidate({ candidateId: 'C1' });
    expect(telemetry.withSpan).toHaveBeenCalledWith('action candidate.view', expect.any(Function));
    expect(telemetry.annotateSpan).toHaveBeenCalledWith({ 'workspace.id': W1 });
  });

  it('rejects input that fails its schema before opening any workspace', async () => {
    await expect(viewCandidate({ candidateId: 7 } as unknown as { candidateId: string })).rejects.toThrow();
    expect(fake.activeWorkspace).not.toHaveBeenCalled();
    expect(handler).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: dropped the authorize call from workspaceAction -> this test failed
  it('a refused action renders the 403 page and never runs the handler', async () => {
    fake.authorize.mockRejectedValue(new ForbiddenError());
    await expect(viewCandidate({ candidateId: 'C2' })).rejects.toThrow('403');
    expect(handler).not.toHaveBeenCalled();
  });

  // AIV-P2-037: the paused refusal comes from authorize (the workspaces module's context test is the mutation check).
  it('Scenario: Members of a suspended workspace can read but not start work: a paused refusal is the 403 page', async () => {
    fake.authorize.mockRejectedValue(new WorkspacePausedError('suspended'));
    await expect(viewCandidate({ candidateId: 'C2' })).rejects.toThrow('403');
    expect(handler).not.toHaveBeenCalled();
  });

  it('a user who is not a member of the active workspace gets the 403 page', async () => {
    fake.withWorkspace.mockRejectedValue(new ForbiddenError());
    await expect(viewCandidate({ candidateId: 'C1' })).rejects.toThrow('403');
  });

  it('no active workspace is 403, and no session is the 401 page', async () => {
    fake.activeWorkspace.mockResolvedValue(null);
    await expect(viewCandidate({ candidateId: 'C1' })).rejects.toThrow('403');
    session.mockResolvedValue(null);
    await expect(viewCandidate({ candidateId: 'C1' })).rejects.toThrow('401');
    expect(handler).not.toHaveBeenCalled();
  });
});

// Scenario: The recruiter side cannot tell that a recruiter is also a candidate (AIV-P0-011). Checked by `tsc`: a
// candidate field, flag or account id added to any of these member views fails the typecheck.
// SAFETY: mutation check: added `candidateAccountId?: string` to Member -> tsc failed on this test
it('the recruiter-facing member views hold no candidate field', () => {
  expectTypeOf<keyof Member>().toEqualTypeOf<'userId' | 'workspaceId' | 'role' | 'status' | 'title'>();
  expectTypeOf<keyof User>().toEqualTypeOf<'id' | 'email' | 'displayName' | 'createdAt'>();
  expectTypeOf<keyof IdentityContract>().toEqualTypeOf<
    | 'upsertUserFromIdToken'
    | 'emailExists'
    | 'getUser'
    | 'getUsers'
    | 'findUsersByEmails'
    | 'setDisplayName'
    | 'revokeSessions'
    | 'sessionsValidAfter'
    // AIV-P2-201: a time by user id; no candidate field.
    | 'markActive'
    | 'lastActive'
  >();
  expectTypeOf<keyof NonNullable<Awaited<ReturnType<typeof currentMembership>>>>().toEqualTypeOf<
    'name' | 'role' | 'workspaceId' | 'workspaceName' | 'synthetic' | 'status' | 'trialEnded'
  >();
});

const told = async (role: WorkspaceContext['role'], trialEndsOn: string | null) => {
  fake.activeWorkspace.mockResolvedValue(W1);
  fake.withWorkspace.mockImplementation(async (_session, _id, fn) => fn({ ...ctx, role }));
  fake.getWorkspace.mockResolvedValue({
    id: W1,
    name: 'Trial Agency (example)',
    synthetic: true,
    status: 'active',
    trialEndsOn,
  });
  return (await currentMembership())?.trialEnded;
};

// AIV-P5-057: the workspace is told its trial ended, its admins only; the server decides, not the shell.
describe('the trial-ended notice', () => {
  // SAFETY: mutation check: removed `role === 'admin' &&` from currentMembership -> this test failed
  it('is for admins only, for a trial past its end day, and never in the pilot', async () => {
    expect(await told('admin', '2020-01-01')).toBe(true);
    for (const role of ['recruiter', 'hiring_owner', 'interviewer'] as const)
      expect(await told(role, '2020-01-01')).toBe(false);
    expect(await told('admin', '2999-01-01')).toBe(false);
    expect(await told('admin', null)).toBe(false);
    config.PILOT_MODE = 'on';
    expect(await told('admin', '2020-01-01')).toBe(false);
    config.PILOT_MODE = 'off';
  });
});

// AIV-P1-165: an agency's client list is the agency's own.
describe('clientName', () => {
  // SAFETY: mutation check: removed the role check from clientName -> this test failed (a hiring owner read the clients)
  it('names the client for a recruiter, and reads nothing for a hiring owner', async () => {
    expect(await clientName({ ...ctx, role: 'hiring_owner' }, 'c1')).toBeNull();
    expect(fake.listClients).not.toHaveBeenCalled();
    expect(await clientName({ ...ctx, role: 'recruiter' }, 'c1')).toBe('Falcon Pay');
  });
});
