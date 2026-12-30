import { isModelOutage } from '@credalent/db/consumer';
// Builds the interviews module for an app (ADR-002: only apps and test suites import this).
import {
  AiUnavailable,
  BudgetExceeded,
  ContentFiltered,
  detectUnusualContent,
  findingsWithoutHearsay,
  InvalidCitation,
  liveTaskVariantRequest,
  mapSummaryRequest,
  MissingIdentifiers,
  SchemaMismatch,
  SourceTooLong,
  UncitedOutput,
  variantRules,
  type AiClient,
  type Identifiers,
} from '@credalent/ai';
import { createHash, randomBytes } from 'node:crypto';
import type { AuditContract } from '@credalent/audit';
import type { Db, Tx } from '@credalent/db';
import type { Handler, Scheduler } from '@credalent/db/consumer';
import { enqueue, newEnvelope, type EventDefinition } from '@credalent/db/outbox';
import { withWorkspace } from '@credalent/db/with-workspace';
import { uuidv7 } from '@credalent/db/uuidv7';
import { assertJobOpen, type ApprovedRubricReads, type JobsContract } from '@credalent/jobs';
import { log } from '@credalent/observability';
import type { JobResource, WorkspacesContract } from '@credalent/workspaces';
import { eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { effectiveStatus, submittedEarly, type Interview } from './domain/interview.ts';
import { BUILT_IN_PLAN } from './domain/roundPlan.ts';
import { generateGuide, guideUseCases, type GuidePorts } from './application/guide.ts';
import { joinUseCases, linkUseCases } from './application/candidateLinks.ts';
import { consentUseCases } from './application/consent.ts';
import { liveTaskUseCases, taskLinkUseCases, type LiveTaskPorts, type TaskLinkPorts } from './application/liveTasks.ts';
import { handOverUseCases, type HandOverPorts } from './application/handOver.ts';
import { interviewUseCases, type Ports } from './application/interviews.ts';
import {
  offerUseCases,
  pickUseCases,
  recordNotDelivered,
  type NotDelivered,
  type OfferPorts,
} from './application/offers.ts';
import {
  analyseSummary,
  summaryUseCases,
  type AnalysisPorts,
  type DecisionPorts,
  type SummaryPorts,
} from './application/summary.ts';
import { remindOverdue, type ReminderPorts } from './application/reminders.ts';
import { submitUseCases, type SubmitPorts } from './application/submit.ts';
import { teamsUseCases, type TeamsPorts } from './application/teams.ts';
import { fetchTeamsTranscript, teamsTranscriptUseCases, type FetchPorts } from './application/teamsTranscripts.ts';
import { purgeTranscripts, transcriptUseCases } from './application/transcripts.ts';
import {
  InterviewCompletedV1,
  InterviewScheduledV1,
  MeetingSummarySubmittedV1,
  TeamsTranscriptRequestedV1,
  type InterviewJoin,
  type InterviewsContract,
  type PageTasks,
  type TaskLinks,
  type TeamsConnections,
  type TimePicks,
} from './contracts/index.ts';
import { wordingParts } from './domain/consent.ts';
import { consentStore } from './infrastructure/consentRepository.ts';
import { fetchStore } from './infrastructure/fetchRepository.ts';
import { guideStore } from './infrastructure/guideRepository.ts';
import { linkStore } from './infrastructure/linkRepository.ts';
import { liveTaskStore } from './infrastructure/liveTaskRepository.ts';
import { createMicrosoft, type MicrosoftSettings } from './infrastructure/microsoft.ts';
import { createMeetingTranscripts } from './infrastructure/microsoftApp.ts';
import { offerStore } from './infrastructure/offerRepository.ts';
import { interviewStore, reminderStore } from './infrastructure/repository.ts';
import { candidateLinks, inbox, liveTaskAttempt, outbox, timeOffers } from './infrastructure/schema.ts';

import type { WorkspaceContext } from '@credalent/workspaces';
import { summaryStore } from './infrastructure/summaryRepository.ts';
import { teamsStore } from './infrastructure/teamsRepository.ts';
import { createTeamsVault } from './infrastructure/teamsVault.ts';
import { transcriptStore } from './infrastructure/transcriptRepository.ts';

export { interviewsErasure as personErasure } from './infrastructure/erasure.ts';

// shortcut: the summary analysis shares the `assessment` queue, which every environment already has and consumes, so
// the pilot needs no infrastructure change; give interviews its own queue (infra/modules/messaging.bicep) with the
// first consumer of InterviewCompleted.v1 (AIV-P2-006).
export const SUMMARY_QUEUE = 'assessment';

const unusualSpans: SummaryPorts['unusualSpans'] = (text) => detectUnusualContent(text);

const notWired = async (): Promise<never> => {
  throw new Error('Meeting summaries, the score preview and the scorecard submit are not wired in this app');
};

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

// A live task's AI call that got no usable answer (AIV-P2-056): the helper or the variant says so, and nothing is stored.
const NO_ANSWER = [AiUnavailable, ContentFiltered, SchemaMismatch, InvalidCitation, UncitedOutput, MissingIdentifiers];
const noAnswer = (error: unknown, workspaceId: string, what: string) => {
  if (!NO_ANSWER.some((kind) => error instanceof kind)) throw error;
  // The error's name only: never the prompt, the task or the reply (AGENTS.md 1.2).
  log.warn({ 'workspace.id': workspaceId, 'error.type': (error as Error).name }, what);
};

/** "Make a variant for this candidate" through `ai` (AIV-P2-056): the competency and the task, identifiers replaced. */
const variantDrafter =
  (
    ai: Pick<AiClient, 'generateStructured'>,
    identifiersOf: (ctx: WorkspaceContext, candidateId: string) => Promise<Identifiers | undefined>,
  ): NonNullable<LiveTaskPorts['draftVariant']> =>
  async (ctx, candidateId, { competency, scenario }) => {
    const identifiers = await identifiersOf(ctx, candidateId);
    if (!identifiers) return null;
    try {
      const { variant } = await ai.generateStructured({
        ...liveTaskVariantRequest(competency, { id: 'task', kind: 'document', text: scenario }),
        workspaceId: ctx.workspaceId,
        identifiers,
      });
      return { scenario: variant.scenario, quote: variant.citations[0]?.quote ?? '' };
    } catch (error) {
      if (!(error instanceof BudgetExceeded)) noAnswer(error, ctx.workspaceId, 'live task variant not drafted');
      return null;
    }
  };

/** A link's token: 32 random bytes, URL-safe, and their SHA-256 hex, the only form stored. */
export const newToken = () => {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashToken(token) };
};

