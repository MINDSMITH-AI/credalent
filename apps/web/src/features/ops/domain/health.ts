// "System health" in the operator console (AIV-P5-023): service states, delivery rates and waiting work from counts
// alone. Pure: no React, no I/O (ADR-003). Never a recipient, subject, candidate or job.
import type { EmailCount, TemplateName } from '@credalent/notifications';

/** The window of the failure shares and the delivery table. */
export const HEALTH_DAYS = 7;
/** The window of the rate behind a time estimate. */
export const RECENT_MINUTES = 15;
/** Fewer finished attempts than this say nothing about a service or a rate: "Not yet available" (AGENTS.md 1.7). */
export const MIN_SAMPLE = 5;
/** A service is degraded above this share of failed attempts. */
export const FAILED_LIMIT = 0.1;
/** A sender, or all email, is degraded above this percent of bounces, as the table rounds it (the ticket). */
export const BOUNCE_LIMIT_PERCENT = 3;
/** An email due this long ago and still queued or sending is not going out: the worker is stopped or stuck. */
export const EMAIL_STUCK_MINUTES = 30;

type Attempts = { done: number; failed: number };
export type HealthWork = Attempts & { waiting: number; recent: number };

/** What server/operator.ts reads: one entry per workspace, plus Credalent's own mail and the readiness probe. */
export type HealthReads = {
  appReady: boolean;
  credalentEmails: EmailCount[];
  workspaces: {
    id: string;
    name: string;
    /** Suspended: its work, emails and reminders wait on purpose (AIV-P2-037), so they say nothing about a service. */
    paused: boolean;
    emails: EmailCount[];
    /** `deferred`: waiting for the next day's AI budget, so no estimate covers them. */
    cvs: HealthWork & { deferred: number };
    /** `waiting` counts source reads; `done` and `failed` count mappings, `reads` the finished source reads. */
    checks: HealthWork & { reads: Attempts };
    remindersToday: number;
  }[];
};

export type ServiceId = 'candidateSite' | 'recruiterApp' | 'cvReading' | 'evidenceChecks' | 'email' | 'payments';
export type ServiceState =
  | { kind: 'operational' }
  | { kind: 'down' }
  | { kind: 'unavailable' }
  | { kind: 'degraded'; reason: 'cvs' | 'checks' | 'emailsFailing' | 'emailsBouncing' }
  | { kind: 'degraded'; reason: 'senders' | 'emailsStuck'; count: number };

/** The state of work from what finished in the window: nothing, or too little, is never "Operational". */
// shortcut: "Down" is no success in 7 days, so old failures and nothing since still read Down, and a failure that later
// succeeded counts as a success (a mapping's failure row is deleted; a failed CV re-read leaves the CV parsed). Keep
// attempts with their own times when an operator is misled by either.
export function workState({ done, failed }: Attempts, reason: 'cvs' | 'checks'): ServiceState {
  const total = done + failed;
  if (total < MIN_SAMPLE) return { kind: 'unavailable' };
  if (done === 0) return { kind: 'down' };
  return failed / total > FAILED_LIMIT ? { kind: 'degraded', reason } : { kind: 'operational' };
}

/** Of two signals for one service, the worse; one with too little to say never outranks the other. */
// shortcut: so a small sample that all failed (under MIN_SAMPLE) sits behind a healthy second signal. Pool the two when
// an operator is misled by it.
function worse(a: ServiceState, b: ServiceState): ServiceState {
  const order = ['down', 'degraded', 'operational', 'unavailable'];
  return order.indexOf(b.kind) < order.indexOf(a.kind) ? b : a;
}

type Delivery = { delivered: number; bounced: number; failed: number; total: number };

/**
 * Queued, sending, cancelled and held rows are not finished deliveries. "Delivered" is sent with no failure or bounce
 * reported since: ACS's delivery reports only move a row away from `sent`.
 */
export function delivery(rows: readonly EmailCount[]): Delivery {
  const sum = (status: string) => rows.filter((r) => r.status === status).reduce((n, r) => n + r.count, 0);
  const [delivered, bounced, failed] = [sum('sent'), sum('bounced'), sum('failed')];
  return { delivered, bounced, failed, total: delivered + bounced + failed };
}

/** A share as a percent with one decimal: 989 of 1000 is 98.9. */
export const percent = (part: number, total: number) => Math.round((part / total) * 1000) / 10;

export type DeliveryRow = { key: string; delivered: number; bounced: number } & (
  { kind: 'template'; template: TemplateName } | { kind: 'sender'; workspace: string }
);

const row = (d: Delivery) => ({ delivered: percent(d.delivered, d.total), bounced: percent(d.bounced, d.total) });

