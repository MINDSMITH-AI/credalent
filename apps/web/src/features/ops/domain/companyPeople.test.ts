import { describe, expect, it } from 'vitest';
import {
  inPeopleFilter,
  PEOPLE_FILTERS,
  resendInvitationSchema,
  signInHelpSchema,
  type CompanyPersonRow,
} from './companyPeople.ts';

// AIV-P2-204: the filters of a company's people. Synthetic people (personas.md).
const member = (key: string, role: string): CompanyPersonRow => ({
  key,
  name: key,
  email: `${key}@example.com`,
  role,
  lastActiveAt: null,
  place: 'used',
  paused: false,
});
const rows: CompanyPersonRow[] = [
  member('ayesha', 'owner'),
  member('yara', 'admin'),
  member('olivia', 'recruiter'),
  member('maya', 'hiring_owner'),
  member('dana', 'interviewer'),
  // A workspace role added after this page was written.
  member('zed', 'auditor'),
  {
    ...member('sofia', 'interviewer'),
    name: null,
    place: 'not_yet',
    invited: { by: 'Yara R', at: new Date(0), expired: true },
  },
];
const keys = (filter: (typeof PEOPLE_FILTERS)[number]) => inPeopleFilter(rows, filter).map((row) => row.key);

describe('inPeopleFilter', () => {
  it('"Owner and admins" holds the Owner once a workspace has one, and the admins', () => {
    expect(keys('owner_admins')).toEqual(['ayesha', 'yara']);
    expect(inPeopleFilter([member('yara', 'admin')], 'owner_admins')).toHaveLength(1);
  });

  it('each group holds its members; an invitation shows under "All" and "Invited" only', () => {
    expect(keys('recruiters')).toEqual(['olivia']);
    expect(keys('hiring_owners')).toEqual(['maya']);
    expect(keys('interviewers')).toEqual(['dana']);
    expect(keys('invited')).toEqual(['sofia']);
  });

  it('a workspace role the page does not know is still listed under "All"', () => {
    expect(keys('all')).toHaveLength(rows.length);
    expect(keys('all')).toContain('zed');
  });
});

describe('the sends take opaque ids only', () => {
  const ID = '0190d4a2-0000-7000-8000-00000000c001';
  it('refuses an address, a name or an extra field in place of an id', () => {
    expect(signInHelpSchema.safeParse({ workspaceId: ID, userId: ID }).success).toBe(true);
    expect(signInHelpSchema.safeParse({ workspaceId: ID, userId: 'olivia@example.com' }).success).toBe(false);
    expect(signInHelpSchema.safeParse({ workspaceId: ID, userId: ID, email: 'x@example.com' }).success).toBe(false);
    expect(resendInvitationSchema.safeParse({ workspaceId: ID, invitationId: ID }).success).toBe(true);
    expect(resendInvitationSchema.safeParse({ workspaceId: 'meridian', invitationId: ID }).success).toBe(false);
  });
});