const publishInterviewScheduled = (now: () => Date) => (tx: Tx, interview: Interview) =>
  enqueue(tx, outbox, InterviewScheduledV1, {
    workspaceId: interview.workspaceId,
    payload: { interviewId: interview.id, applicationId: interview.applicationId },
    dedupeKey: `interview-scheduled:${interview.id}`,
    occurredAt: now(),
  });

const requestFetch =
  (now: () => Date): FetchPorts['requestFetch'] =>
  (tx, workspaceId, interviewId, key, at) =>
    enqueue(tx, outbox, TeamsTranscriptRequestedV1, {
      workspaceId,
      payload: { interviewId },
      dedupeKey: `teams-transcript:${interviewId}:${key}`,
      occurredAt: now(),
      notBefore: at,
    });

/** What an app may wire into `createInterviews`; a reader of the lists alone needs `applicationStages` only. */
type Wiring = DecisionPorts &
  Partial<
    Pick<SubmitPorts, 'suggestedQuestions'> &
      Pick<
        Ports,
        | 'interviewGaps'
        | 'auditMeetingLink'
        | 'auditPanel'
        | 'auditRescheduled'
        | 'auditScheduled'
        | 'cancelReminder'
        | 'cancelInvitation'
      > &
      Pick<OfferPorts, 'auditTimesOffered' | 'auditTimesWithdrawn' | 'applicationStages'> &
      Pick<HandOverPorts, 'auditHandedOver'> &
      Pick<LiveTaskPorts, 'ownCode'> & {
        /** "Make a variant for this candidate" (AIV-P2-056): the app's AI client and the candidate's identifiers. */
        variants: {
          ai: Pick<AiClient, 'generateStructured'>;
          identifiersOf(ctx: WorkspaceContext, candidateId: string): Promise<Identifiers | undefined>;
        };
      }
  >;

/** Whether all of the assessment's and evidence's ports are there: the scorecard submit and summaries need them. */
const decides = (wiring: Partial<Wiring> | undefined): wiring is Wiring =>
  !!(wiring?.latestAssessment && wiring.previewScoreChange && wiring.applyScoreChange && wiring.recordSummaryEvidence);

/**
 * `approvedRubric` is the jobs composition's `createApprovedRubricReads().approvedRubric`; `findApplication` is the intake
 * composition's `findApplication`. Both are unauthorised reads this module calls only for the job it then authorises.
 * Taken as functions, not modules, so intake can call this contract (AIV-P1-114) without a package cycle.
 * `now` is the injected clock (AGENTS.md 3.9); tests pass a fixed one. `decisions` are the assessment's and the
 * evidence contract's commands a meeting summary (AIV-P1-115) and a submitted scorecard (AIV-P2-006) end in, as
 * functions for the same reason; without them those commands throw. The submit also needs `suggestedQuestions`, the
 * questions its page shows; planning a round whose plan names no competencies needs `interviewGaps` (AIV-P2-095);
 * setting a meeting link needs `auditMeetingLink` (AIV-P1-197), and moving a booked interview `auditRescheduled`
 * (AIV-P1-310), offering times `auditTimesOffered` (AIV-P1-312) and listing the offers `applicationStages` (the intake
 * composition's).
 */
