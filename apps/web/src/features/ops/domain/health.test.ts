import type { EmailCount } from '@credalent/notifications';
import { describe, expect, it } from 'vitest';
import { delivery, healthView, percent, waitingFor, workState, type HealthReads } from './health.ts';

// AIV-P5-023: status rules and rate rounding. Synthetic workspaces (personas.md).
const work = (done = 0, failed = 0, waiting = 0, recent = 0) => ({ waiting, done, failed, recent });
const sent = (template: string, delivered: number, bounced = 0, failed = 0) => [
  { template, status: 'sent' as const, count: delivered, stuck: 0 },
  { template, status: 'bounced' as const, count: bounced, stuck: 0 },
  { template, status: 'failed' as const, count: failed, stuck: 0 },
];
const stuck = [{ template: 'invoice', status: 'queued' as const, count: 1, stuck: 1 }];
const cvWork = (done = 0, failed = 0, waiting = 0, recent = 0, deferred = 0) => ({
  ...work(done, failed, waiting, recent),
  deferred,
});
const checkWork = (done = 0, failed = 0, waiting = 0, recent = 0, reads = { done: 0, failed: 0 }) => ({
  ...work(done, failed, waiting, recent),
  reads,
});
const workspace = (name: string, emails: EmailCount[] = sent('evidence-request', 100)) => ({
  id: name,
  name,
  paused: false,
  emails,
  cvs: cvWork(),
  checks: checkWork(),
  remindersToday: 0,
});
const view = (reads: Partial<HealthReads>) =>
  healthView({ appReady: true, credalentEmails: [], workspaces: [], ...reads });
const state = (reads: Partial<HealthReads>, id: string) => view(reads).services.find((s) => s.id === id)?.state;

const withChecks = (mapped: number, reads: { done: number; failed: number }) => ({
  workspaces: [{ ...workspace('Gulf Talent Partners'), checks: checkWork(mapped, 0, 0, 0, reads) }],
});

describe('rates', () => {
  it('rounds to one decimal', () => {
    expect([percent(989, 1000), percent(6, 1000), percent(2, 3)]).toEqual([98.9, 0.6, 66.7]);
  });

  it('counts only finished deliveries', () => {
    expect(
      delivery([
        ...sent('evidence-request', 3, 1, 1),
        { template: 'evidence-request', status: 'queued', count: 9, stuck: 0 },
        { template: 'evidence-request', status: 'held', count: 9, stuck: 0 },
        { template: 'evidence-request', status: 'cancelled', count: 9, stuck: 0 },
      ]),
    ).toEqual({ delivered: 3, bounced: 1, failed: 1, total: 5 });
  });
});

describe('Scenario: Email delivery by template', () => {
  it('reads 98.9% delivered and 0.6% bounced for 989 and 6 of 1,000', () => {
    expect(
      view({ workspaces: [workspace('Gulf Talent Partners', sent('evidence-request', 989, 6, 5))] }).emails,
    ).toEqual([
      { key: 'evidence-request', kind: 'template', template: 'evidence-request', delivered: 98.9, bounced: 0.6 },
    ]);
  });

  it("adds Credalent's own mail to the templates and never makes it a sender row", () => {
    const rows = view({ credalentEmails: sent('invoice', 1, 1) }).emails;
    expect(rows.map((r) => [r.kind, r.bounced])).toEqual([['template', 50]]);
  });
});

