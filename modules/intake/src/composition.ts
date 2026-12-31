// Builds the intake module for an app (ADR-002: only apps import this).
import type { AuditContract } from '@credalent/audit';
import type { CandidatesContract, PeopleInReach, ReachedPerson } from '@credalent/candidates';
import type { Handler } from '@credalent/db/consumer';
import { log } from '@credalent/observability';
import { enqueue, type EventDefinition } from '@credalent/db/outbox';
import type { Db, Tx } from '@credalent/db';
import { asWholeWorkspace, withWorkspace } from '@credalent/db/with-workspace';
import { uuidv7 } from '@credalent/db/uuidv7';
import { assertJobOpen, type JobsContract } from '@credalent/jobs';
import type { Action, JobResource, WorkspaceContext, WorkspacesContract } from '@credalent/workspaces';
import {
  addingTo,
  applicationUseCases,
  type AddExistingPorts,
  type InterviewPorts,
  type Ports,
  type RemovalPorts,
} from './application/applications.ts';
import { channelUseCases, type ChannelPorts } from './application/channels.ts';
import { outlookConnectionUseCases, type OutlookConnectionPorts } from './application/outlook.ts';
import { createOutlookAuth, type OutlookAppSettings } from './infrastructure/outlookGraph.ts';
import {
  outlookConnectionStore,
  forgetOutlookSubscriptions,
  outlookLinkedJobs,
  outlookLinkStore,
  removeOutlookLinksOf,
} from './infrastructure/outlookRepository.ts';
import { createOutlookMail } from './infrastructure/outlookMail.ts';
import { outlookFolderUseCases, syncOutlookFolder, type OutlookSyncPorts } from './application/outlookImport.ts';
import { UPLOAD_LIMITS } from '@credalent/files';
import type { OnJob } from './domain/sheet.ts';
import { createOutlookVault, createOutlookWebhookSecret } from './infrastructure/outlookVault.ts';
import { applyDecisions, type DecisionStagePorts } from './application/decisions.ts';
import { practicalFactsUseCases, recordCandidateFacts } from './application/practicalFacts.ts';
import { advanceSheetImport, sheetImportUseCases, type SheetWorkerPorts } from './application/sheetImports.ts';
import {
  invitationPageUseCases,
  invitationUseCases,
  type InvitationPage,
  type InvitationPagePorts,
  type InvitationRow,
} from './application/invitations.ts';
import { INVITATION_CONSENT_VERSION } from './domain/invitation.ts';
import type { PracticalFactsInput } from './domain/practicalFacts.ts';
import { uploadLinkUseCases } from './application/uploadLinks.ts';
import {
  ApplicationReceivedV1,
  ApplicationReleasedV1,
  SheetImportRequestedV1,
  OutlookSyncRequestedV1,
  type ApplicationReads,
  type IntakeContract,
  type Stage,
} from './contracts/index.ts';
import {
  applicationPeople,
  applicationRecords,
  applicationStages,
  candidatesForJobs,
  findApplication,
  holdApplication,
  intakeStore,
  invitationStore,
  jobsForCandidate,
  practicalFactsStore,
  applicationsInPlay,
  applicationsOfPeopleOn,
  filesOnJobs,
  releasedCandidatesForJob,
  releasedJobsForCandidate,
  sheetStore,
  submittedToClient,
  uploadLinkStore,
} from './infrastructure/repository.ts';
import { channelStore } from './infrastructure/channelRepository.ts';
import { readSheetCells } from './infrastructure/sheetFile.ts';
import { withdrawable, type Application } from './domain/application.ts';
import { inbox, outbox } from './infrastructure/schema.ts';

/** A CSV or Excel file as text cells, for a list that is no import of candidates (AIV-P2-210). */
export { readSheetCells } from './infrastructure/sheetFile.ts';
export { intakeErasure as personErasure, personFileIds } from './infrastructure/erasure.ts';

const publishReleased = (tx: Tx, application: Application, at: Date) =>
  enqueue(tx, outbox, ApplicationReleasedV1, {
    workspaceId: application.workspaceId,
    payload: { applicationId: application.id, candidateId: application.personId, jobId: application.jobId },
    // Per release: an undone merge holds it again, and a later release must queue again.
    dedupeKey: `release:${application.id}:${at.getTime()}`,
    occurredAt: at,
  });

/** The application, and the person as `candidateId` (ADR-025). */
const releasedEntry = ({ id, jobId, personId }: Application) => ({
  action: 'application.released' as const,
  subject: { type: 'application', id },
  after: { jobId, candidateId: personId },
});

/**
 * What the channel arrivals call (AIV-P2-167), from the files composition; without `fileState` they all throw. The
 * worker, which only settles, passes `fileState` alone.
 */
export type ChannelFilePorts = Pick<ChannelPorts, 'fileState' | 'storeFile' | 'discardFile'>;

/**
 * `now` is the injected clock (AGENTS.md 3.9); tests pass a fixed one. `interviews` are what choosing for interview
 * calls (AIV-P1-114): the interviews contract's `createInterview` and `holdForBooking`, as functions so the modules need no package edge; without them `chooseForInterview` throws.
 */