export function createInterviews(
  workspaces: Pick<WorkspacesContract, 'authorize' | 'getWorkspace' | 'whoMayInterview' | 'listJobInterviewers'>,
  jobs: Pick<JobsContract, 'getJob' | 'jobsFor' | 'holdOpen'>,
  approvedRubric: ApprovedRubricReads['approvedRubric'],
  findApplication: Ports['findApplication'],
  now: () => Date = () => new Date(),
  decisions?: Partial<Wiring>,
): InterviewsContract {
  const interviewers: OfferPorts['interviewers'] = async (ctx) => {
    // Read only by admins and recruiters (job_access.view), the roles createInterview has already authorised.
    return workspaces.whoMayInterview(ctx);
  };
  const ports: OfferPorts = {
    storeFor: interviewStore,
    offersFor: offerStore,
    publishInterviewScheduled: publishInterviewScheduled(now),
    authorize: (ctx, action, resource) => workspaces.authorize(ctx, action, resource),
    jobResource: async (ctx, jobId) => {
      const job = await jobs.getJob(ctx, jobId);
      return job && { jobId: job.id, clientId: job.clientId };
    },
    jobsFor: (ctx, action, jobIds) => jobs.jobsFor(ctx, action, jobIds),
    interviewers,
    ...(decisions?.applicationStages && { applicationStages: decisions.applicationStages }),
    async stages(ctx, interview) {
      const job = await jobs.getJob(ctx, interview.jobId);
      const application = await findApplication(ctx.tx, ctx.workspaceId, interview.applicationId);
      return job && { job: job.stage, application: application?.stage ?? null };
    },
    findApplication,
    approvedRubric,
    canInterview: async (ctx, userId, job) => (await interviewers(ctx))(userId, job),
    pendingGuest: async (ctx, invitationId, job) =>
      (await workspaces.listJobInterviewers(ctx, job)).guests.some((g) => g.id === invitationId),
    openGuestIds: async (ctx, job) => (await workspaces.listJobInterviewers(ctx, job)).guests.map((g) => g.id),
    jobIsOpen: async (ctx, jobId) => {
      const job = await jobs.getJob(ctx, jobId);
      return !!job && job.stage !== 'closed';
    },
    isSyntheticWorkspace: async (ctx) => (await workspaces.getWorkspace(ctx))?.synthetic === true,
    jobOpen: async (ctx, jobId) => assertJobOpen(await jobs.getJob(ctx, jobId)),
    holdOpen: (ctx, jobId) => jobs.holdOpen(ctx, jobId),
    ...(decisions?.interviewGaps && { interviewGaps: decisions.interviewGaps }),
    ...(decisions?.auditMeetingLink && { auditMeetingLink: decisions.auditMeetingLink }),
    ...(decisions?.auditPanel && { auditPanel: decisions.auditPanel }),
    ...(decisions?.auditRescheduled && { auditRescheduled: decisions.auditRescheduled }),
    ...(decisions?.auditScheduled && { auditScheduled: decisions.auditScheduled }),
    ...(decisions?.cancelReminder && { cancelReminder: decisions.cancelReminder }),
    ...(decisions?.cancelInvitation && { cancelInvitation: decisions.cancelInvitation }),
    ...(decisions?.auditTimesOffered && { auditTimesOffered: decisions.auditTimesOffered }),
    ...(decisions?.auditTimesWithdrawn && { auditTimesWithdrawn: decisions.auditTimesWithdrawn }),
    newToken,
    newId: () => uuidv7(),
    now,
  };
  const interviewReads = interviewUseCases(ports);
  return {
    ...interviewReads,
    ...offerUseCases(ports),
    ...handOverUseCases({
      ...ports,
      ...(decisions?.auditHandedOver && { auditHandedOver: decisions.auditHandedOver }),
    }),
    ...linkUseCases({ ...ports, linksFor: linkStore }),
    ...liveTaskUseCases({
      ...ports,
      tasksFor: liveTaskStore,
      guidesFor: guideStore,
      consentsFor: consentStore,
      linksFor: linkStore,
      rubric: approvedRubric,
      variantRules,
      ...(decisions?.variants && {
        draftVariant: variantDrafter(decisions.variants.ai, decisions.variants.identifiersOf),
      }),
      ...(decisions?.ownCode && { ownCode: decisions.ownCode }),
    }),
    ...consentUseCases({ ...ports, consentsFor: consentStore }),
    ...transcriptUseCases({ ...ports, transcriptsFor: transcriptStore }),
    ...guideUseCases({ ...ports, guidesFor: guideStore }, interviewReads),
    ...(decides(decisions) && decisions.suggestedQuestions
      ? submitUseCases({
          ...ports,
          ...decisions,
          suggestedQuestions: decisions.suggestedQuestions,
          rubric: approvedRubric,
          tasksFor: liveTaskStore,
          publishInterviewCompleted: (tx, interview) =>
            enqueue(tx, outbox, InterviewCompletedV1, {
              workspaceId: interview.workspaceId,
              payload: { interviewId: interview.id, applicationId: interview.applicationId },
              dedupeKey: `interview-completed:${interview.id}`,
              occurredAt: now(),
            }),
        })
      : { submitScorecard: notWired }),
    ...(decides(decisions)
      ? summaryUseCases({
          ...ports,
          ...decisions,
          summariesFor: summaryStore,
          transcriptsFor: transcriptStore,
          rubric: approvedRubric,
          unusualSpans,
          publishSubmitted: (tx, summary) =>
            enqueue(tx, outbox, MeetingSummarySubmittedV1, {
              workspaceId: summary.workspaceId,
              payload: { summaryId: summary.id, interviewId: summary.interviewId },
              dedupeKey: `meeting-summary:${summary.id}`,
              occurredAt: summary.createdAt,
            }),
        })
      : {
          previewScorecardRatings: notWired,
          submitMeetingSummary: notWired,
          submitTranscriptSummary: notWired,
          getMeetingSummary: notWired,
          fillScorecardFromSummary: notWired,
          declineSummaryProposals: notWired,
          proposalSubject: notWired,
        }),
  };
}

/**
 * A member's own Microsoft Teams (AIV-P1-198). `settings` undefined: the app has no Microsoft app registration yet, and
 * nothing can be connected or created. `minutes` is how long the event lasts.
 */
export function createTeamsConnections(config: {
  workspaces: Pick<WorkspacesContract, 'authorize' | 'getSettings' | 'allowTeamsTranscripts'>;
  interviews: Pick<InterviewsContract, 'checkSchedule' | 'getInterview'>;
  jobs: Pick<JobsContract, 'getJob'>;
  audit: Pick<AuditContract, 'record'>;
  settings: (MicrosoftSettings & { encryptionKey: string }) | undefined;
  subject: TeamsPorts['subject'];
  minutes: number;
  now?: () => Date;
}): TeamsConnections {
  const { workspaces, interviews, jobs, audit, settings } = config;
  const now = config.now ?? (() => new Date());
  const authorize: TeamsPorts['authorize'] = (ctx, action, resource) => workspaces.authorize(ctx, action, resource);
  const connections = teamsUseCases({
    authorize,
    checkSchedule: (ctx, at, slot) => interviews.checkSchedule(ctx, at, slot),
    getInterview: (ctx, id) => interviews.getInterview(ctx, id),
    jobTitle: async (ctx, jobId) => (await jobs.getJob(ctx, jobId))?.title ?? null,
    teamsFor: teamsStore,
    microsoft: settings && { api: createMicrosoft(settings), vault: createTeamsVault(settings.encryptionKey) },
    subject: config.subject,
    minutes: config.minutes,
    now,
    allowTranscripts: async (ctx, tenantId) => void (await workspaces.allowTeamsTranscripts(ctx, tenantId)),
    audit: async (ctx, action, userId, note) => {
      await audit.record(byUser(ctx), { action, subject: { type: 'member', id: userId }, ...(note && { note }) });
    },
  });
  const transcriptsOfCalls = teamsTranscriptUseCases({
    authorize,
    now,
    storeFor: interviewStore,
    fetchesFor: fetchStore,
    transcriptsFor: transcriptStore,
    async jobResource(ctx, jobId) {
      const job = await jobs.getJob(ctx, jobId);
      return job && { jobId: job.id, clientId: job.clientId };
    },
    allowedTenant: async (ctx) => (await workspaces.getSettings(ctx)).teamsTranscripts?.tenantId ?? null,
    requestFetch: requestFetch(now),
  });
  return { ...connections, ...transcriptsOfCalls };
}

