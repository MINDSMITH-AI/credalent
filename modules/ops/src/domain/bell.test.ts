import { describe, expect, it } from 'vitest';
import {
  approvalItems,
  type BellEntry,
  type BellSupport,
  type BellWorkspace,
  emailNow,
  entryItems,
  evaluationItems,
  needsKindsFor,
  newsActions,
  newsKindsFor,
  secondOkItems,
  skillItems,
  summaryDay,
  supportItems,
  trialItems,
} from './bell.ts';
import { OPERATOR_ROLES, type OperatorRole } from './permissions.ts';

// AIV-P2-230, AIV-P2-231: who is told what, and when it is emailed. Synthetic ids.
const ME = 'me';
const NOW = new Date('2027-01-05T08:00:00Z'); // Tuesday, 12:00 in Dubai
const minutes = (n: number) => new Date(NOW.getTime() - n * 60_000);
const days = (n: number) => minutes(n * 24 * 60);

describe('What each role is told of', () => {
  const NEWS = ['subscription', 'plus', 'trial', 'master_data', 'evaluation', 'team', 'support_access'];
  const table: Record<OperatorRole, [needs: string[], news: string[]]> = {
    owner: [['approval', 'second_ok', 'support', 'listing', 'skills'], NEWS],
    admin: [
      ['approval', 'second_ok', 'support', 'listing'],
      ['master_data', 'evaluation', 'team'],
    ],
    sales: [[], []],
    marketing: [['second_ok'], []],
    support: [['support'], ['support_access']],
    quality: [
      ['second_ok', 'skills'],
      ['master_data', 'evaluation'],
    ],
    view_only: [[], ['master_data', 'evaluation']],
  };
  it.each(OPERATOR_ROLES)('%s', (role) => {
    expect([needsKindsFor(role), newsKindsFor(role, true)]).toEqual(table[role]);
  });

  it('leaves out subscriptions, Plus and trials while the billing screens are hidden', () => {
    expect(newsKindsFor('owner', false)).toEqual(['master_data', 'evaluation', 'team', 'support_access']);
  });
});

const asked = (
  askedBy: string,
  action: 'workspaces.suspend' | 'master_data.publish' | 'news.send_many' = 'workspaces.suspend',
) => ({
  id: `${askedBy}-${action}`,
  action,
  askedBy,
  askedAt: NOW,
});

describe('A second person’s OK', () => {
  // SAFETY: mutation check: removed `askedBy !== userId` from secondOkItems -> this test failed
  it('is never asked of the person who asked, nor of a role that may not do the action', () => {
    const requests = [asked(ME), asked('theo'), asked('theo', 'master_data.publish')];
    const ids = (role: OperatorRole) => secondOkItems(requests, { userId: ME, role }).map((i) => i.id);
    expect(ids('owner')).toEqual(['theo-workspaces.suspend', 'theo-master_data.publish']);
    expect(ids('admin')).toEqual(['theo-workspaces.suspend']);
    expect(ids('quality')).toEqual(['theo-master_data.publish']);
  });

  // AIV-P2-226. SAFETY: mutation check: removed the `alsoNeeds` test from secondOkItems -> this test failed
  it('is not asked of a role without the rights the change itself needs: Marketing and an "act now" message', () => {
    const news = [
      { ...asked('theo', 'news.send_many'), id: 'plain' },
      { ...asked('theo', 'news.send_many'), id: 'act-now', alsoNeeds: ['news.act_now' as const] },
    ];
    const ids = (role: OperatorRole) => secondOkItems(news, { userId: ME, role }).map((i) => i.id);
    expect(ids('marketing')).toEqual(['plain']);
    expect(ids('admin')).toEqual(['plain', 'act-now']);
  });
});

const request = (fields: Partial<BellSupport>): BellSupport => ({
  requestId: 'r',
  workspaceId: 'w',
  fresh: false,
  assigneeUserId: 'someone',
  createdAt: minutes(300),
  dueAt: minutes(-60),
  firstAnsweredAt: null,
  nearDueAt: minutes(-5),
  ...fields,
});

