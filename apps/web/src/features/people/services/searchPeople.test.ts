import { ForbiddenError, type Role, type WorkspaceContext } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { searchPeople } from './searchPeople.ts';

// AIV-P2-139: the all-people search action, with the workspace context and the three contracts faked. The modules' own
// checks, on PostgreSQL, are tests/integration/src/all-people.test.ts. Synthetic opaque ids only.
const W1 = '0190d4a2-0000-7000-8000-000000000001';
const fake = vi.hoisted(() => ({
  role: 'recruiter' as Role,
  /** Set for a recruiter in a group. */
  reach: undefined as WorkspaceContext['reach'],
  authorize: vi.fn(),
  search: vi.fn(),
  applications: vi.fn(),
  listJobs: vi.fn(),
  getUser: vi.fn(),
  personIds: vi.fn(),
  hired: vi.fn(),
  logInfo: vi.fn(),
}));
const ctx = () =>
  ({
    userId: 'u1',
    workspaceId: W1,
    role: fake.role,
    status: 'active',
    tx: {},
    ...(fake.reach && { reach: fake.reach }),
  }) as WorkspaceContext;
vi.mock('@credalent/observability', () => ({
  log: { info: fake.logInfo, warn: vi.fn(), error: vi.fn() },
  annotateSpan: vi.fn(),
  withSpan: (_: string, fn: () => unknown) => fn(),
}));
vi.mock('@/server/auth', () => ({
  getSessionUserId: async () => 'u1',
  getIdentity: () => ({ getUser: fake.getUser }),
  sessionProof: async () => ({ mfaAt: 1 }),
}));
vi.mock('@/server/db', () => ({ getDb: () => ({}) }));
vi.mock('@/server/env', () => ({ env: () => ({ ADMIN_SECOND_FACTOR: 'on' }) }));
vi.mock('@credalent/audit/composition', () => ({ createAudit: () => ({}) }));
vi.mock('@credalent/workspaces/composition', () => ({
  createWorkspaces: () => ({
    activeWorkspace: async () => W1,
    withWorkspace: (_s: unknown, _w: string, fn: (c: WorkspaceContext) => unknown) => fn(ctx()),
    authorize: fake.authorize,
  }),
}));
vi.mock('@/server/people', () => ({ getCandidates: () => ({ searchPeople: fake.search }) }));
vi.mock('@/server/intake', () => ({
  getIntake: () => ({ listApplicationsOfPeople: fake.applications, listPersonIds: fake.personIds }),
}));
vi.mock('@/server/decisions', () => ({ getDecisions: () => ({ listHiredCandidateIds: fake.hired }) }));
vi.mock('@/server/jobs', () => ({ getJobs: () => ({ listJobs: fake.listJobs }) }));
vi.mock('next/navigation', () => ({
  forbidden: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;403');
  },
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT;${to}`);
  },
}));

const at = new Date('2026-11-14T08:00:00.000Z');

beforeEach(() => {
  vi.clearAllMocks();
  fake.role = 'recruiter';
  // The module's rule: `candidate.view` with no job is for admins and recruiters only.
  fake.authorize.mockImplementation(async (c: WorkspaceContext) => {
    if (c.role === 'hiring_owner' || c.role === 'interviewer') throw new ForbiddenError();
  });
  fake.search.mockResolvedValue({
    total: 52,
    people: [
      { id: 'p-1', displayName: 'Sara Al Qahtani', createdAt: at },
      { id: 'p-2', displayName: 'Unnamed applicant', createdAt: at },
    ],
  });
  fake.applications.mockResolvedValue([
    { personId: 'p-1', jobId: 'j-ai', stage: 'interview', receivedAt: at },
    { personId: 'p-2', jobId: 'j-old', stage: 'assessing', receivedAt: at },
  ]);
  fake.listJobs.mockResolvedValue([
    { id: 'j-ai', title: 'Senior AI Engineer', stage: 'round_1' },
    { id: 'j-old', title: 'Data Engineer, Marketplace', stage: 'closed' },
  ]);
});

describe('searchPeople', () => {
  it('reads a page, its applications and the jobs once, and folds them into rows', async () => {
    const page = await searchPeople({ query: 'sara', page: 1, archived: false });
    expect(fake.authorize).toHaveBeenCalledWith(ctx(), 'candidate.view', undefined);
    expect(fake.search).toHaveBeenCalledWith(ctx(), { query: 'sara', offset: 10, limit: 10, archived: false });
    expect(fake.applications).toHaveBeenCalledWith(ctx(), ['p-1', 'p-2']);
    expect(page.total).toBe(52);
    expect(page.rows[0]).toMatchObject({
      personId: 'p-1',
      name: 'Sara Al Qahtani',
      places: [{ jobTitle: 'Senior AI Engineer', kind: 'stage', stage: 'interview' }],
    });
    // A name not read yet is null, so the page says "Name not read yet".
    // A closed job reads as closed.
    expect(page.rows[1]).toMatchObject({ personId: 'p-2', name: null, places: [{ kind: 'closed' }] });
  });

  // AIV-P1-475: the query is a name or email fragment, personal data (AGENTS.md 1.2).
  // SAFETY: mutation check: added `query` to the log line in searchPeople.ts -> this test failed
  // AIV-P2-219: the applications read are hers only (intake narrows them), so the row's dates are too.
  // SAFETY: mutation check: built her rows as everyone's (no `ownJobsOnly`) -> this test failed (first arrived 3 Oct)
  it('Scenario: Same email, new CV. A recruiter in a group reads her own first arrival and no earlier archive', async () => {
    fake.reach = { jobIds: ['j-ai'], clientIds: [], hiddenJobIds: [], lookJobIds: [] };
    const [known, archivedOn, added] = ['2026-10-03', '2026-11-01', '2026-12-27'].map(
      (d) => new Date(`${d}T08:00:00Z`),
    );
    fake.search.mockResolvedValue({
      total: 1,
      people: [{ id: 'p-1', displayName: 'Tarek Mansour', createdAt: known, wasArchivedAt: archivedOn }],
    });
    fake.applications.mockResolvedValue([{ personId: 'p-1', jobId: 'j-ai', stage: 'new', receivedAt: added }]);
    try {
      const page = await searchPeople({ query: '', page: 0, archived: false });
      expect(page.rows[0]).toMatchObject({ firstArrived: added, wasArchivedAt: null });
    } finally {
      fake.reach = undefined;
    }
    expect((await searchPeople({ query: '', page: 0, archived: false })).rows[0]).toMatchObject({
      firstArrived: known,
      wasArchivedAt: archivedOn,
    });
  });

  it('logs the result count, never the query', async () => {
    await searchPeople({ query: 'Fatima', page: 0, archived: false });
    expect(fake.logInfo).toHaveBeenCalledWith(
      { area: 'people', 'people.count': 2, 'people.total': 52 },
      'people searched',
    );
    expect(JSON.stringify(fake.logInfo.mock.calls)).not.toContain('Fatima');
  });

  it('under "Archived", says who archived each person, by display name, when and why (AIV-P2-140)', async () => {
    fake.search.mockResolvedValue({
      total: 1,
      people: [
        {
          id: 'p-3',
          displayName: 'Hala Saleh',
          createdAt: at,
          archivedAt: at,
          archivedBy: 'u-ayesha',
          archiveReason: 'Moved abroad',
          wasArchivedAt: null,
        },
      ],
    });
    fake.getUser.mockResolvedValue({ displayName: 'Ayesha Perera', email: 'ayesha.perera@example.com' });
    const page = await searchPeople({ query: '', page: 0, archived: true });
    expect(fake.search).toHaveBeenCalledWith(ctx(), { query: '', offset: 0, limit: 10, archived: true });
    expect(page.rows[0]?.archived).toEqual({ at, by: 'Ayesha Perera', reason: 'Moved abroad' });
  });

  // SAFETY: mutation check: replaced the authorize call in workspaceAction with a no-op -> both 403 cases failed
  it.each(['hiring_owner', 'interviewer'] as const)('403 for %s, and nothing is read', async (role) => {
    fake.role = role;
    await expect(searchPeople({ query: '', page: 0, archived: false })).rejects.toThrow('403');
    expect(fake.search).not.toHaveBeenCalled();
    expect(fake.applications).not.toHaveBeenCalled();
  });

  it('narrows by the chosen filter, from the module that owns the fact (AIV-P2-154)', async () => {
    fake.personIds.mockResolvedValue(['p-1']);
    fake.hired.mockResolvedValue(['p-2']);
    for (const [only, ids] of [
      ['saved', ['p-1']],
      ['applied', ['p-1']],
      ['hired', ['p-2']],
    ] as const) {
      await searchPeople({ query: '', page: 0, archived: false, only });
      expect(fake.search).toHaveBeenLastCalledWith(ctx(), expect.objectContaining({ ids }));
    }
    expect(fake.personIds.mock.calls.map((c) => c[1])).toEqual(['saved', 'applied']);
  });

  it('refuses a malformed input before anything is read', async () => {
    await expect(searchPeople({ query: 'x'.repeat(201), page: 0, archived: false })).rejects.toThrow();
    await expect(searchPeople({ query: '', page: -1, archived: false })).rejects.toThrow();
    expect(fake.search).not.toHaveBeenCalled();
  });
});