/**
 * The worker's job `interviews.teams.transcript` (AIV-P2-100), on `SUMMARY_QUEUE`: after `TeamsTranscriptRequested.v1` it
 * asks Graph for the call's transcript between its transactions and stores it once, or a word that says why there is
 * none. `settings` undefined: the worker has no Microsoft app, and says it could not. A 429 sends the request again after
 * Graph's own wait. `teamsTenant` reads the workspaces composition's `settingsAsSystem`.
 */
export function createTeamsTranscriptHandler(config: {
  settings: { clientId: string; clientSecret: string } | undefined;
  teamsTenant: FetchPorts['allowedTenant'];
  now?: () => Date;
}): Handler<z.infer<typeof TeamsTranscriptRequestedV1.payload>> {
  const now = config.now ?? (() => new Date());
  const ports: FetchPorts = {
    storeFor: interviewStore,
    fetchesFor: fetchStore,
    transcriptsFor: transcriptStore,
    teamsFor: teamsStore,
    allowedTenant: config.teamsTenant,
    meetingTranscript: config.settings && createMeetingTranscripts(config.settings),
    requestFetch: requestFetch(now),
    newId: () => uuidv7(),
    now,
  };
  return {
    event: TeamsTranscriptRequestedV1,
    inbox,
    consumer: 'interviews.teams.transcript',
    run: (steps, { interviewId }, envelope, delivery) =>
      fetchTeamsTranscript(ports, steps, envelope.workspaceId, interviewId, delivery?.last ?? false),
  };
}

/**
 * The candidate's side of a time offer (AIV-P1-312) on the app's pool: the link's hash is looked up in a transaction
 * switched to aivera_public (SET LOCAL ROLE, undone at its end), which may read only the two columns grants.sql names;
 * the offer is then read, and the time booked, in that workspace's scoped transaction as aivera_app. The reads of the
 * job and the interviewer come from the app's composition root, as the system: `canInterview` is the workspaces
 * composition's `canInterviewAsSystem`, `findApplication` the intake composition's.
 */
export function createTimePicks(config: {
  db: Db;
  readJob: (
    tx: Tx,
    workspaceId: string,
    jobId: string,
  ) => Promise<{ title: string; stage: string; clientId: string | null } | null>;
  findApplication: Ports['findApplication'];
  canInterview: (tx: Tx, workspaceId: string, userId: string, job: JobResource) => Promise<boolean>;
  workspaceActive: (tx: Tx, workspaceId: string) => Promise<boolean>;
  timeZone: (tx: Tx, workspaceId: string) => Promise<string>;
  audit: Pick<AuditContract, 'record'>;
  now?: () => Date;
}): TimePicks {
  const { db, readJob, findApplication, canInterview, workspaceActive, audit, timeZone } = config;
  const now = config.now ?? (() => new Date());
  return pickUseCases({
    storeFor: interviewStore,
    offersFor: offerStore,
    publishInterviewScheduled: publishInterviewScheduled(now),
    canInterview: ({ tx, workspaceId }, userId, job) => canInterview(tx, workspaceId, userId, job),
    workspaceActive,
    timeZone,
    now,
    hash: hashToken,
    findWorkspace: (tokenHash) =>
      db.transaction(async (tx) => {
        await tx.execute(sql`set local role aivera_public`);
        // The policy shows aivera_public only the row with this hash (time_offers_public_read).
        await tx.execute(sql`select set_config('app.time_offer_token_hash', ${tokenHash}, true)`);
        const [found] = await tx
          .select({ workspaceId: timeOffers.workspaceId })
          .from(timeOffers)
          .where(eq(timeOffers.tokenHash, tokenHash));
        return found?.workspaceId ?? null;
      }),
    inWorkspace: (workspaceId, work) => withWorkspace(db, workspaceId, work),
    async readJob({ tx, workspaceId }, jobId) {
      const job = await readJob(tx, workspaceId, jobId);
      return job && { title: job.title, stage: job.stage, resource: { jobId, clientId: job.clientId } };
    },
    applicationStage: async ({ tx, workspaceId }, applicationId) =>
      (await findApplication(tx, workspaceId, applicationId))?.stage ?? null,
    auditPicked: ({ tx, workspaceId }, { interviewId, candidateId, at }) =>
      audit.record(
        { tx, workspaceId, actor: { type: 'candidate', id: candidateId } },
        {
          action: 'interview.time_picked',
          subject: { type: 'interview', id: interviewId },
          after: { scheduledAt: at.toISOString(), via: 'signed link' },
        },
      ),
  });
}

/**
 * The candidate's interview page (AIV-P1-199) on the app's pool, as `createTimePicks`: the link's hash is looked up as
 * aivera_public (only the two columns grants.sql names), then everything is read in that workspace's scoped transaction.
 * `readJob` is the jobs composition's `readJobAsSystem`.
 */
export function createInterviewJoin(config: {
  db: Db;
  readJob: (
    tx: Tx,
    workspaceId: string,
    jobId: string,
  ) => Promise<{ title: string; stage: string; clientId: string | null } | null>;
  workspaceActive: (tx: Tx, workspaceId: string) => Promise<boolean>;
  timeZone: (tx: Tx, workspaceId: string) => Promise<string>;
  audit: Pick<AuditContract, 'record'>;
  now?: () => Date;
}): InterviewJoin {
  const { db, readJob, workspaceActive, audit, timeZone } = config;
  return joinUseCases({
    storeFor: interviewStore,
    linksFor: linkStore,
    consentsFor: consentStore,
    newId: () => uuidv7(),
    now: config.now ?? (() => new Date()),
    hash: hashToken,
    workspaceActive,
    timeZone,
    findWorkspace: (tokenHash) =>
      db.transaction(async (tx) => {
        await tx.execute(sql`set local role aivera_public`);
        // The policy shows aivera_public only the row with this hash (candidate_links_public_read).
        await tx.execute(sql`select set_config('app.candidate_link_token_hash', ${tokenHash}, true)`);
        const [found] = await tx
          .select({ workspaceId: candidateLinks.workspaceId })
          .from(candidateLinks)
          .where(eq(candidateLinks.tokenHash, tokenHash));
        return found?.workspaceId ?? null;
      }),
    inWorkspace: (workspaceId, work) => withWorkspace(db, workspaceId, work),
    async readJob({ tx, workspaceId }, jobId) {
      const job = await readJob(tx, workspaceId, jobId);
      return job && { title: job.title, resource: { jobId, clientId: job.clientId } };
    },
    auditGuidelinesRead: ({ tx, workspaceId }, { interviewId, candidateId, version }) =>
      audit.record(
        { tx, workspaceId, actor: { type: 'candidate', id: candidateId } },
        {
          action: 'interview.guidelines_read',
          subject: { type: 'interview', id: interviewId },
          after: { ...wordingParts(version), via: 'signed link' },
        },
      ),
    // The answers stay in the row, never in this append-only copy: erasure can delete the row, and an extra-time request can stand in for health information.
    auditConsentRecorded: ({ tx, workspaceId }, { interviewId, candidateId, version }) =>
      audit.record(
        { tx, workspaceId, actor: { type: 'candidate', id: candidateId } },
        {
          action: 'interview.consent_recorded',
          subject: { type: 'interview', id: interviewId },
          after: { ...wordingParts(version), via: 'signed link' },
        },
      ),
  });
}

