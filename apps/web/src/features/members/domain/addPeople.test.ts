import { getTranslations } from '@credalent/i18n';
import { ForbiddenError, JOB_SCOPED_ROLES, LEADER_ADDS, type WorkspaceContext } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { describe, expect, it } from 'vitest';
import {
  ADD_ROLES,
  addPeopleSchema,
  addressProblems,
  LEADER_ROLES,
  parseAddresses,
  placesAfter,
  ROLE_CANNOT,
  roleGuide,
} from './addPeople.ts';

// AIV-P2-209. Synthetic cast.
const KEY = '0190d4a2-0000-7000-8000-000000000001';
const QA_JOB = '0190d4a2-0000-7000-8000-000000000900';
const problems = (typed: string, onTeam: string[] = []) => addressProblems(parseAddresses(typed), new Set(onTeam));

describe('the address list', () => {
  it('splits on commas, semicolons and white space, lower-cases, and drops blanks', () => {
    expect(parseAddresses(' Hana@Example.com, bilal@example.com;\n omar@example.com ,, ')).toEqual([
      'hana@example.com',
      'bilal@example.com',
      'omar@example.com',
    ]);
    expect(parseAddresses('  ')).toEqual([]);
  });

  // Scenario Outline: A problem address sends nothing.
  it.each([
    ['an incomplete email', 'hana@example.com, bilal@', [], [{ address: 'bilal@', problem: 'incomplete' }]],
    [
      'someone already a member',
      'hana@example.com, Omar@example.com',
      ['omar@example.com'],
      [{ address: 'omar@example.com', problem: 'onTeam' }],
    ],
    [
      'the same address twice',
      'hana@example.com, HANA@example.com',
      [],
      [{ address: 'hana@example.com', problem: 'twice' }],
    ],
    [
      'a 21st address',
      Array.from({ length: 21 }, (_, n) => `person${n + 1}@example.com`).join(', '),
      [],
      [{ address: 'person21@example.com', problem: 'tooMany' }],
    ],
  ] as const)('%s is named with its problem', (_case, typed, onTeam, expected) => {
    expect(problems(typed, [...onTeam])).toEqual(expected);
  });

  it('twenty good addresses have no problem', () => {
    expect(problems(Array.from({ length: 20 }, (_, n) => `person${n}@example.com`).join(' '))).toEqual([]);
  });
});

describe('what the form sends', () => {
  const input = {
    emails: ['hana@example.com'],
    role: 'recruiter',
    jobIds: [],
    clientIds: [],
    words: '',
    requestKey: KEY,
  };
  const refused = (changes: object) => addPeopleSchema.safeParse({ ...input, ...changes }).error?.issues[0]?.path[0];

  it('accepts one to twenty whole addresses, each once, with a role that is never the owner', () => {
    expect(addPeopleSchema.safeParse(input).success).toBe(true);
    expect(refused({ emails: [] })).toBe('emails');
    expect(refused({ emails: ['bilal@'] })).toBe('emails');
    expect(refused({ emails: ['hana@example.com', 'Hana@example.com'] })).toBe('emails');
    expect(refused({ emails: Array.from({ length: 21 }, (_, n) => `p${n}@example.com`) })).toBe('emails');
    expect(refused({ role: 'owner' })).toBe('role');
    expect(refused({ words: 'x'.repeat(501) })).toBe('words');
    expect(refused({ requestKey: 'again' })).toBe('requestKey');
    expect(addPeopleSchema.safeParse({ ...input, title: 'CPO' }).success).toBe(false);
  });

  it('hiring owners and interviewers need a job or a client; admins and recruiters are given none', () => {
    expect(refused({ role: 'hiring_owner' })).toBe('jobIds');
    expect(refused({ role: 'interviewer' })).toBe('jobIds');
    expect(addPeopleSchema.safeParse({ ...input, role: 'hiring_owner', jobIds: [QA_JOB] }).success).toBe(true);
    expect(addPeopleSchema.safeParse({ ...input, role: 'interviewer', clientIds: [QA_JOB] }).success).toBe(true);
    expect(refused({ role: 'recruiter', jobIds: [QA_JOB] })).toBe('jobIds');
  });
});

