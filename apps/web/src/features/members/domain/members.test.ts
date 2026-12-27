import { JOB_SCOPED_ROLES, PERMISSIONS } from '@credalent/workspaces';
import { describe, expect, it } from 'vitest';
import { acceptView } from './accept.ts';
import {
  inTeamFilter,
  parseInviteForm,
  parseManageForm,
  possessive,
  ROLE_ROWS,
  roleTable,
  sees,
  TEAM_FILTERS,
  type MemberRow,
} from './members.ts';

const JOB = '0190d4a2-0000-7000-9000-000000001031';
const CLIENT = '0190d4a2-0000-7000-9000-000000002031';

const form = (fields: Record<string, string | string[]>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields))
    for (const v of Array.isArray(value) ? value : [value]) data.append(key, v);
  return data;
};

describe('parseInviteForm', () => {
  it('a hiring owner with a client is an invitation to that client', () => {
    expect(
      parseInviteForm(
        form({ email: ' faisal@example.com ', role: 'hiring_owner', title: 'Head of Engineering', clientIds: CLIENT }),
      ),
    ).toEqual({
      input: {
        email: 'faisal@example.com',
        name: '',
        role: 'hiring_owner',
        title: 'Head of Engineering',
        jobIds: [],
        clientIds: [CLIENT],
      },
    });
  });

  it('takes the invitee’s display name, trimmed', () => {
    const parsed = parseInviteForm(
      form({ email: 'hana@example.com', name: '  Hana Owner ', role: 'recruiter', title: '' }),
    );
    expect(parsed).toMatchObject({ input: { name: 'Hana Owner' } });
  });

  it('a hiring owner or interviewer with no job or client asks for jobs', () => {
    expect(parseInviteForm(form({ email: 'huda@example.com', role: 'interviewer', title: '' }))).toEqual({
      error: 'jobsRequired',
    });
  });

  it("drops the picker's choices for a recruiter, who sees every job", () => {
    const parsed = parseInviteForm(
      form({ email: 'omar.agency@example.com', role: 'recruiter', title: '', jobIds: JOB }),
    );
    expect(parsed).toMatchObject({ input: { role: 'recruiter', jobIds: [], clientIds: [] } });
  });

  it.each([
    ['a bad email', { email: 'not-an-email', role: 'recruiter', title: '' }, 'email'],
    ['an unknown role', { email: 'huda@example.com', role: 'owner', title: '' }, 'failed'],
    [
      'a job id that is not a uuid',
      { email: 'huda@example.com', role: 'interviewer', title: '', jobIds: 'x' },
      'failed',
    ],
  ])('refuses %s', (_label, fields, error) => {
    expect(parseInviteForm(form(fields))).toEqual({ error });
  });
});

describe('parseManageForm', () => {
  it('reads each change and refuses a malformed one', () => {
    expect(parseManageForm(form({ intent: 'role', userId: JOB, role: 'recruiter' }))).toEqual({
      intent: 'role',
      userId: JOB,
      role: 'recruiter',
    });
    expect(parseManageForm(form({ intent: 'jobs', userId: JOB }))).toEqual({
      intent: 'jobs',
      userId: JOB,
      jobIds: [],
      clientIds: [],
    });
    expect(parseManageForm(form({ intent: 'reissue', invitationId: JOB }))).toEqual({
      intent: 'reissue',
      invitationId: JOB,
    });
    expect(parseManageForm(form({ intent: 'reissue', invitationId: 'x' }))).toBeNull();
    expect(parseManageForm(form({ intent: 'revoke', invitationId: 'x' }))).toBeNull();
    expect(parseManageForm(form({ intent: 'delete', userId: JOB }))).toBeNull();
  });
});

// AIV-P2-208: the "Sees" cell stays one line.
describe('the Sees column', () => {
  it.each([
    [{ role: 'owner', access: [] }, { all: true }],
    [{ role: 'admin', access: [] }, { all: true }],
    [{ role: 'recruiter', access: [] }, { all: true }],
    [
      { role: 'hiring_owner', access: ['QA Automation Engineer'] },
      { all: false, first: 'QA Automation Engineer', more: 0 },
    ],
    [
      { role: 'interviewer', access: ['QA Automation Engineer', 'VP of Product', 'Dune Logistics'] },
      { all: false, first: 'QA Automation Engineer', more: 2 },
    ],
    [
      { role: 'interviewer', access: [] },
      { all: false, first: null, more: 0 },
    ],
  ] as const)('%j shows %j', (row, cell) => {
    expect(sees({ ...row, access: [...row.access] })).toEqual(cell);
  });

  it('names a client possessively', () => {
    expect(possessive('Dune Logistics')).toBe("Dune Logistics'");
    expect(possessive('Falcon Pay')).toBe("Falcon Pay's");
  });
});