/**
 * The candidate's live task page (AIV-P2-055) on the app's pool, as `createInterviewJoin`: the link's hash is looked up as
 * aivera_public (only the two columns grants.sql names), then everything is read and written in that workspace's scoped
 * transaction. `readJob` is the jobs composition's `readJobAsSystem`.
 */
type TaskLinksConfig = {
  db: Db;
  readJob: (tx: Tx, workspaceId: string, jobId: string) => Promise<{ title: string } | null>;
  workspaceActive: (tx: Tx, workspaceId: string) => Promise<boolean>;
  /**
   * The AI helper on AI-allowed tasks (AIV-P2-056): the app's AI client, and the candidate's identifiers as the system
   * reads them (`readPersonAsSystem` of the candidates composition), replaced in every text sent. Without them the
   * helper reads "unavailable".
   */
  assistant?: {
    ai: Pick<AiClient, 'assistLiveTask'>;
    identifiersOf(tx: Tx, workspaceId: string, candidateId: string): Promise<Identifiers | undefined>;
  };
  now?: () => Date;
};

export const createTaskLinks = (config: TaskLinksConfig): TaskLinks => taskLinkUseCases(taskLinkPorts(config));

/**
 * The same task actions behind the candidate's interview page (AIV-P2-102): its link's hash is looked up as aivera_public
 * (as `createInterviewJoin`), and the task is the one the interviewer sent to the page. Adds `pollTask`.
 */
export const createPageTasks = (config: TaskLinksConfig): PageTasks => taskLinkUseCases(taskLinkPorts(config), 'page');

function taskLinkPorts(config: TaskLinksConfig): TaskLinkPorts {
  const { db, readJob, workspaceActive, assistant } = config;
  const assist: TaskLinkPorts['assist'] = async (workspaceId, request) => {
    if (!assistant) return 'unavailable';
    try {
      const { reply, usage } = await assistant.ai.assistLiveTask({ workspaceId, ...request });
      return { reply, ...usage };
    } catch (error) {
      if (error instanceof BudgetExceeded) return 'budget';
      noAnswer(error, workspaceId, 'live task assistant not answered');
      return 'unavailable';
    }
  };
  return {
    ...(assistant && {
      assist,
      identifiersOf: ({ tx, workspaceId }, candidateId) => assistant.identifiersOf(tx, workspaceId, candidateId),
    }),
    newId: () => uuidv7(),
    storeFor: interviewStore,
    tasksFor: liveTaskStore,
    now: config.now ?? (() => new Date()),
    hash: hashToken,
    workspaceActive,
    findWorkspace: (tokenHash) =>
      db.transaction(async (tx) => {
        await tx.execute(sql`set local role aivera_public`);
        // The policy shows aivera_public only the row with this hash (live_task_attempt_public_read).
        await tx.execute(sql`select set_config('app.live_task_token_hash', ${tokenHash}, true)`);
        const [found] = await tx
          .select({ workspaceId: liveTaskAttempt.workspaceId })
          .from(liveTaskAttempt)
          .where(eq(liveTaskAttempt.tokenHash, tokenHash));
        return found?.workspaceId ?? null;
      }),
    findPageWorkspace: (tokenHash) =>
      db.transaction(async (tx) => {
        await tx.execute(sql`set local role aivera_public`);
        // The policy shows aivera_public only the row with this hash (candidate_links_public_read).
        await tx.execute(sql`select set_config('app.candidate_link_token_hash', ${tokenHash}, true)`);
        const [found] = await tx
          .select({ workspaceId: candidateLinks.workspaceId })
          .from(candidateLinks)
          .where(eq(candidateLinks.tokenHash, tokenHash));
        return found?.workspaceId ?? null;
      }),
    linksFor: linkStore,
    inWorkspace: (workspaceId, work) => withWorkspace(db, workspaceId, work),
    readJobTitle: async ({ tx, workspaceId }, jobId) => (await readJob(tx, workspaceId, jobId))?.title ?? null,
  };
}

/**
 * The worker job `interviews.times.not-delivered` (AIV-P1-312), on the queue that carries EmailNotDelivered.v1 (the
 * notifications module's `event`, passed in by the worker): an email with interview times that never arrived marks its
 * offer, so the recruiter offers them another way. Logs ids only.
 */
export const createTimesNotDeliveredHandler = <P extends NotDelivered>(config: {
  event: EventDefinition<P>;
  now?: () => Date;
}): Handler<P> => ({
  event: config.event,
  inbox,
  consumer: 'interviews.times.not-delivered',
  async handle(tx, payload, { workspaceId }) {
    const at = (config.now ?? (() => new Date()))();
    if (await recordNotDelivered({ offersFor: offerStore }, { tx, workspaceId }, payload, at))
      log.info({ 'workspace.id': workspaceId }, 'interview times email not delivered');
  },
});

/**
 * The worker's job `interviews.guide.generate` (AIV-P2-003), on `SUMMARY_QUEUE`: after `InterviewScheduled.v1` it asks
 * the assessment's guide drafter (`createGuideDrafter` in `@credalent/assessment/composition`, wired by the worker) for
 * the interview's guide and stores it once, in the envelope's workspace transaction, once per message id
 * (`interviews.inbox`). `audit` records a ready guide as the system.
 */
