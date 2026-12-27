import { describe, expect, it } from 'vitest';
import {
  AI_DAILY_TOKEN_BUDGET,
  assertCanChangeRole,
  pickActiveWorkspace,
  usageWindow,
  type Member,
  type MemberStatus,
  type Role,
} from './workspace.ts';

const W = '0190d4a2-0000-7000-8000-000000000001';
const member = (userId: string, role: Role, status: MemberStatus = 'active'): Member => ({
  userId,
  workspaceId: W,
  role,
  status,
  title: null,
});

describe('assertCanChangeRole', () => {
  // SAFETY: mutation check: removed the actor-is-admin check -> the recruiter, hiring_owner and interviewer cases failed
  it.each<[Role, string]>([
    ['owner', 'changed'],
    ['admin', 'changed'],
    ['recruiter', 'forbidden'],
    ['hiring_owner', 'forbidden'],
    ['interviewer', 'forbidden'],
  ])("a %s changing another member's role is %s", (role, result) => {
    const members = [
      member('boss', role === 'owner' ? 'admin' : 'owner'),
      member('actor', role),
      member('other', 'interviewer'),
    ];
    const attempt = () => assertCanChangeRole(members, 'actor', 'other', 'recruiter');
    if (result === 'changed') expect(attempt).not.toThrow();
    else expect(attempt).toThrow(expect.objectContaining({ code: 'forbidden' }));
  });

  it('an admin who is invited or removed is not an admin yet or any more', () => {
    for (const status of ['invited', 'removed'] as const) {
      const members = [member('boss', 'admin'), member('actor', 'admin', status), member('other', 'recruiter')];
      expect(() => assertCanChangeRole(members, 'actor', 'other', 'interviewer')).toThrow(
        expect.objectContaining({ code: 'forbidden' }),
      );
    }
  });

  // AIV-P2-206 (ADR-029 point 10): this replaces the last-admin rule. Removing a member asks the same question.
  // SAFETY: mutation check: removed the owner check from `managed` -> two of the owner-target rows failed (the owner demoting themselves is also oneself)
  it.each<[string, string, string, Role]>([
    ['an admin demoting the owner', 'yara', 'ayesha', 'admin'],
    ['an admin making the owner a recruiter (or removing them)', 'yara', 'ayesha', 'recruiter'],
    ['the owner demoting themselves', 'ayesha', 'ayesha', 'admin'],
    ['the owner making an admin a second owner', 'ayesha', 'yara', 'owner'],
    ['an admin making themselves the owner', 'yara', 'yara', 'owner'],
  ])('%s is forbidden', (_label, actor, target, role) => {
    const members = [member('ayesha', 'owner'), member('yara', 'admin'), member('other', 'recruiter')];
    expect(() => assertCanChangeRole(members, actor, target, role)).toThrow(
      expect.objectContaining({ code: 'forbidden' }),
    );
  });

  // A workspace made before the owner role has none (ADR-029 point 10, release 1): it keeps the rule it had.
  // SAFETY: mutation check: removed the last-admin check from assertCanChangeRole -> the two refused rows failed
  it.each<[string, Member[], string, Role, string | null]>([
    [
      'its only admin stepping down',
      [member('alex', 'admin'), member('rana', 'recruiter')],
      'alex',
      'recruiter',
      'last_admin',
    ],
    [
      'its only active admin stepping down, a removed admin beside them',
      [member('alex', 'admin'), member('gone', 'admin', 'removed')],
      'alex',
      'interviewer',
      'last_admin',
    ],
    ['an admin changing the other one', [member('alex', 'admin'), member('sam', 'admin')], 'sam', 'recruiter', null],
  ])('with no owner, %s: %s', (_label, members, target, role, code) => {
    const attempt = () => assertCanChangeRole(members, 'alex', target, role);
    if (code) expect(attempt).toThrow(expect.objectContaining({ code }));
    else expect(attempt).not.toThrow();
  });

  // SAFETY: mutation check: removed the refusal from assertMayManage -> both rows failed
  it.each(['recruiter', 'admin'] as const)('AIV-P2-212: nobody changes themselves, to %s or anything else', (role) => {
    const members = [member('ayesha', 'owner'), member('yara', 'admin')];
    expect(() => assertCanChangeRole(members, 'yara', 'yara', role)).toThrow(
      expect.objectContaining({ code: 'forbidden' }),
    );
  });

  it('the owner may make an admin something else, and a paused person is changed as an active one is', () => {
    const members = [member('ayesha', 'owner'), member('yara', 'admin'), member('olivia', 'recruiter', 'paused')];
    expect(() => assertCanChangeRole(members, 'ayesha', 'yara', 'interviewer')).not.toThrow();
    expect(() => assertCanChangeRole(members, 'yara', 'olivia', 'interviewer')).not.toThrow();
  });

  it('a removed or unknown member cannot be given a role', () => {
    const members = [member('alex', 'admin'), member('gone', 'recruiter', 'removed')];
    for (const target of ['gone', 'nobody'])
      expect(() => assertCanChangeRole(members, 'alex', target, 'admin')).toThrow(
        expect.objectContaining({ code: 'not_found' }),
      );
  });
});