describe('acceptView', () => {
  const open = { state: 'open', email: 'faisal@example.com' } as const;
  it.each([
    ['no such invitation', null, null, 'invalid'],
    ['an expired one, signed in', { ...open, state: 'expired' }, 'faisal@example.com', 'invalid'],
    ['a revoked one', { ...open, state: 'revoked' }, null, 'invalid'],
    ['an accepted one', { ...open, state: 'accepted' }, null, 'invalid'],
    ['an open one, signed out', open, null, 'signIn'],
    ['an open one, signed in as someone else', open, 'huda@example.com', 'otherEmail'],
    ['an open one, signed in as the invitee in any case', open, 'Faisal@Example.com', 'join'],
  ] as const)('%s: %s', (_label, invitation, email, view) => {
    expect(acceptView(invitation, email)).toBe(view);
  });
});

// AIV-P2-208, "The team list": 8 members and 2 invitations, and what each filter shows.
const row = (id: string, role: MemberRow['role'], kind: MemberRow['kind'] = 'member') =>
  ({ id, role, kind }) as MemberRow;

describe('the team list filters', () => {
  const rows = [
    row('ayesha', 'owner'),
    row('yara', 'admin'),
    row('olivia', 'recruiter'),
    row('karim', 'recruiter'),
    row('maya', 'hiring_owner'),
    row('jonas', 'hiring_owner'),
    row('dana', 'interviewer'),
    row('bilal', 'interviewer'),
    row('hana', 'recruiter', 'invitation'),
    row('sofia', 'interviewer', 'invitation'),
  ];
  const ids = (filter: (typeof TEAM_FILTERS)[number]) => inTeamFilter(rows, filter).map((r) => r.id);

  it('"All" holds the 10 rows, and each filter only its own people', () => {
    expect(ids('all')).toHaveLength(10);
    expect(ids('admins')).toEqual(['ayesha', 'yara']);
    expect(ids('recruiters')).toEqual(['olivia', 'karim']);
    expect(ids('hiring_owners')).toEqual(['maya', 'jonas']);
    expect(ids('interviewers')).toEqual(['dana', 'bilal']);
  });

  it('an invitation shows under "All" and "Invited" only', () => {
    expect(ids('invited')).toEqual(['hana', 'sofia']);
  });
});

// AIV-P2-208, "The roles page shows what the code allows": the table is read from the module's own permission map.
describe('the roles table, generated from the permission map', () => {
  const table = roleTable(PERMISSIONS, JOB_SCOPED_ROLES);
  const marked = (id: (typeof ROLE_ROWS)[number]['id'], mark = 'yes') =>
    Object.entries(table.find((r) => r.id === id)?.marks ?? {})
      .filter(([, m]) => m === mark)
      .map(([role]) => role);

  it('has the artboard’s twelve rows in its three groups', () => {
    expect(table.map((r) => r.id)).toEqual(ROLE_ROWS.map((r) => r.id));
    expect([...new Set(table.map((r) => r.group))]).toEqual(['jobs', 'candidates', 'workspace']);
  });

  // SAFETY: mutation check: roleTable answered 'yes' for every role -> these two tests failed
  it('"Approve the scoring guide" is marked for Owner, Admin, Recruiter and Hiring owner', () => {
    expect(marked('approveGuide')).toEqual(['owner', 'admin', 'recruiter', 'hiring_owner']);
  });

  it('"Plan and payments" is marked for Owner only', () => {
    expect(marked('plan')).toEqual(['owner']);
    expect(marked('handOver')).toEqual(['owner']);
  });

  it('follows the map, not the artboard: recruiters decide, a hiring owner does not', () => {
    expect(marked('decide')).toEqual(['owner', 'admin', 'recruiter']);
    expect(marked('people')).toEqual(['owner', 'admin']);
  });

  it('"See every job" is every role that is not job-scoped, and an interviewer sees their own candidates only', () => {
    expect(marked('everyJob')).toEqual(['owner', 'admin', 'recruiter']);
    expect(marked('seeScores')).toEqual(['owner', 'admin', 'recruiter', 'hiring_owner']);
    expect(marked('seeScores', 'own')).toEqual(['interviewer']);
    expect(marked('scorecard')).toHaveLength(5);
  });

  it('a change to the map changes the table', () => {
    const changed = {
      ...PERMISSIONS,
      'workspace.plan': { roles: ['owner', 'admin'] },
    } as unknown as typeof PERMISSIONS;
    expect(roleTable(changed, JOB_SCOPED_ROLES).find((r) => r.id === 'plan')?.marks.admin).toBe('yes');
  });
});
