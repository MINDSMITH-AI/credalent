import { describe, expect, it } from 'vitest';
import {
  adminOnly,
  grantsCover,
  isAdmin,
  ownerGrantChange,
  PERMISSIONS,
  recruits,
  type Action,
} from './permissions.ts';
import { ROLES, type Role } from './workspace.ts';

const DUNE = 'client-dune';
const FALCON = 'client-falcon';
const jobGrant = (jobId: string) => [{ jobId, clientId: null }];
const clientGrant = (clientId: string) => [{ jobId: null, clientId }];

describe("grantsCover: a grant covers a job when it names that job or the job's client", () => {
  it.each([
    ['a job grant, on that job', jobGrant('J1'), { jobId: 'J1', clientId: DUNE }, true],
    ['a job grant, on another job of the same client', jobGrant('J1'), { jobId: 'J4', clientId: DUNE }, false],
    ['a client grant, on a job of that client', clientGrant(DUNE), { jobId: 'J3', clientId: DUNE }, true],
    ["a client grant, on another client's job", clientGrant(DUNE), { jobId: 'J2', clientId: FALCON }, false],
    ['a client grant, on a team job (no client)', clientGrant(DUNE), { jobId: 'J5', clientId: null }, false],
    ['a client grant, on a job whose client is not given', clientGrant(DUNE), { jobId: 'J5' }, false],
    ['no grants', [], { jobId: 'J1', clientId: DUNE }, false],
  ])('%s: covered = %s', (_label, grants, resource, covered) => {
    expect(grantsCover(grants, resource)).toBe(covered);
  });
});

describe('ownerGrantChange: the grant change when the hiring owner changes (AIV-P1-056)', () => {
  it.each([
    ['first owner', null, 'faisal', { grant: 'faisal', revoke: null }],
    ['owner changes', 'faisal', 'huda', { grant: 'huda', revoke: 'faisal' }],
    ['owner removed', 'faisal', null, { grant: null, revoke: 'faisal' }],
    ['same owner saved again', 'faisal', 'faisal', { grant: null, revoke: null }],
    ['no owner either way', null, null, { grant: null, revoke: null }],
  ])('%s', (_label, previous, next, change) => {
    expect(ownerGrantChange(previous, next)).toEqual(change);
  });
});

// AIV-P1-396: the actions only admins may take, which also need a second factor in the session.
describe('adminOnly', () => {
  it.each([
    ['workspace.settings', true],
    ['member.invite', true],
    ['job.create', false],
    ['candidate.view', false],
    // SAFETY: mutation check: adminOnly back to `role === 'admin'` -> these three rows and the two above failed (no
    // action is admin-only once the owner holds it, so none would ask for a second factor)
    ['workspace.plan', true],
    ['owner.hand_over', true],
    ['owner.hand_over_answer', true],
  ] as const)('%s: %s', (action, expected) => expect(adminOnly(action)).toBe(expected));
});

const actions = Object.keys(PERMISSIONS) as Action[];
const rolesOf = (action: Action) => PERMISSIONS[action].roles as readonly Role[];

// AIV-P2-206 (ADR-029 point 9): the owner can do everything an admin can, and three things are the owner's alone.
describe('the owner in the permission matrix', () => {
  // SAFETY: mutation check: took 'owner' out of 'job.create' -> this test failed
  it('holds every action an admin holds', () => {
    expect(actions.filter((a) => rolesOf(a).includes('admin') && !rolesOf(a).includes('owner'))).toEqual([]);
  });

  it('alone opens the plan and asks for a hand-over; an admin may only answer one', () => {
    expect(actions.filter((a) => rolesOf(a).includes('owner') && !rolesOf(a).includes('admin'))).toEqual([
      'workspace.plan',
      'owner.hand_over',
    ]);
    expect(rolesOf('owner.hand_over_answer')).toEqual(['owner', 'admin']);
  });

  it('ADR-029 point 9: recruiters still approve scoring guides and record decisions', () => {
    expect(rolesOf('rubric.approve')).toContain('recruiter');
    expect(rolesOf('decision.record')).toContain('recruiter');
  });

  it('isAdmin is the owner and admins; recruits (who uses a place) adds recruiters', () => {
    expect(ROLES.filter(isAdmin)).toEqual(['owner', 'admin']);
    expect(ROLES.filter(recruits)).toEqual(['owner', 'admin', 'recruiter']);
  });
});