describe("a group's leader (AIV-P2-216)", () => {
  it('is offered exactly the roles the workspaces module lets them add', () => {
    expect([...LEADER_ROLES]).toEqual([...LEADER_ADDS]);
  });
});

describe('places after this', () => {
  const places = { used: 4, limit: 10 };
  it('Scenario: Two recruiters: 4 of 10 used reads 6 of 10 after this', () => {
    expect(placesAfter('recruiter', 2, places)).toEqual({ free: false, after: 6, limit: 10, full: false });
    expect(placesAfter('admin', 6, places)).toMatchObject({ after: 10, full: false });
  });

  it('Scenario: Not enough places: 9 of 10 used and 2 recruiters is full', () => {
    expect(placesAfter('recruiter', 2, { used: 9, limit: 10 })).toEqual({
      free: false,
      after: 11,
      limit: 10,
      full: true,
    });
    expect(placesAfter('recruiter', 1, { used: 9, limit: 10 })).toMatchObject({ after: 10, full: false });
  });

  it('hiring owners and interviewers are free, at the limit too; no address yet takes no place', () => {
    expect(placesAfter('hiring_owner', 5, { used: 10, limit: 10 })).toEqual({ free: true });
    expect(placesAfter('interviewer', 20, { used: 10, limit: 10 })).toEqual({ free: true });
    expect(placesAfter('recruiter', 0, places)).toMatchObject({ after: 4, full: false });
  });
});

// The module's own `authorize`, which reads the real permission table (as join.test.ts does). A role the table does
// not give the action is refused with `ForbiddenError` before anything is read. A role it does give it passes, or, for
// a job-scoped role on a job's action, goes on to read its grants, which fails here in another way (there is no
// database). So a "Cannot" line is true when each of its actions is refused with `ForbiddenError`.
const { authorize } = createWorkspaces({} as never, {} as never);
const holds = (role: string, action: Parameters<typeof authorize>[1]) =>
  authorize({ userId: 'u', workspaceId: 'w', role, status: 'active', tx: {} } as WorkspaceContext, action, {
    jobId: 'job',
  }).then(
    () => true,
    (error: unknown) => !(error instanceof ForbiddenError),
  );

describe('"<Role> can" and "Cannot"', () => {
  it.each(ADD_ROLES)(
    'each "Cannot" line for %s names only what the permission table refuses that role',
    async (role) => {
      expect(ROLE_CANNOT[role].length).toBeGreaterThan(0);
      for (const { line, actions } of ROLE_CANNOT[role]) {
        // "See other jobs" is the job scope (ADR-005 point 6), not an action: only job-scoped roles may carry it.
        if (actions.length === 0) expect([line, JOB_SCOPED_ROLES.includes(role)]).toEqual(['otherJobs', true]);
        for (const action of actions) expect([line, action, await holds(role, action)]).toEqual([line, action, false]);
      }
    },
  );

  it('the check tells a held action from a refused one', async () => {
    expect(await holds('recruiter', 'decision.record')).toBe(true);
    expect(await holds('hiring_owner', 'pack.view')).toBe(true);
    expect(await holds('interviewer', 'scorecard.submit')).toBe(true);
    expect(await holds('interviewer', 'pack.view')).toBe(false);
    expect(await holds('hiring_owner', 'decision.record')).toBe(false);
    expect(await holds('admin', 'workspace.plan')).toBe(false);
  });

  it('every line has its words, and a recruiter is told they approve guides and record decisions', async () => {
    const t = await getTranslations('en', 'UTC');
    for (const role of ADD_ROLES) {
      const { can, cannot } = roleGuide(role);
      for (const line of can) expect(t(`join.can.lines.${line}`)).not.toBe('');
      for (const line of cannot) expect(t(`members.add.cannot.${line}`)).not.toBe('');
      expect(t(`members.add.does.${role}`)).not.toBe('');
    }
    expect(roleGuide('recruiter').can.map((line) => t(`join.can.lines.${line}`))).toContain(
      'Approve scoring guides and record decisions',
    );
    expect(roleGuide('hiring_owner').cannot.map((line) => t(`members.add.cannot.${line}`))).toContain(
      'Record the decision',
    );
  });
});