export function createGuideHandlers(config: {
  draftGuide: GuidePorts['draftGuide'];
  audit: Pick<AuditContract, 'record'>;
  now?: () => Date;
}): Handler<unknown>[] {
  const ports: GuidePorts = {
    storeFor: interviewStore,
    guidesFor: guideStore,
    draftGuide: config.draftGuide,
    now: config.now ?? (() => new Date()),
    auditGuide: (tx, workspaceId, { interviewId, round, gaps, note }) =>
      config.audit.record(
        { tx, workspaceId, actor: { type: 'system' } },
        {
          action: 'interview.guide_generated',
          subject: { type: 'interview', id: interviewId },
          note,
          after: { round, gaps },
        },
      ),
  };
  return [
    {
      event: InterviewScheduledV1,
      inbox,
      consumer: 'interviews.guide.generate',
      holdsWhileCalling: true,
      handle: (tx, { interviewId }, envelope, delivery) =>
        generateGuide(ports, tx, envelope.workspaceId, interviewId, delivery?.last === false),
    } satisfies Handler<{ interviewId: string; applicationId: string }>,
  ];
}

// The answers a redelivery cannot change, and a model that stayed unavailable through the client's own retries: the
// summary is marked "could not be analysed" and the person rates on the scorecard, or pastes it again.
const REJECTED = [SchemaMismatch, InvalidCitation, UncitedOutput, AiUnavailable, MissingIdentifiers, SourceTooLong];

/**
 * The worker's job `interviews.summary.analyse` (AIV-P1-115), on `SUMMARY_QUEUE`: after `MeetingSummarySubmitted.v1`
 * it asks `interviews.mapSummary` through `ai` and stores one proposal per competency the interview tests, in the
 * envelope's workspace transaction, once per message id (`interviews.inbox`). It proposes only. `ai` undefined (no
 * model configured) marks the summary "could not be analysed". A spent daily AI budget marks it waiting and schedules
 * the same message for 00:05 UTC the next day (AIV-P1-089).
 */
export function createSummaryHandlers(config: {
  ai: Pick<AiClient, 'generateStructured'> | undefined;
  approvedRubric: ApprovedRubricReads['approvedRubric'];
  identifiersOf: AnalysisPorts['identifiersOf'];
  memberName: AnalysisPorts['memberName'];
  scheduler: Scheduler;
  now?: () => Date;
}): Handler<unknown>[] {
  const now = config.now ?? (() => new Date());
  /** `retryOutage`: a model outage is thrown, for the consumer to try later (AIV-P1-424), rather than stored. */
  const portsFor = (retryOutage: boolean): AnalysisPorts => ({
    storeFor: interviewStore,
    summariesFor: summaryStore,
    transcriptsFor: transcriptStore,
    rubric: config.approvedRubric,
    unusualSpans,
    identifiersOf: config.identifiersOf,
    memberName: config.memberName,
    now,
    async mapSummary({ workspaceId, summaryId, competencies, text, transcript, identifiers }) {
      if (!config.ai) return 'failed';
      const request = mapSummaryRequest(competencies, [{ id: 'summary', kind: 'interview', text }], transcript);
      try {
        const { answer, dropped } = findingsWithoutHearsay(
          await config.ai.generateStructured({ ...request, workspaceId, identifiers }),
          text,
        );
        // The count, the task, its prompt and the summary's id only: never a quote, a reason or a name (AGENTS.md 1.2).
        if (dropped)
          log.warn(
            {
              'workspace.id': workspaceId,
              'interviews.summary_id': summaryId,
              'credalent.ai.task': 'interviews.mapSummary',
              'credalent.ai.template_version': request.promptVersion,
              'credalent.ai.hearsay_dropped': dropped,
            },
            'meeting summary hearsay finding dropped',
          );
        return { promptVersion: request.promptVersion, answer };
      } catch (error) {
        if (error instanceof BudgetExceeded) return 'budget_exceeded';
        const refused = error instanceof ContentFiltered;
        if ((retryOutage && isModelOutage(error)) || (!refused && !REJECTED.some((kind) => error instanceof kind)))
          throw error;
        // The error's name only: never the summary, the prompt or the answer (AGENTS.md 1.2).
        log.warn({ 'workspace.id': workspaceId, 'error.type': (error as Error).name }, 'meeting summary not analysed');
        return refused ? 'refused' : 'failed';
      }
    },
    retryAt: async (workspaceId, payload, at) => {
      await config.scheduler.schedule(
        SUMMARY_QUEUE,
        newEnvelope(MeetingSummarySubmittedV1, { workspaceId, payload, occurredAt: now() }),
        at,
      );
      log.info({ 'workspace.id': workspaceId }, 'meeting summary analysis rescheduled after the daily token budget');
    },
  });
  return [
    {
      event: MeetingSummarySubmittedV1,
      inbox,
      consumer: 'interviews.summary.analyse',
      holdsWhileCalling: true,
      handle: (tx, { summaryId }, envelope, delivery) =>
        analyseSummary(portsFor(delivery?.last === false), tx, envelope.workspaceId, summaryId),
    } satisfies Handler<{ summaryId: string; interviewId: string }>,
  ];
}

/**
 * The worker's daily purge of transcript lines past retention (AIV-P2-099): every workspace in its own transaction under
 * its RLS, each purged transcript audited `interview.transcript_purged` (system actor, transcript id, line count) last.
 * Idempotent. Returns counts only.
 */
export function createTranscriptPurgeJob(config: {
  db: Db;
  audit: Pick<AuditContract, 'record'>;
  /** Every workspace's opaque id, suspended ones included: retention runs whatever the workspace's state. */
  workspaceIds(): Promise<string[]>;
  now?: () => Date;
}): () => Promise<{ workspaces: number; transcripts: number }> {
  const ports = {
    transcriptsFor: transcriptStore,
    now: config.now ?? (() => new Date()),
    audit: (tx: Tx, workspaceId: string, entry: { transcriptId: string; lines: number }) =>
      config.audit.record(
        { tx, workspaceId, actor: { type: 'system' } },
        {
          action: 'interview.transcript_purged',
          subject: { type: 'transcript', id: entry.transcriptId },
          after: { lines: entry.lines },
        },
      ),
  };
  return async () => {
    const ids = await config.workspaceIds();
    let transcripts = 0;
    for (const workspaceId of ids)
      transcripts += await withWorkspace(config.db, workspaceId, (tx) => purgeTranscripts(ports, tx, workspaceId));
    return { workspaces: ids.length, transcripts };
  };
}

