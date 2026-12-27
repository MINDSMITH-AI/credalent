import { describe, expect, it } from 'vitest';
import { grantReach, groupName, mayHold, reachCovers, recruiterReach, WORK_KINDS, type Reach } from './groups.ts';
import type { Role } from './workspace.ts';

describe('recruiterReach', () => {
  it('is null for a recruiter in no group, whatever choices exist', () => {
    expect(recruiterReach([], [{ jobId: 'j1', choice: 'hidden' }])).toBeNull();
  });

  it('joins the groups and puts each choice where it belongs', () => {
    const reach = recruiterReach(
      [
        { clientIds: ['c1'], jobIds: ['j1'] },
        { clientIds: ['c1', 'c2'], jobIds: [] },
      ],
      [
        { jobId: 'j2', choice: 'work' },
        { jobId: 'j3', choice: 'look' },
        { jobId: 'j1', choice: 'hidden' },
      ],
    );
    expect(reach).toEqual({
      jobIds: ['j1', 'j2', 'j3'],
      clientIds: ['c1', 'c2'],
      hiddenJobIds: ['j1'],
      lookJobIds: ['j3'],
    });
  });
});

describe('reachCovers', () => {
  const reach = { jobIds: ['j1'], clientIds: ['c1'], hiddenJobIds: ['j1', 'j5'], lookJobIds: [] };
  it('covers a named job or a client match, and nothing else', () => {
    const open = { ...reach, hiddenJobIds: [] };
    expect(reachCovers(open, { jobId: 'j1' })).toBe(true);
    expect(reachCovers(open, { jobId: 'j2', clientId: 'c1' })).toBe(true);
    expect(reachCovers(open, { jobId: 'j2', clientId: 'c9' })).toBe(false);
    expect(reachCovers(open, { jobId: 'j2', clientId: null })).toBe(false);
  });
  it('"Not on it" wins over the group and over a client match', () => {
    expect(reachCovers(reach, { jobId: 'j1' })).toBe(false);
    expect(reachCovers(reach, { jobId: 'j5', clientId: 'c1' })).toBe(false);
  });
  it('reads grants as a reach with nothing hidden', () => {
    const grants = grantReach([
      { jobId: 'j1', clientId: null },
      { jobId: null, clientId: 'c1' },
    ]);
    expect(grants).toEqual({ jobIds: ['j1'], clientIds: ['c1'], hiddenJobIds: [], lookJobIds: [] });
  });
});

// AIV-P2-213: who may be given each kind of a leaving person's work.
describe('mayHold', () => {
  const JOB = { jobId: 'j1', clientId: null };
  const none: Reach = { jobIds: [], clientIds: [], hiddenJobIds: [], lookJobIds: [] };
  const holds = (role: Role, reach: Reach | null) => WORK_KINDS.filter((kind) => mayHold(kind, role, reach, JOB));

  // SAFETY: mutation check: let any role hold a job (`if (kind === 'job') return true`) -> the recruiter and
  // interviewer rows failed
  it.each<[string, Role, Reach | null, string[]]>([
    ['the owner', 'owner', null, ['job', 'interview', 'evidence_request', 'support_request']],
    ['an admin', 'admin', null, ['job', 'interview', 'evidence_request', 'support_request']],
    ['a recruiter in no group', 'recruiter', null, ['interview', 'evidence_request', 'support_request']],
    [
      'a recruiter whose group holds the job',
      'recruiter',
      { ...none, jobIds: ['j1'] },
      ['interview', 'evidence_request', 'support_request'],
    ],
    ['a recruiter whose group does not', 'recruiter', { ...none, jobIds: ['j2'] }, ['support_request']],
    [
      'a recruiter who only looks at it',
      'recruiter',
      { ...none, jobIds: ['j1'], lookJobIds: ['j1'] },
      ['support_request'],
    ],
    ['a hiring owner, granted it or not', 'hiring_owner', none, ['job', 'interview', 'support_request']],
    ['an interviewer, granted it or not', 'interviewer', none, ['interview', 'support_request']],
  ])('%s', (_name, role, reach, kinds) => {
    expect(holds(role, reach)).toEqual(kinds);
  });
});

it('a group name is trimmed and 1 to 80 characters', () => {
  expect(groupName('  Falcon Pay desk ')).toBe('Falcon Pay desk');
  expect(groupName('   ')).toBeNull();
  expect(groupName('x'.repeat(81))).toBeNull();
});