describe('Scenario: One workspace bouncing', () => {
  const reads = {
    workspaces: [
      workspace('Gulf Talent Partners', sent('evidence-request', 1000)),
      workspace('Example Retail Group', sent('evidence-request', 939, 61)),
    ],
  };

  it('says one sender and adds its row', () => {
    expect(state(reads, 'email')).toEqual({ kind: 'degraded', reason: 'senders', count: 1 });
    expect(view(reads).emails.at(-1)).toMatchObject({
      kind: 'sender',
      workspace: 'Example Retail Group',
      delivered: 93.9,
      bounced: 6.1,
    });
  });

  // 304 of 10,000 is 3.04%, which the table shows as 3.0%.
  it.each([
    [97, 3],
    [9696, 304],
  ])('a sender shown as 3.0%% (%i sent, %i bounced) is not listed', (delivered, bounced) => {
    const at = { workspaces: [workspace('Example Retail Group', sent('evidence-request', delivered, bounced))] };
    expect(state(at, 'email')).toEqual({ kind: 'operational' });
    expect(view(at).emails.some((r) => r.kind === 'sender')).toBe(false);
  });

  it('a sender needs 5 emails: 1 bounce of 1 raises nothing', () => {
    const at = { workspaces: [workspace('Example Retail Group', sent('evidence-request', 0, 1))] };
    expect(state(at, 'email')).toEqual({ kind: 'unavailable' });
    expect(view(at).emails.some((r) => r.kind === 'sender')).toBe(false);
  });

  it('never hides a total outage or failing email behind one bouncing sender', () => {
    const bouncing = workspace('Example Retail Group', sent('evidence-request', 0, 5));
    expect(state({ workspaces: [bouncing] }, 'email')).toEqual({ kind: 'down' });
    const failing = { workspaces: [bouncing], credalentEmails: sent('invoice', 5, 0, 5) };
    expect(state(failing, 'email')).toEqual({ kind: 'degraded', reason: 'emailsFailing' });
  });

  it('an email due and not gone degrades, even with nothing sent; a paused workspace’s waits on purpose', () => {
    expect(state({ credalentEmails: stuck }, 'email')).toEqual({ kind: 'degraded', reason: 'emailsStuck', count: 1 });
    // By template, across workspaces and Credalent's own mail (AIV-P2-242).
    const more = workspace('Gulf Talent Partners', [{ template: 'invoice', status: 'sending', count: 2, stuck: 2 }]);
    expect(view({ credalentEmails: stuck, workspaces: [more] }).stuck).toEqual([{ template: 'invoice', count: 3 }]);
    const paused = { ...workspace('Example Retail Group', stuck), paused: true };
    expect(state({ workspaces: [paused] }, 'email')).toEqual({ kind: 'unavailable' });
  });
});

describe('service states', () => {
  it.each([
    [work(), 'unavailable'],
    [work(4, 0), 'unavailable'],
    [work(0, 5), 'down'],
    [work(9, 1), 'operational'],
    [work(8, 2), 'degraded'],
  ] as const)('%o reads %s', (w, kind) => {
    expect(workState(w, 'cvs').kind).toBe(kind);
  });

  it('email: nothing sent is not available, all failed is down, many failed is degraded', () => {
    expect(state({}, 'email')).toEqual({ kind: 'unavailable' });
    expect(state({ credalentEmails: sent('invoice', 0, 0, 5) }, 'email')).toEqual({ kind: 'down' });
    expect(state({ credalentEmails: sent('invoice', 8, 0, 2) }, 'email')).toEqual({
      kind: 'degraded',
      reason: 'emailsFailing',
    });
    expect(state({ credalentEmails: sent('invoice', 9, 1) }, 'email')).toEqual({
      kind: 'degraded',
      reason: 'emailsBouncing',
    });
  });

  it('Evidence checks take the worse of mappings and source reads', () => {
    expect(state(withChecks(10, { done: 0, failed: 5 }), 'evidenceChecks')).toEqual({ kind: 'down' });
    expect(state(withChecks(10, { done: 8, failed: 2 }), 'evidenceChecks')).toEqual({
      kind: 'degraded',
      reason: 'checks',
    });
    expect(state(withChecks(10, { done: 0, failed: 0 }), 'evidenceChecks')).toEqual({ kind: 'operational' });
    expect(state(withChecks(0, { done: 9, failed: 0 }), 'evidenceChecks')).toEqual({ kind: 'operational' });
  });

  it('the two sites follow the readiness probe', () => {
    expect([state({}, 'candidateSite'), state({ appReady: false }, 'recruiterApp')]).toEqual([
      { kind: 'operational' },
      { kind: 'down' },
    ]);
  });

  it('Scenario: Not built yet: payments are not available, whatever else is', () => {
    expect(state({ workspaces: [workspace('Gulf Talent Partners')] }, 'payments')).toEqual({ kind: 'unavailable' });
  });
});

describe('Scenario: Background work', () => {
  it('estimates from the recent rate, and only from enough of it', () => {
    // 15 in 15 minutes is one a minute.
    expect(waitingFor(12, 15)).toEqual({ count: 12, minutes: 12 });
    expect(waitingFor(1, 100)).toEqual({ count: 1, minutes: 1 });
    expect(waitingFor(12, 4)).toEqual({ count: 12, minutes: null });
    expect(waitingFor(0, 100)).toEqual({ count: 0, minutes: null });
  });

  it('sums every workspace', () => {
    const one = { ...workspace('a'), cvs: cvWork(0, 0, 3, 5, 2), checks: checkWork(0, 0, 1), remindersToday: 2 };
    const two = { ...workspace('b'), cvs: cvWork(0, 0, 4, 10, 1), remindersToday: 1 };
    const paused = { ...one, id: 'c', paused: true };
    const all = view({ workspaces: [one, two, paused] });
    // CVs waiting for the AI budget are counted apart and never estimated; a paused workspace is left out.
    expect([all.cvs, all.cvsDeferred, all.checks.count, all.remindersToday]).toEqual([
      { count: 7, minutes: 7 },
      3,
      1,
      3,
    ]);
  });
});