/**
 * The cause of an email about an interview's slot (AIV-P2-090, AIV-P2-091): a uuid (version 8) from the interview and
 * its time, so the same slot always has the same cause, and `notifications.message_interview_invitation_key` queues
 * the candidate's invitation once per slot. A moved interview's slot counts its moves (AIV-P1-310): moved away and back,
 * the candidate can be invited again. The interviewer's booking email has it too, so its reminders find it (AIV-P2-008).
 */
export function slotId({ id, timesMoved }: { id: string; timesMoved: number }, scheduledAt: Date): string {
  const slot = [id, scheduledAt.toISOString(), ...(timesMoved ? [timesMoved] : [])].join('|');
  const h = createHash('sha256').update(slot).digest('hex');
  const variant = ((Number.parseInt(h.charAt(16), 16) & 3) | 8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/**
 * The worker's overdue-scorecard reminders (AIV-P2-008): every active workspace in its own transaction under its RLS,
 * each open scorecard a day or more past its interview's time reminded once a day, up to the workspace's
 * `scorecardReminderMax`, with the reminder sealed on the interviewer's booking email (`interview-scheduled`, queued by
 * the web app with the slot's cause), through `reminders` (the notifications composition's `createReminderQueue`).
 * `readJob` is the jobs composition's `readJobAsSystem`, `canInterview` the workspaces composition's
 * `canInterviewAsSystem`, `maxReminders` reads its `settingsAsSystem`. Idempotent. Counts only.
 */
export function createScorecardReminderSweep(config: {
  db: Db;
  reminders: {
    queueReminder(
      ctx: { tx: Tx; workspaceId: string },
      input: {
        causedBy: string;
        last: boolean;
        template: 'interview-scheduled';
        userId: string;
        jobId: string;
        refId: string;
        dueAt: Date;
      },
    ): Promise<{ messageId: string } | null>;
  };
  maxReminders: ReminderPorts['maxReminders'];
  readJob: ReminderPorts['readJob'];
  canInterview: ReminderPorts['canInterview'];
  /** The active workspaces' opaque ids: a suspended workspace's members are not chased. */
  workspaceIds(): Promise<string[]>;
  now?: () => Date;
}): () => Promise<{ workspaces: number; reminded: number }> {
  const ports: ReminderPorts = {
    storeFor: reminderStore,
    maxReminders: config.maxReminders,
    readJob: config.readJob,
    canInterview: config.canInterview,
    queueReminder: async (tx, workspaceId, interview) =>
      interview.scheduledAt !== null &&
      (await config.reminders.queueReminder(
        { tx, workspaceId },
        {
          causedBy: slotId(interview, interview.scheduledAt),
          last: false,
          template: 'interview-scheduled',
          userId: interview.interviewerUserId,
          jobId: interview.jobId,
          refId: interview.id,
          dueAt: interview.scheduledAt,
        },
      )) !== null,
    now: config.now ?? (() => new Date()),
  };
  return async () => {
    const ids = await config.workspaceIds();
    let reminded = 0;
    for (const workspaceId of ids)
      try {
        reminded += await withWorkspace(config.db, workspaceId, (tx) => remindOverdue(ports, tx, workspaceId));
      } catch (error) {
        // One workspace's failure (rolled back) never stops the others' reminders; the next pass tries it again.
        log.error(
          { area: 'interviews', workspaceId, 'error.type': error instanceof Error ? error.name : 'unknown' },
          'scorecard reminder sweep failed for a workspace',
        );
      }
    return { workspaces: ids.length, reminded };
  };
}

/**
 * The job an interview belongs to, or null when it is not found, as the system reads it in a worker job's
 * workspace-scoped transaction with no member: the insights read model's interview jobs (AIV-P2-024), wired by the
 * worker. Not authorised itself.
 */
export const readInterviewJobAsSystem = async (tx: Tx, workspaceId: string, interviewId: string) =>
  (await interviewStore(tx).find(workspaceId, interviewId))?.jobId ?? null;

/**
 * One interview's job, person and interviewer as the system reads them, or null: who is told it was booked
 * (AIV-P2-179). Not authorised itself.
 */
export const readInterviewAsSystem = async (tx: Tx, workspaceId: string, interviewId: string) => {
  const found = await interviewStore(tx).find(workspaceId, interviewId);
  return found && { jobId: found.jobId, candidateId: found.candidateId, interviewerUserId: found.interviewerUserId };
};

/** The offer of times with this id (an `interview-times` email's cause), with its job and person, or null (AIV-P2-179). */
export async function readTimeOfferAsSystem(tx: Tx, workspaceId: string, offerId: string) {
  const offer = (await offerStore(tx).list(workspaceId)).find((o) => o.id === offerId);
  const found = offer && (await interviewStore(tx).find(workspaceId, offer.interviewId));
  return found ? { jobId: found.jobId, candidateId: found.candidateId, offeredBy: offer.offeredBy } : null;
}

/**
 * The interviews whose time passed between `from` and `to` with no scorecard: who to tell one is due (AIV-P2-179, the
 * worker's sweep). Not authorised itself.
 */
export async function readDueScorecardsAsSystem(tx: Tx, workspaceId: string, from: Date, to: Date) {
  const open = await interviewStore(tx).list(workspaceId, ['scheduled', 'in_progress', 'scorecard_due']);
  return open.flatMap(({ id, jobId, candidateId, interviewerUserId, scheduledAt }) =>
    scheduledAt && scheduledAt > from && scheduledAt <= to
      ? [{ interviewId: id, jobId, candidateId, interviewerUserId, scheduledAt }]
      : [],
  );
}

/**
 * Whether the interview's interviewer is `userId` (the job's hiring owner, for the insights read model's hiring manager
 * hours, AIV-P2-026), as the system reads it. Not authorised itself.
 */
export const isInterviewerAsSystem = async (tx: Tx, workspaceId: string, interviewId: string, userId: string | null) =>
  userId !== null && (await interviewStore(tx).find(workspaceId, interviewId))?.interviewerUserId === userId;

/**
 * One candidate's submitted scorecard recommendations on a job, with the round and the opaque interview id, as the
 * system reads them in a worker job's workspace-scoped transaction (AIV-P1-499: the decision pack summary). Drafts and a
 * scorecard in before its interview's time are not read; never a name, note or rating. Not authorised itself.
 */
export const readSubmittedRecommendationsAsSystem = async (
  tx: Tx,
  workspaceId: string,
  candidateId: string,
  jobId: string,
  now: Date,
) =>
  (await interviewStore(tx).submittedRecommendations(workspaceId, jobId, candidateId))
    .filter((r) => !submittedEarly({ status: 'completed', scheduledAt: r.scheduledAt }, now))
    .map(({ interviewId, round, recommendation }) => ({ interviewId, round, recommendation }));

/**
 * An application's interviews as the candidate's own list needs them (AIV-P3-012): round and status at `now`, never the
 * interviewer, scorecard or competencies, and how many rounds the job's plan has. Not authorised itself.
 */
export async function readInterviewStatesAsSystem(
  tx: Tx,
  workspaceId: string,
  application: { id: string; jobId: string },
  now: Date,
) {
  const store = interviewStore(tx);
  const interviews = await store.forApplication(workspaceId, application.id);
  const plan =
    (await store.findPlan(workspaceId, application.jobId)) ??
    (await store.findPlan(workspaceId, null)) ??
    BUILT_IN_PLAN;
  return {
    interviews: interviews.map((i) => ({
      round: i.round,
      status: effectiveStatus(i, now),
      scheduledAt: i.scheduledAt,
    })),
    rounds: plan.length,
  };
}

/** The audit context of a member's own action. */
const byUser = (ctx: WorkspaceContext) =>
  ({ tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } }) as const;

/**
 * The interviews' audit entries as an app writes them (AIV-P1-517): one wiring, which the web app passes to
 * `createInterviews` and tests/integration proves on PostgreSQL. Each entry about an interview carries its job and
 * candidate ids, so the job's audit trail finds it; never a name, a link or a token (AGENTS.md 1.2).
 */
export function interviewAuditPorts(
  audit: Pick<AuditContract, 'record'>,
): Required<Pick<Ports, 'auditMeetingLink' | 'auditPanel' | 'auditRescheduled' | 'auditScheduled'>> &
  Required<Pick<OfferPorts, 'auditTimesOffered' | 'auditTimesWithdrawn'>> &
  Required<Pick<HandOverPorts, 'auditHandedOver'>> {
  return {
    // A meeting link's set or removal (AIV-P1-197): the tool's name only, never the link (AGENTS.md 1.2).
    auditMeetingLink: (ctx, { interviewId, set, tool }) =>
      audit.record(byUser(ctx), {
        action: set ? 'interview.meeting_link_set' : 'interview.meeting_link_removed',
        subject: { type: 'interview', id: interviewId },
        ...(tool && { after: { tool } }),
      }),
    // A panel change (AIV-P1-281): the interviewer's user id (opaque) and the reason, never a name.
    // A guest who has not accepted yet is named by their invitation id (AIV-P1-486).
    auditPanel: (ctx, { interviewId, jobId, candidateId, added, note, ...who }) =>
      audit.record(byUser(ctx), {
        action: added ? 'interview.interviewer_added' : 'interview.interviewer_withdrawn',
        subject: { type: 'interview', id: interviewId },
        ...(note && { note }),
        after: { ...who, jobId, candidateId },
      }),
    // A booked interview's new time (AIV-P1-310): both times in UTC, so the old one is never lost.
    auditRescheduled: (ctx, { interviewId, jobId, candidateId, from, to }) =>
      audit.record(byUser(ctx), {
        action: 'interview.rescheduled',
        subject: { type: 'interview', id: interviewId },
        before: { scheduledAt: from.toISOString() },
        after: { scheduledAt: to.toISOString(), jobId, candidateId },
      }),
    // A booked interview (AIV-P1-476): its time in UTC and the interviewer's user id; the round's name is the note.
    auditScheduled: (ctx, { interviewId, jobId, candidateId, interviewerUserId, scheduledAt, roundName }) =>
      audit.record(byUser(ctx), {
        action: 'interview.scheduled',
        subject: { type: 'interview', id: interviewId },
        ...(roundName && { note: roundName }),
        after: { scheduledAt: scheduledAt.toISOString(), interviewerUserId, jobId, candidateId },
      }),
    // An open interview given to someone else because its interviewer leaves (AIV-P2-213): both user ids, opaque.
    auditHandedOver: (ctx, { interviewId, jobId, candidateId, from, to, draftDropped }) =>
      audit.record(byUser(ctx), {
        action: 'interview.handed_over',
        subject: { type: 'interview', id: interviewId },
        before: { interviewerUserId: from },
        after: { interviewerUserId: to, jobId, candidateId, ...(draftDropped && { draftDropped }) },
      }),
    // The times offered to a candidate (AIV-P1-312): the times and the link's end, never the link.
    auditTimesOffered: (ctx, { interviewId, times, channel, expiresAt }) =>
      audit.record(byUser(ctx), {
        action: 'interview.times_offered',
        subject: { type: 'interview', id: interviewId },
        after: {
          times: times.map((at) => at.toISOString()).join(', '),
          channel,
          expiresAt: expiresAt.toISOString(),
        },
      }),
    auditTimesWithdrawn: (ctx, { interviewId, times }) =>
      audit.record(byUser(ctx), {
        action: 'interview.times_withdrawn',
        subject: { type: 'interview', id: interviewId },
        before: { times: times.map((at) => at.toISOString()).join(', ') },
      }),
  };
}

/** Read only while a workspace's admin allows support in (AIV-P5-083): called only from server/operator.ts. */
export { supportRoundsAsSystem, supportTeamsAsSystem } from './infrastructure/supportReads.ts';