export function createIntake(
  workspaces: Pick<WorkspacesContract, 'authorize' | 'getWorkspace' | 'listClients' | 'getSettings' | 'jobsInReach'>,
  candidates: Pick<
    CandidatesContract,
    'findOrCreatePerson' | 'findPerson' | 'findPeopleByEmail' | 'getPerson' | 'holdersOf' | 'mergePeople'
  >,
  jobs: Pick<JobsContract, 'getJob' | 'jobsFor'>,
  /** The candidates composition's `displayNamesInWorkspace` (AIV-P1-086). */
  displayNames: Ports['displayNames'],
  audit: Pick<AuditContract, 'record'>,
  now: () => Date = () => new Date(),
  interviews?: InterviewPorts,
  /** What removing from a job calls (AIV-P1-465); without them `removeFromJob` throws. */
  removal?: RemovalPorts,
  /** What "Add to job" calls (AIV-P2-156); without them its commands throw. */
  existing?: AddExistingPorts,
  /** Who may be invited to another job (AIV-P2-023); without it the invitation calls throw. */
  invitee?: InvitationPagePorts['invitee'],
  files?: ChannelFilePorts,
): IntakeContract {
  const jobResource = async (ctx: WorkspaceContext, jobId: string) => {
    const job = await jobs.getJob(ctx, jobId);
    return job && { jobId: job.id, clientId: job.clientId };
  };
  const jobOpen = async (ctx: WorkspaceContext, jobId: string) => assertJobOpen(await jobs.getJob(ctx, jobId));
  const isSyntheticWorkspace = async (ctx: WorkspaceContext) =>
    (await workspaces.getWorkspace(ctx))?.synthetic === true;
  const authorize = (ctx: WorkspaceContext, action: Action, resource?: JobResource) =>
    workspaces.authorize(ctx, action, resource);
  const { checkEmails, fileChannelArrival, ...applications } = applicationUseCases({
    storeFor: intakeStore,
    publishApplicationReceived: (tx, source) =>
      enqueue(tx, outbox, ApplicationReceivedV1, {
        workspaceId: source.workspaceId,
        payload: { applicationId: source.applicationId, sourceId: source.id },
        dedupeKey: `application-source:${source.id}`,
        occurredAt: source.receivedAt,
      }),
    publishApplicationReleased: publishReleased,
    auditReleased: (ctx, application) =>
      audit.record(
        { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
        {
          action: 'application.released',
          subject: { type: 'application', id: application.id },
          after: { jobId: application.jobId, candidateId: application.personId },
        },
      ),
    authorize,
    auditBatchConfirmed: (ctx, batch, people) =>
      audit.record(
        { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
        {
          action: 'intake.batch_confirmed',
          subject: { type: 'import_batch', id: batch.id },
          after: { jobId: batch.jobId, wordingVersion: batch.wordingVersion, cvs: batch.cvs, people },
        },
      ),
    auditStageChanged: (
      ctx,
      { applicationId, personId, jobId, from, to, interviewId, reason, connector, removalReason },
    ) =>
      audit.record(
        { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
        {
          action: 'application.stage_changed',
          subject: { type: 'application', id: applicationId },
          note: connector ? `${reason} · ${connector.confirmed}` : reason,
          before: { stage: from },
          after: {
            stage: to,
            jobId,
            // The person, so the reason goes to the deletable audit.note (ADR-025).
            candidateId: personId,
            interviewId: interviewId ?? null,
            ...(connector && { via: 'connector', client: connector.client, tool: connector.tool }),
            ...(removalReason && { removalReason }),
          },
        },
      ),
    auditLinkAdded: (ctx, { applicationId, jobId, sourceId, origin }) =>
      audit.record(
        { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
        {
          action: 'evidence.link_added',
          subject: { type: 'application', id: applicationId },
          // Ids and the member's statement of where it came from; the link is personal data (AGENTS.md 1.2).
          after: { jobId, sourceId, origin },
        },
      ),
    ...(interviews && { interviews }),
    ...(removal && { removal }),
    ...(existing && { existing }),
    findOrCreatePerson: (ctx, input, job) => candidates.findOrCreatePerson(ctx, input, job),
    findPeopleByEmail: (ctx, emails, job) => candidates.findPeopleByEmail(ctx, emails, job),
    findPerson: (ctx, identifier, job) => candidates.findPerson(ctx, identifier, job),
    jobsInReach: (ctx) => workspaces.jobsInReach(ctx),
    jobSummary: async (ctx, jobId) => {
      const job = await jobs.getJob(ctx, jobId);
      return job && { title: job.title, clientId: job.clientId };
    },
    clientNames: async (ctx) => new Map((await workspaces.listClients(ctx)).map((c) => [c.id, c.name])),
    displayNames,
    jobResource,
    jobsFor: (ctx, action, jobIds) => jobs.jobsFor(ctx, action, jobIds),
    jobOpen,
    isSyntheticWorkspace,
    newId: () => uuidv7(),
    now,
  });
  const sheets = sheetImportUseCases({
    sheetStoreFor: sheetStore,
    publishSheetStep: (tx, sheet) =>
      enqueue(tx, outbox, SheetImportRequestedV1, {
        workspaceId: sheet.workspaceId,
        payload: { sheetImportId: sheet.id },
        dedupeKey: `sheet-import:${sheet.id}:${sheet.status}`,
        occurredAt: now(),
      }),
    authorize,
    jobResource,
    jobOpen,
    receiveBatch: applications.receiveBatch,
    // Every address on the record, typed or read from a CV: an applicant from a CV upload has no email identifier.
    onJob: async (ctx, jobId) => {
      const listed = await intakeStore(ctx.tx).listForJobs(ctx.workspaceId, [jobId]);
      const people = new Map(
        listed.map(({ personId, stage }): [string, OnJob] => [
          personId,
          stage === 'removed' || stage === 'withdrawn' ? stage : 'on_job',
        ]),
      );
      const emails = new Map<string, OnJob>();
      for (const person of await displayNames(ctx.tx, ctx.workspaceId, [...people.keys()])) {
        const state = people.get(person.id) ?? 'on_job';
        // Two records with one address: someone still on the job is what the row says.
        for (const email of person.emails)
          if (emails.get(email.toLowerCase()) !== 'on_job') emails.set(email.toLowerCase(), state);
      }
      return { people, emails };
    },
    holdersOf: (ctx, identifiers, job, options) => candidates.holdersOf(ctx, identifiers, job, options),
    mergePeople: (ctx, survivorId, mergedId, reason) => candidates.mergePeople(ctx, survivorId, mergedId, reason),
    checkEmails,
    isSyntheticWorkspace,
    newId: () => uuidv7(),
    now,
  });
  const uploadLinks = uploadLinkUseCases({
    storeFor: uploadLinkStore,
    authorize,
    jobResource,
    jobOpen,
    newId: () => uuidv7(),
    now,
  });
  const invitations = invitationUseCases({
    storeFor: intakeStore,
    invitationsFor: invitationStore,
    invitee: (scope, personId) => {
      if (!invitee) throw new Error('Invitations are not wired in this app');
      return invitee(scope, personId);
    },
    authorize,
    jobResource,
    job: async (ctx, jobId) => await jobs.getJob(ctx, jobId),
    reachedPerson: (ctx, personId) => candidates.getPerson(ctx, personId),
    audit: (ctx, action, invitation) =>
      audit.record(
        { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
        { action, ...invitationEntry(invitation) },
      ),
    newId: () => uuidv7(),
    now,
  });
  const facts = practicalFactsUseCases({
    storeFor: practicalFactsStore,
    findApplication,
    jobResource,
    authorize,
    auditFactsUpdated: (ctx, { applicationId, jobId, source, fields }) =>
      audit.record(
        { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
        {
          action: 'application.facts.updated',
          subject: { type: 'application', id: applicationId },
          // The changed fields' names and who gave them, never a value (AGENTS.md 1.2).
          after: { jobId, source, fields: fields.join(',') },
        },
      ),
    now,
  });
  const channels = channelUseCases({
    channelStoreFor: channelStore,
    authorize,
    jobResource,
    jobOpen,
    timeZone: async (ctx) => (await workspaces.getSettings(ctx)).timeZone,
    fileState: (tx, workspaceId, fileId) => {
      if (!files) throw new Error('Channel arrivals are not wired in this app');
      return files.fileState(tx, workspaceId, fileId);
    },
    ...(files?.storeFile && { storeFile: files.storeFile }),
    ...(files?.discardFile && { discardFile: files.discardFile }),
    file: fileChannelArrival,
    auditSwitch: (ctx, { jobId, channel, enabled, wordingKey, wordingVersion }) =>
      audit.record(member(ctx), {
        action: enabled ? 'intake.channel_enabled' : 'intake.channel_disabled',
        subject: { type: 'job', id: jobId },
        after: { jobId, channel, ...(enabled && { wordingKey, wordingVersion }) },
      }),
    auditFiled: (ctx, { arrival, applicationId, personId }) =>
      audit.record(
        { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'system' } },
        {
          action: 'intake.arrival_filed',
          subject: { type: 'application', id: applicationId },
          after: { jobId: arrival.jobId, candidateId: personId, channel: arrival.channel, arrivalId: arrival.id },
        },
      ),
    auditDismissed: (ctx, { id, jobId, channel, reason }) =>
      audit.record(member(ctx), {
        action: 'intake.arrival_dismissed',
        subject: { type: 'channel_arrival', id },
        after: { jobId, channel, reason },
      }),
    auditWaitingAdded: (ctx, jobId, count) =>
      audit.record(member(ctx), {
        action: 'intake.waiting_added',
        subject: { type: 'job', id: jobId },
        after: { jobId, count },
      }),
    newId: () => uuidv7(),
    now,
  });
  return { ...applications, ...sheets, ...uploadLinks, ...invitations, ...facts, ...channels };
}

/**
 * The worker's handler for a settled upload (FileClean.v1, FileRejected.v1): arrivals waiting for that file are filed
 * or listed (AIV-P2-167), once per message id. `context` is the system's recruiter context for the workspace
 * (`channelContextAsSystem`), null when the workspace is gone.
 */
export const createChannelFileHandler = (config: {
  event: EventDefinition<{ fileId: string }>;
  intake: Pick<IntakeContract, 'settleChannelFile'>;
  context: (tx: Tx, workspaceId: string) => Promise<WorkspaceContext | null>;
}): Handler<{ fileId: string }> => ({
  event: config.event,
  inbox,
  consumer: `intake.channel.${config.event.type === 'FileClean.v1' ? 'clean' : 'rejected'}`,
  handle: async (tx, { fileId }, envelope) => {
    const ctx = await config.context(tx, envelope.workspaceId);
    if (ctx) await config.intake.settleChannelFile(ctx, fileId);
  },
});

const outlookWebhook = (origin: string, encryptionKey: string) => ({
  url: (workspaceId: string, jobId: string) => new URL(`/api/webhooks/outlook/${workspaceId}/${jobId}`, origin).href,
  clientState: createOutlookWebhookSecret(encryptionKey).of,
});

type OutlookSettings = (OutlookAppSettings & { encryptionKey: string }) | undefined;

/**
 * Queues a read of a job's folder, no earlier than `notBefore`. Requests under one `key` become one message, so retries,
 * notifications and sweeps do not pile up.
 */
const publishSync = (tx: Tx, workspaceId: string, jobId: string, at: Date, notBefore?: Date, key: string = uuidv7()) =>
  enqueue(tx, outbox, OutlookSyncRequestedV1, {
    workspaceId,
    payload: { jobId },
    dedupeKey: `outlook-sync:${jobId}:${key}`,
    occurredAt: at,
    ...(notBefore && { notBefore }),
  });

/** Retries due within the same five minutes are one. */
const publishNextSync = (tx: Tx, workspaceId: string, jobId: string, at: Date, retry?: boolean) =>
  retry
    ? publishSync(tx, workspaceId, jobId, at, at, `retry:${Math.floor(at.getTime() / 300_000)}`)
    : publishSync(tx, workspaceId, jobId, at);

/** Notifications within half a minute are read together, once that half minute is over. */
const NOTICE_WINDOW_MS = 30_000;

/**
 * Graph's change notifications for linked folders (AIV-P2-175, ADR-034 point 8). Public: the only proof is the
 * `clientState` of the job in the address. A good one queues a read by id; nothing in the notification is trusted.
 */
export function createOutlookNotifications(config: { db: Db; encryptionKey: string; now?: () => Date }) {
  const secret = createOutlookWebhookSecret(config.encryptionKey);
  const now = config.now ?? (() => new Date());
  return {
    async notified(workspaceId: string, jobId: string, clientStates: string[]): Promise<'refused' | 'accepted'> {
      // SAFETY: every entry must carry it. mutation check: accepted any -> outlook-import.test.ts "wrong secret" failed
      if (clientStates.length === 0 || !clientStates.every((s) => secret.matches(workspaceId, jobId, s)))
        return 'refused';
      await withWorkspace(config.db, workspaceId, async (tx) => {
        if (!(await outlookLinkStore(tx).find(workspaceId, jobId))) return;
        const at = now();
        const bucket = Math.floor(at.getTime() / NOTICE_WINDOW_MS);
        const after = new Date((bucket + 1) * NOTICE_WINDOW_MS);
        await publishSync(tx, workspaceId, jobId, at, after, `notice:${bucket}`);
      });
      return 'accepted';
    },
  };
}

/** How often every linked folder is read whether or not Microsoft said anything. */
export const OUTLOOK_SWEEP_MS = 15 * 60_000;

/**
 * The fallback for missed notifications and lapsed subscriptions (AIV-P2-175): queues a read of every linked folder, each
 * workspace in its own transaction.
 */
export function createOutlookSweep(config: { db: Db; workspaceIds: () => Promise<string[]>; now?: () => Date }) {
  const now = config.now ?? (() => new Date());
  return async () => {
    const at = now();
    const window = `sweep:${Math.floor(at.getTime() / OUTLOOK_SWEEP_MS)}`;
    let links = 0;
    let failed = 0;
    for (const workspaceId of await config.workspaceIds())
      try {
        links += await withWorkspace(config.db, workspaceId, async (tx) => {
          const jobIds = await outlookLinkedJobs(tx, workspaceId);
          for (const jobId of jobIds) await publishSync(tx, workspaceId, jobId, at, undefined, window);
          return jobIds.length;
        });
      } catch (error) {
        // One workspace's failure is not the others': the next pass tries it again.
        failed++;
        const type = error instanceof Error ? error.name : 'unknown';
        log.warn({ area: 'outlook', workspaceId, 'error.type': type }, 'sweep of a workspace failed');
      }
    return { links, failed };
  };
}

function outlookConnections(config: {
  workspaces: Pick<WorkspacesContract, 'authorize'>;
  audit: Pick<AuditContract, 'record'>;
  settings: OutlookSettings;
  now: () => Date;
}) {
  const { workspaces, audit, settings, now } = config;
  const ports: OutlookConnectionPorts = {
    connectionsFor: outlookConnectionStore,
    authorize: (ctx, action, resource) => workspaces.authorize(ctx, action, resource),
    microsoft: settings && { auth: createOutlookAuth(settings), vault: createOutlookVault(settings.encryptionKey) },
    audit: async (ctx, action, userId, note) => {
      await audit.record(member(ctx), { action, subject: { type: 'member', id: userId }, ...(note && { note }) });
    },
    // Past a recruiter's group reach, so no link of theirs is left behind. A subscription lapses by itself.
    stopLinks: (ctx, userId) =>
      asWholeWorkspace(ctx.tx, async () => {
        const channels = channelStore(ctx.tx);
        const off: string[] = [];
        const removed = await removeOutlookLinksOf(ctx.tx, ctx.workspaceId, userId);
        for (const { jobId } of removed) {
          const row = (await channels.switches(ctx.workspaceId, jobId)).find((c) => c.channel === 'outlook');
          if (!row?.enabled) continue;
          await channels.saveSwitch({ ...row, enabled: false });
          off.push(jobId);
        }
        return {
          subscriptionIds: removed.flatMap((r) => r.subscriptionId ?? []),
          audited: async () => {
            for (const jobId of off)
              await audit.record(member(ctx), {
                action: 'intake.channel_disabled',
                subject: { type: 'job', id: jobId },
                after: { jobId, channel: 'outlook' },
              });
          },
        };
      }),
    unsubscribe: (token, id) => createOutlookMail().unsubscribe(token, id),
    resumeLinks: async (ctx) => {
      const links = await forgetOutlookSubscriptions(ctx.tx, ctx.workspaceId, ctx.userId, now());
      for (const { jobId } of links) await publishSync(ctx.tx, ctx.workspaceId, jobId, now());
      return links.flatMap(({ subscriptionId }) => subscriptionId ?? []);
    },
    now,
  };
  return outlookConnectionUseCases(ports);
}

/**
 * A recruiter's own Outlook (AIV-P2-173, AIV-P2-174). `settings` undefined: the app has no Microsoft app registration or
 * key for it yet, so nothing can be connected or read.
 */
export function createOutlook(config: {
  workspaces: Pick<WorkspacesContract, 'authorize'>;
  audit: Pick<AuditContract, 'record'>;
  jobs: Pick<JobsContract, 'getJob'>;
  intake: Pick<IntakeContract, 'setChannel'>;
  settings: OutlookSettings;
  now?: () => Date;
}) {
  const { workspaces, jobs, intake } = config;
  const now = config.now ?? (() => new Date());
  const connections = outlookConnections({ ...config, now });
  const authorize = (ctx: WorkspaceContext, action: Action, resource?: JobResource) =>
    workspaces.authorize(ctx, action, resource);
  const jobResource = async (ctx: WorkspaceContext, jobId: string) => {
    const job = await jobs.getJob(ctx, jobId);
    return job && { jobId: job.id, clientId: job.clientId };
  };
  return {
    ...connections,
    ...outlookFolderUseCases({
      linksFor: outlookLinkStore,
      authorize,
      jobResource,
      onJob: addingTo({ authorize, jobResource }),
      status: connections.getOutlookStatus,
      access: connections.outlookAccess,
      mail: createOutlookMail(),
      setChannel: (ctx, input) => intake.setChannel(ctx, input),
      unsubscribe: connections.unsubscribeOwn,
      publishSync,
      now,
    }),
  };
}

/**
 * The worker's handler for a requested folder read (AIV-P2-174). `context` is `channelContextAsSystem`; `mayFile` asks
 * whether the mailbox's owner still recruits and works on the job; `intake` is wired with file storage.
 */
export function createOutlookSyncHandler(config: {
  workspaces: Pick<WorkspacesContract, 'authorize'>;
  audit: Pick<AuditContract, 'record'>;
  jobs: Pick<JobsContract, 'getJob'>;
  intake: OutlookSyncPorts['intake'];
  context: OutlookSyncPorts['context'];
  mayFile: OutlookSyncPorts['mayFile'];
  slots: OutlookSyncPorts['slots'];
  settings: OutlookSettings;
  /** The app's public origin; only an https one can be told of new mail. */
  origin?: string | undefined;
  now?: () => Date;
}): Handler<{ jobId: string }> {
  const now = config.now ?? (() => new Date());
  const ports: OutlookSyncPorts = {
    linksFor: outlookLinkStore,
    context: config.context,
    // A closed job takes no more CVs, so its mailbox is not opened.
    // SAFETY: mutation check: dropped the stage test -> outlook-import.test.ts "a closed job" failed
    jobResource: async (ctx, jobId) => {
      const job = await config.jobs.getJob(ctx, jobId);
      return job && job.stage !== 'closed' ? { jobId: job.id, clientId: job.clientId } : null;
    },
    mayFile: config.mayFile,
    intake: config.intake,
    access: outlookConnections({ ...config, now }).outlookAccess,
    mail: createOutlookMail(),
    publishSync: publishNextSync,
    ...(config.settings &&
      config.origin?.startsWith('https://') && {
        webhook: outlookWebhook(config.origin, config.settings.encryptionKey),
      }),
    slots: config.slots,
    maxBytes: UPLOAD_LIMITS.cv.maxBytes,
    now,
  };
  return {
    event: OutlookSyncRequestedV1,
    inbox,
    consumer: 'intake.outlook-sync',
    // Not `holdsWhileCalling`: the run takes a slot itself, for each file it stores.
    run: (steps, { jobId }, envelope) => syncOutlookFolder(ports, steps, envelope.workspaceId, jobId),
  };
}

/** The audit scope of a member's own command. */
const member = (ctx: WorkspaceContext) => ({
  tx: ctx.tx,
  workspaceId: ctx.workspaceId,
  actor: { type: 'user', id: ctx.userId } as const,
});

/** The person as `candidateId` (ADR-025), the job for its trail; no name, message or token (AGENTS.md 1.2). */
const invitationEntry = ({ id, jobId, personId, expiresAt }: InvitationRow, applicationId?: string) => ({
  subject: { type: 'job_invitation', id },
  after: {
    jobId,
    candidateId: personId,
    expiresAt: expiresAt.toISOString(),
    ...(applicationId && { applicationId, consentVersion: INVITATION_CONSENT_VERSION }),
  },
});

/**
 * The public page behind an invitation to a job (AIV-P2-023): no session; the link's token is the only credential, and
 * everything is read and written in its workspace's scoped transaction. `readJob` is the jobs composition's
 * `readJobAsSystem`; `invitee` is wired by the app from the candidates and decisions modules.
 */
export function createInvitationPage(config: {
  db: Db;
  readJob: (tx: Tx, workspaceId: string, jobId: string) => Promise<{ title: string; stage: string } | null>;
  workspace: InvitationPagePorts['workspace'];
  invitee: InvitationPagePorts['invitee'];
  audit: Pick<AuditContract, 'record'>;
  now?: () => Date;
}): InvitationPage {
  const now = config.now ?? (() => new Date());
  return invitationPageUseCases({
    storeFor: intakeStore,
    invitationsFor: invitationStore,
    inWorkspace: (workspaceId, work) => withWorkspace(config.db, workspaceId, work),
    workspace: config.workspace,
    job: ({ tx, workspaceId }, jobId) => config.readJob(tx, workspaceId, jobId),
    invitee: config.invitee,
    publishReleased,
    auditReleased: ({ tx, workspaceId }, application) =>
      config.audit.record(
        { tx, workspaceId, actor: { type: 'candidate', id: application.personId } },
        releasedEntry(application),
      ),
    audit: ({ tx, workspaceId }, action, invitation, applicationId) =>
      config.audit.record(
        { tx, workspaceId, actor: { type: 'candidate', id: invitation.personId } },
        { action, ...invitationEntry(invitation, applicationId) },
      ),
    newId: () => uuidv7(),
    now,
  });
}

/**
 * Reads an arrival's person, links, supplied GitHub login and file ids as the system, in a worker job's workspace-scoped
 * transaction with no member (the evidence module's `ApplicationReceived.v1` handler, AIV-P1-076).
 */
export const readApplicationSourceAsSystem = (tx: Tx, workspaceId: string, sourceId: string) =>
  intakeStore(tx).findSource(workspaceId, sourceId);

/**
 * Whether any application has reached the job, as the system reads it: "You can add CVs now" is not told then
 * (AIV-P1-786).
 */
export const readJobHasApplicationsAsSystem = async (tx: Tx, workspaceId: string, jobId: string) =>
  (await intakeStore(tx).listForJobs(workspaceId, [jobId])).length > 0;

/**
 * The id of a person's application to a job as the system reads it, or null: the insights hire job (AIV-P2-032), wired
 * by the worker. Not authorised itself.
 */
export const readApplicationIdAsSystem = async (tx: Tx, workspaceId: string, personId: string, jobId: string) =>
  (await intakeStore(tx).findForPersonAndJob(workspaceId, personId, jobId))?.id ?? null;

/**
 * A person's application to a job, its stage and when it arrived, or null, as the system reads it for the candidate's own
 * list (AIV-P3-012), whose account link the caller has checked. Not authorised itself.
 */
export const readApplicationStageAsSystem = async (tx: Tx, workspaceId: string, personId: string, jobId: string) => {
  const found = await intakeStore(tx).findForPersonAndJob(workspaceId, personId, jobId);
  return found && { id: found.id, stage: found.stage, receivedAt: found.receivedAt, removedAt: found.removedAt };
};

/**
 * The candidate withdraws their own application (AIV-P3-014): moves it to "Withdrawn" unless it has ended or was withdrawn
 * already (false then, nothing written), audited last as `application.stage_changed` by the candidate. The caller has
 * checked, through the candidate account's own link, that the application is this person's. Not authorised itself.
 */
// shortcut: an open evidence request and a decision pack place stay (closing them needs a member's context); close them
// here with system versions of evidence's closeRequest and decisions' member removal when the pilot shows reminders going
// to someone who withdrew.
export async function withdrawApplicationAsSystem(
  tx: Tx,
  workspaceId: string,
  applicationId: string,
  candidateId: string,
  audit: Pick<AuditContract, 'record'>,
): Promise<boolean> {
  const store = intakeStore(tx);
  const found = await store.findApplication(workspaceId, applicationId);
  if (!found || !withdrawable(found.stage)) return false;
  if (!(await store.moveStage(workspaceId, applicationId, found.stage, 'withdrawn', { kind: 'candidate' })))
    return false;
  await audit.record(
    { tx, workspaceId, actor: { type: 'candidate', id: candidateId } },
    {
      action: 'application.stage_changed',
      subject: { type: 'application', id: applicationId },
      note: 'Withdrawn by the candidate',
      before: { stage: found.stage },
      after: { stage: 'withdrawn', jobId: found.jobId, candidateId },
    },
  );
  return true;
}

/**
 * The candidate's own practical facts (AIV-P2-163), from the apply page (in the application's transaction) and the
 * request form's "Practical facts" block (in the portal's send): the only way a value reads "From the candidate".
 * Not authorised itself: call it only from the candidate's own context, never a member's. Audited last as
 * `application.facts.updated` by the candidate, with the changed fields' names only (AGENTS.md 1.2).
 */
export const recordCandidateFactsAsSystem = (
  tx: Tx,
  workspaceId: string,
  target: { personId: string; jobId: string },
  facts: PracticalFactsInput,
  audit: Pick<AuditContract, 'record'>,
  now: () => Date = () => new Date(),
) =>
  recordCandidateFacts(
    {
      storeFor: practicalFactsStore,
      findForPersonAndJob: (t, w, personId, jobId) => intakeStore(t).findForPersonAndJob(w, personId, jobId),
      audit: (scope, { applicationId, jobId, personId, fields }) =>
        audit.record(
          { ...scope, actor: { type: 'candidate', id: personId } },
          {
            action: 'application.facts.updated',
            subject: { type: 'application', id: applicationId },
            after: { jobId, source: 'candidate', fields: fields.join(',') },
          },
        ),
      now,
    },
    { tx, workspaceId },
    target,
    facts,
  );

/**
 * A person's applications for a duplicate merge (AIV-P1-018): apps wire it into `createCandidates`, whose merge
 * authorises the change and calls it in the merge's transaction. Not authorised itself.
 */
export { applicationRecords };

/**
 * An application's person and job (AIV-P2-001): apps wire it into `createInterviews`, which authorises the job it
 * returns before writing anything. Not authorised itself.
 */
export { applicationStages, findApplication };

/**
 * Every application to a job with its person, merged ones included (AIV-P2-133): the web app names the candidates of the
 * job's exported audit trail with it, after `audit.export` on the job. Not authorised itself.
 */
export { applicationPeople };

/**
 * The demo seed's interviews (AIV-P1-114): moves an application the seed gave an interview to `interview`, as
 * `chooseForInterview` would, so the demo ranking never offers to choose them twice. Not authorised, and it writes no
 * audit entry: tools/seed records `application.stage_changed` itself when this returns true. tools/seed only.
 */
export const markInterviewStageForSeed = (tx: Tx, workspaceId: string, applicationId: string, from: Stage) =>
  intakeStore(tx).moveStage(workspaceId, applicationId, from, 'interview', { kind: 'system' });

/**
 * For the demo seed only (AIV-P2-160): an arrival it files with no batch is shown as held, as a real arrival would be.
 */
export const holdApplicationForSeed = (tx: Tx, workspaceId: string, applicationId: string) =>
  holdApplication(tx, workspaceId, applicationId);

/**
 * The worker job for the decisions module's `DecisionsRecorded.v1` (AIV-P2-012): moves each decided candidate's
 * application to "Round 2 shortlist" or "Not advanced" (a hold keeps its stage) and audits each move with the hiring
 * owner as actor and their reason, once per message id (`intake.inbox`). The event and the read of the pack's
 * decisions come from the worker's composition root, so intake needs no package edge to decisions (which depends on
 * intake through evidence). Nothing here contacts a candidate (AGENTS.md 1.5).
 */
export const createDecisionStageHandler = (config: {
  event: EventDefinition<{ packId: string; jobId: string; candidateId?: string }>;
  decisionsOf: DecisionStagePorts['decisionsOf'];
  audit: Pick<AuditContract, 'record'>;
}): Handler<{ packId: string; jobId: string; candidateId?: string }> => {
  const ports: DecisionStagePorts = {
    storeFor: intakeStore,
    decisionsOf: config.decisionsOf,
    auditStageChanged: (tx, workspaceId, { applicationId, candidateId, jobId, packId, from, to, decidedBy, note }) =>
      config.audit.record(
        { tx, workspaceId, actor: { type: 'user', id: decidedBy } },
        {
          action: 'application.stage_changed',
          subject: { type: 'application', id: applicationId },
          note,
          before: { stage: from },
          after: { stage: to, jobId, packId, candidateId },
        },
      ),
  };
  return {
    event: config.event,
    inbox,
    // Unique per handler: the first recording keeps its name, so messages it has seen stay seen.
    consumer: `intake.stage.${config.event.type === 'DecisionsRecorded.v1' ? 'decisions-recorded' : 'decision-changed'}`,
    handle: (tx, payload, envelope) => applyDecisions(ports, tx, envelope.workspaceId, payload),
  };
};

/**
 * Whether only this person's CV is read (AIV-P2-160), for the worker's arrival and CV parse jobs: a link, repository or
 * profile is then kept, not read. Locks their applications until commit.
 */
export const readPersonHeldAsSystem = (tx: Tx, workspaceId: string, personId: string) =>
  intakeStore(tx).personHeld(workspaceId, personId);

/** Every application still in play in the workspace, for the worker's re-map sweep (AIV-P1-744), as the system. */
export const readApplicationsInPlayAsSystem = applicationsInPlay;

/** The worker's application reads (AIV-P1-027): its fan-outs skip held applications (AIV-P2-160). */
export const createApplicationReads = (): ApplicationReads => ({
  jobsForCandidate: releasedJobsForCandidate,
  candidatesForJob: releasedCandidatesForJob,
  candidatesForJobs,
  submittedToClient,
});

/**
 * The job a candidate applied to, as the context may see it (AIV-P1-091): null when the candidate has no application on
 * it or the context cannot see the job. Other modules authorise a job-scoped read against this stored record, never
 * against the job id in the request.
 */
export const createCandidateJobResolver =
  (jobs: Pick<JobsContract, 'getJob'>) =>
  async (
    ctx: WorkspaceContext,
    candidateId: string,
    jobId: string,
  ): Promise<(JobResource & { stage: string; held: boolean }) | null> => {
    if (!(await jobsForCandidate(ctx.tx, ctx.workspaceId, candidateId)).includes(jobId)) return null;
    const job = await jobs.getJob(ctx, jobId);
    if (!job) return null;
    const application = await intakeStore(ctx.tx).findForPersonAndJob(ctx.workspaceId, candidateId, jobId);
    // The stage, so a command that adds or contacts can refuse a closed job (AIV-P1-478); `held`, so an evidence
    // request waits for the assessment (AIV-P2-160).
    return { jobId: job.id, clientId: job.clientId, stage: job.stage, held: application?.held === true };
  };

/**
 * The worker job for `SheetImportRequested.v1` (AIV-P1-103): reads an imported sheet's header row, or, once the
 * recruiter confirmed the mapping, its rows and their CV links. `readCleanFile` and `fetchCv` come from the files
 * composition (`createCleanFileReader`, `createCvLinkFetcher`), so intake needs no package edge to files. Nothing is
 * added to the job here: the recruiter confirms that. No sheet value is logged.
 */
export const createSheetImportHandler = (config: {
  readCleanFile: (
    tx: Tx,
    workspaceId: string,
    fileId: string,
  ) => Promise<{ purpose: string; contentType: string; data: Buffer } | 'pending' | 'rejected'>;
  fetchCv: SheetWorkerPorts['fetchCv'];
}): Handler<{ sheetImportId: string }> => {
  const ports: SheetWorkerPorts = {
    sheetStoreFor: sheetStore,
    readSheet: async (tx, workspaceId, fileId) => {
      const file = await config.readCleanFile(tx, workspaceId, fileId);
      // The web action starts an import only for a clean upload, so a pending one is a retry, not a refusal.
      if (file === 'pending') throw new Error('sheet upload not scanned yet');
      return file === 'rejected' || file.purpose !== 'candidate_sheet'
        ? 'unreadable'
        : readSheetCells(file.data, file.contentType);
    },
    fetchCv: config.fetchCv,
  };
  return {
    event: SheetImportRequestedV1,
    inbox,
    consumer: 'intake.sheet-import',
    holdsWhileCalling: true,
    handle: (tx, payload, envelope) => advanceSheetImport(ports, tx, envelope.workspaceId, payload.sheetImportId),
  };
};

/**
 * The ids of the files that arrived with an application to any of `jobIds` (a CV before evidence holds it, an attachment
 * that is not a CV), as the system reads them: the files module's reach for a recruiter in a group (ADR-029 point 11),
 * wired by the app with the jobs that recruiter sees (`workspaces.jobsInReach`). Not authorised itself.
 */
export { filesOnJobs as readFilesOnJobsAsSystem };

/**
 * The people a recruiter in a group reaches, for the candidates module (ADR-029 point 11): everyone with an
 * application on a job they see, each with those jobs and whether they are also on a job the recruiter does not see.
 * That last fact is read as the workspace and never names the other job. Null for anyone a group does not narrow.
 * shortcut: read on every call, and whole; cache it for the request or page it past a few thousand people on a
 * recruiter's jobs.
 */
export const createPeopleInReach =
  (workspaces: Pick<WorkspacesContract, 'jobsInReach'>): PeopleInReach =>
  async (ctx) => {
    const jobs = await workspaces.jobsInReach(ctx);
    if (!jobs) return null;
    const mine = new Map(jobs.map((job) => [job.jobId, job]));
    const rows = await asWholeWorkspace(ctx.tx, () =>
      applicationsOfPeopleOn(ctx.tx, ctx.workspaceId, [...mine.keys()]),
    );
    const found = new Map<string, ReachedPerson>();
    for (const { personId, jobId, receivedAt } of rows) {
      const person = found.get(personId) ?? { jobs: [], elsewhere: false, since: new Date(8.64e15) };
      const job = mine.get(jobId);
      if (job) {
        person.jobs.push(job);
        if (receivedAt < person.since) person.since = receivedAt;
      } else person.elsewhere = true;
      found.set(personId, person);
    }
    return found;
  };