const mine = (fields: Partial<BellSupport>, near = false) =>
  supportItems([request(fields)], { userId: ME, role: 'support' }, NOW, near).length;

describe('A support request', () => {
  it('needs me when it is new with nobody on it, mine, or past due without an answer, once however many are true', () => {
    expect(mine({})).toBe(0);
    expect(mine({ fresh: true })).toBe(0);
    expect(mine({ fresh: true, assigneeUserId: null })).toBe(1);
    expect(mine({ assigneeUserId: ME })).toBe(1);
    expect(mine({ dueAt: minutes(1) })).toBe(1);
    expect(mine({ dueAt: minutes(1), firstAnsweredAt: minutes(5) })).toBe(0);
    expect(mine({ fresh: true, assigneeUserId: null, dueAt: minutes(1) })).toBe(1);
  });

  it('is urgent from an hour before it is due, for everyone who answers support, until it is answered', () => {
    const urgent = (fields: Partial<BellSupport>) =>
      supportItems([request(fields)], { userId: ME, role: 'support' }, NOW, true).map((i) => i.urgentAt);
    expect(urgent({})).toEqual([]);
    expect(urgent({ nearDueAt: minutes(40) })).toEqual([minutes(40)]);
    expect(urgent({ nearDueAt: minutes(40), firstAnsweredAt: minutes(5) })).toEqual([]);
    expect(urgent({ assigneeUserId: ME })).toEqual([null]);
  });

  it('counts for nobody who has never signed in only because nobody has it', () => {
    expect(supportItems([request({ assigneeUserId: null })], { userId: null, role: 'owner' }, NOW)).toEqual([]);
  });
});

const workspace = (fields: Partial<BellWorkspace>): BellWorkspace => ({
  id: 'w',
  name: 'Demo Hiring Co',
  status: 'active',
  createdAt: days(40),
  trialEndsOn: null,
  ...fields,
});

const trial = (trialEndsOn: string, status = 'active') =>
  trialItems([workspace({ trialEndsOn, status })], NOW).map((i) => i.what);

/** What the bell says at `now` of a trial whose last day is 14 January, and from when. */
const saidAt = (now: string) =>
  trialItems([workspace({ trialEndsOn: '2027-01-14' })], new Date(now)).map((i) => [i.what, i.at.toISOString()]);

describe('Trials', () => {
  // SAFETY: mutation check: ended the trial at UTC midnight -> this test failed
  it('says a trial ended from Gulf midnight after its last day', () => {
    expect(saidAt('2027-01-14T19:59:00Z')).toEqual([['trial_ending', '2027-01-06T20:00:00.000Z']]);
    expect(saidAt('2027-01-14T20:00:00Z')).toEqual([['trial_ended', '2027-01-14T20:00:00.000Z']]);
  });

  it('are told of from 7 days before the last day until 30 days after they end', () => {
    expect(trial('2027-01-13')).toEqual([]);
    expect(trial('2027-01-12')).toEqual(['trial_ending']);
    expect(trial('2027-01-05')).toEqual(['trial_ending']);
    expect(trial('2027-01-04')).toEqual(['trial_ended']);
    expect(trial('2026-12-06')).toEqual(['trial_ended']);
    expect(trial('2026-12-05')).toEqual([]);
    expect(trial('2027-01-12', 'suspended')).toEqual([]);
  });
});

const entry = (action: string, fields: Partial<BellEntry> = {}): BellEntry => ({
  action,
  occurredAt: minutes(10),
  actorId: 'theo',
  subject: { type: 'operator', id: 'row' },
  before: null,
  after: null,
  ...fields,
});

const read = (entries: BellEntry[], role: OperatorRole = 'owner') =>
  entryItems(entries, newsKindsFor(role, true), { userId: ME, role }).map(({ what, workspaceId }) => [
    what,
    workspaceId,
  ]);

