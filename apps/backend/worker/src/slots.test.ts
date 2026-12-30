import { readFileSync } from 'node:fs';
import * as assessment from '@credalent/assessment/composition';
import * as billing from '@credalent/billing/composition';
import { DecisionsRecordedV1 } from '@credalent/decisions';
import * as decisions from '@credalent/decisions/composition';
import type { Handler } from '@credalent/db/consumer';
import * as evidence from '@credalent/evidence/composition';
import * as insights from '@credalent/insights/composition';
import * as intake from '@credalent/intake/composition';
import * as interviews from '@credalent/interviews/composition';
import * as jobs from '@credalent/jobs/composition';
import * as notifications from '@credalent/notifications/composition';
import * as workspaces from '@credalent/workspaces/composition';
import { expect, it } from 'vitest';
import * as erasure from './erasure.ts';

// AIV-P1-552: a handler that calls a model, GitHub, a page or Blob storage while it holds its transaction takes one of
// the worker's slots first. Every handler main.ts registers is built here with stand-in ports (nothing runs) and is on
// one of the lists below, so a new one fails this test until someone decides which.
const testKey = Buffer.alloc(32).toString('base64');
const config = new Proxy(
  // The Outlook sync derives its webhook secret and reads the app's origin as it is built.
  { encryptionKey: testKey, origin: 'https://app.credalent.example', settings: { encryptionKey: testKey } },
  { get: (known, key) => Reflect.get(known, key) ?? { endpoint: 'https://documents.credalent.example' } },
) as never;
// Two factories name their handler by the event they are given (a decision recorded, or a held one changed), and main.ts
// calls each once per event: every factory is built with both, and a name that does not change is listed once.
const recorded = new Proxy(config as object, {
  get: (known, key) => (key === 'event' ? DecisionsRecordedV1 : Reflect.get(known, key)),
}) as never;
const compositions: Record<string, unknown> = {
  ...assessment,
  ...billing,
  ...decisions,
  ...evidence,
  ...insights,
  ...intake,
  ...interviews,
  ...jobs,
  ...notifications,
  ...workspaces,
  ...erasure,
};
const registered = new Set(
  readFileSync(new URL('./main.ts', import.meta.url), 'utf8').match(/\bcreate\w*Handlers?(?=\()/g),
);
const handlers = [...registered].flatMap((name) =>
  [config, recorded].flatMap((c) => (compositions[name] as (c: never) => Handler<unknown> | Handler<unknown>[])(c)),
);
const consumers = (of: (h: Handler<unknown>) => unknown) =>
  [...new Set(handlers.filter(of).map((h) => h.consumer))].toSorted();

// One converted to make its calls between `steps` (AIV-P1-422) moves to the last list.
// SAFETY: mutation check: removed `holdsWhileCalling` from evidence.link.read -> this test failed
it('these call outside while they hold a connection, so they take a slot first', () => {
  expect(consumers((h) => h.holdsWhileCalling)).toEqual([
    'assessment.application-released',
    'assessment.contradiction-resolved',
    'assessment.evidence-mapped',
    'assessment.evidence-recorded',
    'assessment.first-pass-line',
    'assessment.job-reopened',
    'assessment.rubric-approved',
    'decisions.pack.summarise',
    'decisions.pack.summarise-added',
    'evidence.document.read',
    'evidence.file_clean.documents',
    'evidence.github.profile-expand',
    'evidence.link.read',
    'evidence.repository.refresh-stale',
    'intake.sheet-import',
    'interviews.guide.generate',
    'interviews.summary.analyse',
    'jobs.catalogue.eval',
  ]);
});

// SAFETY: mutation check: added an unmarked handler to createFollowUpHandlers, then a new factory to main.ts -> this failed
it('these hold their transaction throughout and call nothing outside it but Service Bus', () => {
  expect(consumers((h) => h.handle && !h.holdsWhileCalling)).toEqual([
    'assessment.mapping-failed',
    'billing.meter.evidence-checks',
    'evidence.application.received',
    'evidence.application.released-reads',
    'evidence.code-reading.job-reopened',
    'evidence.code-reading.recorded',
    'evidence.code-reading.turned-on',
    'evidence.file_rejected',
    'evidence.follow-up.due',
    'evidence.follow-up.sent',
    'evidence.mapping.job-reopened',
    'evidence.mapping.recorded',
    'evidence.mapping.released',
    'evidence.mapping.rubric-approved',
    'evidence.request.answered',
    'evidence.request.not-delivered',
    'insights.hire.completed',
    'insights.interview.completed',
    'insights.interview.scheduled',
    'insights.pack.ready',
    'insights.shortlist.decision-changed',
    'insights.shortlist.decisions-recorded',
    'intake.channel.rejected',
    'intake.stage.decision-changed',
    'intake.stage.decisions-recorded',
    'interviews.times.not-delivered',
    'notifications.inbox.cv-arrived',
    'notifications.inbox.email-returned',
    'notifications.inbox.guide-approved',
    'notifications.inbox.guide-sent',
    'notifications.inbox.interview-booked',
    'notifications.inbox.proof-sent',
  ]);
});

it('these open short transactions and call outside between them', () => {
  expect(consumers((h) => h.run && !h.holdsWhileCalling)).toEqual([
    'candidates.erasure.assessment',
    'candidates.erasure.audit',
    'candidates.erasure.candidates',
    'candidates.erasure.decisions',
    'candidates.erasure.evidence',
    'candidates.erasure.files',
    'candidates.erasure.intake',
    'candidates.erasure.interviews',
    'candidates.erasure.notifications',
    'candidates.erasure.support',
    'candidates.erasure.workspaces',
    'evidence.code-reading',
    'evidence.cv.parse',
    'evidence.file_clean.cvs',
    'evidence.mapping',
    'evidence.repository.read',
    'evidence.search.index',
    'intake.outlook-sync',
    'interviews.teams.transcript',
    'notifications.send',
    // Calls nothing outside: its second transaction records why a person was not invited (AIV-P2-211).
    'workspaces.team-invitation',
  ]);
});