function emailState(all: Delivery, senders: number, stuck: number): ServiceState {
  const enough = all.total >= MIN_SAMPLE;
  if (enough && all.delivered === 0) return { kind: 'down' };
  if (stuck > 0) return { kind: 'degraded', reason: 'emailsStuck', count: stuck };
  if (enough && all.failed / all.total > FAILED_LIMIT) return { kind: 'degraded', reason: 'emailsFailing' };
  if (senders > 0) return { kind: 'degraded', reason: 'senders', count: senders };
  if (!enough) return { kind: 'unavailable' };
  return percent(all.bounced, all.total) > BOUNCE_LIMIT_PERCENT
    ? { kind: 'degraded', reason: 'emailsBouncing' }
    : { kind: 'operational' };
}

export type Waiting = { count: number; minutes: number | null };

/** How long the waiting work takes at the recent rate; null when there is nothing to wait for or too little to tell. */
export const waitingFor = (waiting: number, recent: number): Waiting => ({
  count: waiting,
  minutes: waiting === 0 || recent < MIN_SAMPLE ? null : Math.ceil(waiting / (recent / RECENT_MINUTES)),
});

export type HealthView = {
  services: { id: ServiceId; state: ServiceState }[];
  emails: DeliveryRow[];
  /** Emails due `EMAIL_STUCK_MINUTES` ago and not gone, by template, most first. */
  stuck: { template: TemplateName; count: number }[];
  cvs: Waiting;
  cvsDeferred: number;
  checks: Waiting;
  remindersToday: number;
};

const sumOf = <T>(items: T[], pick: (item: T) => number) => items.reduce((n, item) => n + pick(item), 0);

export function healthView({ appReady, credalentEmails, workspaces }: HealthReads): HealthView {
  const running = workspaces.filter((w) => !w.paused);
  const total = (pick: (w: HealthReads['workspaces'][number]) => HealthWork): HealthWork => ({
    waiting: sumOf(running, (w) => pick(w).waiting),
    done: sumOf(running, (w) => pick(w).done),
    failed: sumOf(running, (w) => pick(w).failed),
    recent: sumOf(running, (w) => pick(w).recent),
  });
  const cvs = total((w) => w.cvs);
  const checks = total((w) => w.checks);
  const reads = {
    done: sumOf(running, (w) => w.checks.reads.done),
    failed: sumOf(running, (w) => w.checks.reads.failed),
  };
  const emails = [...credalentEmails, ...workspaces.flatMap((w) => w.emails)];
  const unsent = [...credalentEmails, ...running.flatMap((w) => w.emails)].filter((e) => e.stuck > 0);
  const stuck = [...Map.groupBy(unsent, (e) => e.template)]
    .map(([template, rows]) => ({ template: template as TemplateName, count: sumOf(rows, (e) => e.stuck) }))
    .toSorted((a, b) => b.count - a.count || a.template.localeCompare(b.template));

  const templates = [...Map.groupBy(emails, (e) => e.template)]
    .map(([template, rows]) => ({ template: template as TemplateName, sums: delivery(rows) }))
    .filter(({ sums }) => sums.total > 0)
    .toSorted((a, b) => b.sums.total - a.sums.total || a.template.localeCompare(b.template))
    .map(({ template, sums }): DeliveryRow => ({ key: template, kind: 'template', template, ...row(sums) }));
  const senders = workspaces.flatMap(({ id, name, emails: sent }): DeliveryRow[] => {
    const sums = delivery(sent);
    return sums.total >= MIN_SAMPLE && percent(sums.bounced, sums.total) > BOUNCE_LIMIT_PERCENT
      ? [{ key: id, kind: 'sender', workspace: name, ...row(sums) }]
      : [];
  });

  // The candidate site and the recruiter app are one deployment with one readiness probe (`/api/ready`).
  const web: ServiceState = { kind: appReady ? 'operational' : 'down' };
  return {
    services: [
      { id: 'candidateSite', state: web },
      { id: 'recruiterApp', state: web },
      { id: 'cvReading', state: workState(cvs, 'cvs') },
      { id: 'evidenceChecks', state: worse(workState(checks, 'checks'), workState(reads, 'checks')) },
      {
        id: 'email',
        state: emailState(
          delivery(emails),
          senders.length,
          sumOf(stuck, (s) => s.count),
        ),
      },
      // No count of attempted and failed payments is recorded yet, so there is no honest signal (AIV-P4-005).
      { id: 'payments', state: { kind: 'unavailable' } },
    ],
    emails: [...templates, ...senders],
    stuck,
    cvs: waitingFor(cvs.waiting, cvs.recent),
    cvsDeferred: sumOf(running, (w) => w.cvs.deferred),
    checks: waitingFor(checks.waiting, checks.recent),
    remindersToday: sumOf(running, (w) => w.remindersToday),
  };
}