describe('News from the audit log', () => {
  // SAFETY: mutation check: removed `actorId === userId` from entryItems -> this test failed
  it('never tells a person what they did themselves', () => {
    expect(read([entry('catalogue.published', { actorId: ME }), entry('operator.removed')])).toEqual([
      ['removed', null],
    ]);
  });
  it('says one person joined once, whether they were invited or added', () => {
    expect(read([entry('operator.invitation_accepted', { actorId: 'new' }), entry('operator.added')])).toEqual([
      ['joined', null],
    ]);
    expect(read([entry('operator.added')])).toEqual([['joined', null]]);
  });
  it('tells of a change of role, not of a pause or an email switch', () => {
    expect(
      read([
        entry('operator.changed', { before: { operatorPaused: false }, after: { operatorPaused: true } }),
        entry('operator.changed', { before: { operatorEmails: true }, after: { operatorEmails: false } }),
        entry('operator.changed', {
          before: { operatorRole: 'support', operatorPaused: false },
          after: { operatorRole: 'admin', operatorPaused: false },
        }),
      ]),
    ).toEqual([['role_changed', null]]);
  });
  it('names the workspace by its subject, or by the id a subscription entry holds', () => {
    expect(
      read([
        entry('subscription.ended', { subject: { type: 'workspace', id: 'w1' } }),
        entry('subscription.created', {
          subject: { type: 'subscription', id: 's' },
          after: { workspaceId: 'w2', subscriptionTotalMinor: 4900 },
        }),
      ]),
    ).toEqual([
      ['subscription_ended', 'w1'],
      ['subscription_started', 'w2'],
    ]);
  });
  it('asks the log for nothing a role is not told of', () => {
    expect(newsActions(newsKindsFor('sales', true))).toEqual([]);
    expect(newsActions(newsKindsFor('support', true))).toEqual([
      'support_access.approved',
      'support_access.refused',
      'support_access.ended',
    ]);
    expect(read([entry('operator.removed'), entry('subscription.ended')], 'support')).toEqual([]);
  });
});

describe('One item for many', () => {
  it('groups the skills, and lists a finished quality check of the last 30 days only', () => {
    expect(skillItems({ count: 3, oldest: days(2) })).toMatchObject([{ count: 3 }]);
    expect(skillItems({ count: 0, oldest: null })).toEqual([]);
    expect(evaluationItems([{ finishedAt: null }, { finishedAt: days(31) }, { finishedAt: days(29) }], NOW)).toEqual([
      { kind: 'evaluation', what: 'evaluated', at: days(29), workspaceId: null },
    ]);
  });
  it('waits for approval only while it is pending', () => {
    expect(approvalItems([workspace({}), workspace({ id: 'p', status: 'pending_approval' })])).toMatchObject([
      { id: 'p' },
    ]);
  });
});

const emailed = (urgentAt: Date | null, seenAt: Date | null = null) => emailNow({ urgentAt }, seenAt, NOW);

describe('When an item is emailed by itself', () => {
  it('is after 30 minutes, unless the bell was opened since it came', () => {
    expect(emailed(minutes(29))).toBe(false);
    expect(emailed(minutes(30))).toBe(true);
    expect(emailed(minutes(30), minutes(31))).toBe(true);
    expect(emailed(minutes(30), minutes(30))).toBe(false);
    expect(emailed(minutes(30), minutes(10))).toBe(false);
  });
  it('is never for one that is not urgent, or that waited a week before the emails were turned on', () => {
    expect(emailed(null)).toBe(false);
    expect(emailed(days(7))).toBe(false);
  });
});

describe('The summary', () => {
  it.each([
    ['2027-01-04T05:00:00Z', '2027-01-04'], // Monday 09:00
    ['2027-01-08T05:14:59Z', '2027-01-08'], // Friday 09:14
    ['2027-01-04T04:59:59Z', null],
    ['2027-01-04T05:15:00Z', null],
    ['2027-01-09T05:00:00Z', null], // Saturday
    ['2027-01-10T05:00:00Z', null], // Sunday
  ])('at %s is for %s', (at, day) => expect(summaryDay(new Date(at))).toBe(day));
});