describe('usageWindow (AIV-P2-038)', () => {
  it('lists the 7 UTC days ending today, newest first, across a month end, with 0 for a day with no use', () => {
    const window = usageWindow('2026-12-02', 7, [
      { day: '2026-12-02', tokens: 1_500 },
      { day: '2026-11-28', tokens: 40 },
      { day: '2026-11-25', tokens: 9 }, // outside the window
    ]);
    expect(window.map((d) => d.day)).toEqual([
      '2026-12-02',
      '2026-12-01',
      '2026-11-30',
      '2026-11-29',
      '2026-11-28',
      '2026-11-27',
      '2026-11-26',
    ]);
    expect(window.map((d) => d.tokens)).toEqual([1_500, 0, 0, 0, 40, 0, 0]);
  });
});

// AIV-P2-060: the active-workspace pointer follows membership.
describe('pickActiveWorkspace', () => {
  it('keeps the pointer while the user is a member there', () => {
    expect(pickActiveWorkspace('gulf', ['own', 'gulf'])).toBe('gulf');
  });

  it('moves a pointer to a workspace they left to their oldest membership, or none', () => {
    expect(pickActiveWorkspace('gulf', ['own', 'harbour'])).toBe('own');
    expect(pickActiveWorkspace(null, ['own'])).toBe('own');
    expect(pickActiveWorkspace('gulf', [])).toBeNull();
  });
});

// AIV-P1-165 section 7 "A pilot day's allowance covers a pilot day's work". The largest charged call of each task on
// the Azure dev environment (gpt-main, input plus output tokens, the 30 days to 28 Nov 2026; a rejected attempt
// reports no count, so every call is counted twice: the first attempt and its informed second one, both charged).
// Assessing is the scoring formula: no model call.
describe("Scenario: A pilot day's allowance covers a pilot day's work", () => {
  const LARGEST = { detectDomain: 795, draftCompetencies: 2_043, parseCv: 9_003, mapToCompetency: 6_067 };
  // shortcut: a Service Bus redelivery (up to 10, messaging.bicep) charges again and a per-workspace override can lower
  // the allowance; neither is counted here. Upgrade by checking the dev workspace's usage once the pilot runs.
  const ATTEMPTS = 2;
  const CVS = 30;
  const jobDraft = ATTEMPTS * (LARGEST.detectDomain + LARGEST.draftCompetencies);
  const cvsReadAndMapped = CVS * ATTEMPTS * (LARGEST.parseCv + LARGEST.mapToCompetency);
  const pilotDay = jobDraft + cvsReadAndMapped;

  it('the default daily allowance covers that day twice over, so no CV waits for tomorrow', () => {
    expect(AI_DAILY_TOKEN_BUDGET.default).toBeGreaterThanOrEqual(2 * pilotDay);
  });
});
