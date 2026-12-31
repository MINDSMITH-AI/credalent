// The worker host (ADR-002: composition only): the outbox relay (AIV-P0-014) and the queue consumers (AIV-P0-015),
// with health and readiness on an internal port.
import { placesFree } from './placesFree.ts';
import { createServer } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { initTelemetry } from '@credalent/observability/init';
import type { Tx } from '@credalent/db';
import { z } from 'zod';
import { mapsEvidence } from './mapping.ts';

const env = z
  .object({
    // Consumers sign in as aivera_app; without a password, with the identity in AZURE_CLIENT_ID (packages/db).
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    // The relay signs in as aivera_relay with its own identity, RELAY_CLIENT_ID (infra/modules/messaging.bicep).
    RELAY_DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    AZURE_CLIENT_ID: z.string().optional(),
    RELAY_CLIENT_ID: z.string().optional(),
    // Consecutive failed outbox sends before liveness and readiness report unhealthy (AIV-P1-706).
    OUTBOX_UNHEALTHY_AFTER: z.coerce.number().int().min(1).default(5),
    // The fully qualified namespace, `<name>.servicebus.windows.net`; Entra sign-in only (infra/modules/messaging.bicep).
    AZURE_SERVICE_BUS_NAMESPACE: z.string().min(1),
    APPLICATIONINSIGHTS_CONNECTION_STRING: z.string().optional(),
    // The web app's public address and OUTBOUND, both needed for the "something needs you" email (AIV-P2-183): off by
    // default, as the web app's (AIV-P1-165).
    OUTBOUND: z.enum(['on', 'off']).default('off'),
    APP_ORIGIN: z.url({ protocol: /^https?$/ }).optional(),
    APP_ENV: z.string().default('local'),
    // AIV-P2-182, AIV-P2-183: the 09:00 summary, set with the web app's own by one Bicep change. Unset, the worker sends
    // no summary and the web app sends each of the emails it would replace alone.
    NEEDS_YOU_SUMMARY: z.enum(['on', 'off']).default('off'),
    // Email (AIV-P0-017): the ACS endpoint, its verified-domain sender, and the send log's column key (Key Vault).
    ACS_ENDPOINT: z.url({ protocol: /^https$/ }),
    EMAIL_SENDER: z.email(),
    NOTIFICATIONS_ENCRYPTION_KEY: z.string().min(1),
    // GitHub evidence (AIV-P1-026): the GitHub App's id, PEM private key (Key Vault) and installation id; all or none.
    GITHUB_APP_ID: z.string().min(1).optional(),
    GITHUB_APP_PRIVATE_KEY: z.string().min(1).optional(),
    GITHUB_APP_INSTALLATION_ID: z.string().min(1).optional(),
    // Teams transcripts (AIV-P2-100, ADR-020): Credalent's Microsoft app, the web app's own two settings; both or none.
    // Without them a transcript asked for reads "could not be fetched".
    TEAMS_CLIENT_ID: z.uuid().optional(),
    TEAMS_CLIENT_SECRET: z.string().min(1).optional(),
    // Outlook folder reads (AIV-P2-174, docs/runbooks/outlook-import.md): opens the web app's sealed tokens.
    OUTLOOK_TOKEN_ENCRYPTION_KEY: z
      .string()
      .regex(/^[A-Za-z0-9+/]{43}=$/)
      .optional(),
    PORT: z.coerce.number().int().default(8080),
    // Uploads (AIV-P0-016): on and with the blob endpoint, the worker settles each upload from Defender's scan result.
    // Without either it never settles one, so uploads stay pending: fail closed (the worker never skips the scan).
    // shortcut: malware scanning off in dev (synthetic data, owner decision 20 Nov 2026); the pilot sets MALWARE_SCANNING=on
    MALWARE_SCANNING: z.enum(['on', 'off']).default('on'),
    // The catalogue draft eval (AIV-P2-048): `on` only where the `jobs` queue exists (infra/modules/messaging.bicep sets
    // it with the queue). Off, its requests stay unmapped in jobs.outbox, where an unmapped type fails alone: mapped to a
    // missing queue, every refused send would hold back the rest of the batch, RubricApproved.v1 included.
    CATALOGUE_EVAL: z.enum(['on', 'off']).default('off'),
    // `on` only where the `decisions` queue exists, set by the Bicep that creates it (AIV-P1-424).
    DECISIONS_QUEUE: z.enum(['on', 'off']).default('off'),
    // `on` only where the gpt-light deployment exists and its tasks passed the live eval on it (infra/modules/ai.bicep,
    // AIV-P1-791); off, every task runs on gpt-main.
    AI_LIGHT_DEPLOYMENT: z.enum(['on', 'off']).default('off'),
    AZURE_STORAGE_BLOB_URL: z.url({ protocol: /^https$/ }).optional(),
    // CV parsing and document reads (AIV-P1-025, AIV-P1-028): Document Intelligence on the AI resource, signed in with
    // AZURE_CLIENT_ID's identity. Set, with AZURE_STORAGE_BLOB_URL, the worker reads clean CVs and documents; the model
    // comes from AI_PROVIDER or AZURE_OPENAI_RESOURCE_NAME (packages/ai providerFromEnv).
    AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT: z.url({ protocol: /^https$/ }).optional(),
    // Evidence mapping (AIV-P1-027): the AI Foundry resource, called with the app identity; or AI_PROVIDER=fake in
    // local and dev (packages/ai providerFromEnv). Without either, evidence is recorded but not mapped.
    AZURE_OPENAI_RESOURCE_NAME: z.string().min(1).optional(),
    AI_PROVIDER: z.enum(['fake']).optional(),
    // The recruiter pilot (AIV-P2-094, ADR-023 point 1): on, the worker's feature guard holds nothing and no check is overage.
    PILOT_MODE: z.enum(['on', 'off']).default('on'),
    // The first Owners (AIV-P2-231, ADR-012 point 1), the web app's own secret: who the operator emails go to is the team
    // in the database and these. Unset, empty or invalid: nobody is an operator, so nobody is emailed.
    PLATFORM_OPERATOR_EMAILS: z.string().optional(),
  })
  .refine(
    (e) =>
      [e.GITHUB_APP_ID, e.GITHUB_APP_PRIVATE_KEY, e.GITHUB_APP_INSTALLATION_ID].every((v) => v === undefined) ||
      [e.GITHUB_APP_ID, e.GITHUB_APP_PRIVATE_KEY, e.GITHUB_APP_INSTALLATION_ID].every((v) => v !== undefined),
    'Set GITHUB_APP_ID, GITHUB_APP_PRIVATE_KEY and GITHUB_APP_INSTALLATION_ID together, or none of them',
  )
  .parse(process.env);

// Before the other imports, so their instrumentation is patched (packages/observability/src/init.ts).
initTelemetry('worker', env.APPLICATIONINSIGHTS_CONNECTION_STRING);

const { credentialFor } = await import('./credentials.ts');
const { claimLimit, createEntitlements, createEvidenceCheckMeterHandler, createInvoiceRun, createUsage } =
  await import('@credalent/billing/composition');
const { createFeatureGate, firstEvidenceCheck, holdEvidenceChecks, remindable } = await import('./featureGate.ts');
type MappingRequest = import('./featureGate.ts').MappingRequest;
const { ServiceBusClient } = await import('@azure/service-bus');
const { PersonCreatedV1, PersonErasedV1, PersonErasureRequestedV1 } = await import('@credalent/candidates');
const { aiServiceFromEnv, createAiClient, fakeService, providerFromEnv } = await import('@credalent/ai');
const { ASSESSMENT_QUEUE, createAssessmentHandlers, createGuideDrafter, createMatchReads, readAssessmentAsSystem } =
  await import('@credalent/assessment/composition');
const { createAudit } = await import('@credalent/audit/composition');
const {
  contactableAsSystem,
  personRecordsAsSystem,
  createCandidates,
  createContactRecorder,
  createPrivacyLapse,
  displayNamesInWorkspace,
  nameUnnamedPerson,
  readPersonAsSystem,
} = await import('@credalent/candidates/composition');
const {
  CvParseRequestedV1,
  DocumentReadRequestedV1,
  ContradictionResolvedV1,
  EvidenceMappedV1,
  EvidenceMappingFailedV1,
  EvidenceCodeReadingRequestedV1,
  EvidenceMappingRequestedV1,
  EvidenceRecordedV1,
  EvidenceRequestAnsweredV1,
  EvidenceRequestOpenedV1,
  EvidenceRequestQuietV1,
  EvidenceRequestSentV1,
  GitHubProfileExpandRequestedV1,
  LinkReadRequestedV1,
  RepositoryReadRequestedV1,
  RepositoryRefreshRequestedV1,
} = await import('@credalent/evidence');
const {
  createApplicationReceivedHandler,
  createReleasedReadsHandler,
  createMatchEvidence,
  createCodeReadingHandlers,
  createEvidenceMappingHandlers,
  createMappingRemapSweep,
  createEvidenceSearchHandler,
  createFileReadHandlers,
  createEvidence,
  createEvidenceRecords,
  createFollowUpHandlers,
  createNotDeliveredHandler,
  createLinkReadHandler,
  createProfileExpansionHandler,
  createRepositoryReadHandler,
  createRequestAnsweredHandler,
  readCheckedSinceAsSystem,
  readRequestAsSystem,
  recordMappingFailureAsSystem,
  createRepositoryRefreshHandler,
  EVIDENCE_QUEUE,
  readEvidenceChangesAsSystem,
  readEvidenceForJobAsSystem,
} = await import('@credalent/evidence/composition');
const { createIdentity } = await import('@credalent/identity/composition');
const { DecisionChangedV1, DecisionsRecordedV1, HireCompletedV1, PackMembersAddedV1, PackReadyV1 } =
  await import('@credalent/decisions');
const {
  createPackReminderSweep,
  createPackSummaryHandlers,
  latestDecisionAsSystem,
  shareWaitsAsSystem,
  PACK_SUMMARY_QUEUE,
  readDecisionsAsSystem,
} = await import('@credalent/decisions/composition');
const { InterviewCompletedV1, InterviewScheduledV1, MeetingSummarySubmittedV1, TeamsTranscriptRequestedV1 } =
  await import('@credalent/interviews');
const {
  createGuideHandlers,
  createInterviews,
  createSummaryHandlers,
  createTeamsTranscriptHandler,
  createTimesNotDeliveredHandler,
  createScorecardReminderSweep,
  createTranscriptPurgeJob,
  readDueScorecardsAsSystem,
  readInterviewAsSystem,
  readTimeOfferAsSystem,
  isInterviewerAsSystem,
  readInterviewJobAsSystem,
  readSubmittedRecommendationsAsSystem,
  SUMMARY_QUEUE,
} = await import('@credalent/interviews/composition');
const { createHireHandler, createInterviewHandlers, createPackReadyHandler, createShortlistHandler, INSIGHTS_QUEUE } =
  await import('@credalent/insights/composition');
const { ApplicationReceivedV1, ApplicationReleasedV1, OutlookSyncRequestedV1, SheetImportRequestedV1 } =
  await import('@credalent/intake');
const {
  applicationRecords,
  createApplicationReads,
  createChannelFileHandler,
  createIntake,
  findApplication,
  applicationStages,
  readPersonHeldAsSystem,
  createDecisionStageHandler,
  createSheetImportHandler,
  createOutlookSyncHandler,
  createOutlookSweep,
  OUTLOOK_SWEEP_MS,
  readApplicationsInPlayAsSystem,
  readApplicationIdAsSystem,
  readApplicationSourceAsSystem,
  readJobHasApplicationsAsSystem,
  readApplicationStageAsSystem,
} = await import('@credalent/intake/composition');
const {
  activeMemberAsSystem,
  canInterviewAsSystem,
  canSeeJobAsSystem,
  channelContextAsSystem,
  createAiTokenBudget,
  createOwnerChangeSweep,
  createSupportAccessSweep,
  createTeamImportPurge,
  createTeamInvitationHandler,
  recruitsAsSystem,
  createHeldMessages,
  accessRequestWaitsAsSystem,
  createWorkspaceDirectory,
  createWorkspaces,
  membersByRoleAsSystem,
  recruitersAsSystem,
  settingsAsSystem,
  timeZoneAsSystem,
  workspaceNameAsSystem,
} = await import('@credalent/workspaces/composition');
const { TeamInvitationRequestedV1 } = await import('@credalent/workspaces');
const {
  CatalogueEvalRequestedV1,
  JobCodeReadingOnV1,
  JobReopenedV1,
  JobPublishedV1,
  JobUnpublishedV1,
  RubricApprovedV1,
  RubricSubmittedV1,
} = await import('@credalent/jobs');
const {
  CATALOGUE_EVAL_QUEUE,
  createApprovedRubricReads,
  createCatalogueEvalHandler,
  readCodeReadingOnAsSystem,
  createCatalogueEditor,
  createJobs,
  createListingModeration,
  createSkillReview,
  readJobAsSystem,
  readRubricApproverAsSystem,
  readJobDomainAsSystem,
  readJobHiringOwnerAsSystem,
} = await import('@credalent/jobs/composition');
const { evaluateCatalogue, runBudget } = await import('@credalent/ai/evals');
const { EmailNotDeliveredV1, EmailQueuedV1 } = await import('@credalent/notifications');
const {
  createEmailHandler,
  createUnsentEmailSweep,
  createInboxHandlers,
  createCandidateNotificationPurge,
  createNeedsYouSweep,
  createOperatorBellMail,
  createNotificationPurge,
  closeNotifications,
  handOverBell,
  createMessageSweep,
  createPreparedQueue,
  createReminderQueue,
  createScorecardDueSweep,
  NOTIFICATIONS_QUEUE,
} = await import('@credalent/notifications/composition');
const { FileCleanV1, FileRejectedV1 } = await import('@credalent/files');
const {
  createBlobStore,
  createCleanFileReader,
  createStepsCleanFileReader,
  createCvLinkFetcher,
  createFiles,
  readFilePurposeAsSystem,
  readFileStateAsSystem,
  SCAN_RESULTS_QUEUE,
} = await import('@credalent/files/composition');
const { createDb, isReachable, POOLS, withWorkspace } = await import('@credalent/db');
const { createConsumer, decide, limiter } = await import('@credalent/db/consumer');
const { createRelay } = await import('@credalent/db/relay');
const { pruneMessages, WORKSPACE_OUTBOXES } = await import('@credalent/db/retention');
const { dbFields, log } = await import('@credalent/observability');
const { PlanChangedV1 } = await import('@credalent/billing');
const {
  acknowledgeUnhandled,
  createScheduler,
  DECISIONS_QUEUE,
  openReceiver,
  releaseSender,
  subscribe,
  systemConsumer,
  UNHANDLED_QUEUE,
} = await import('./serviceBus.ts');
const { createLiveness } = await import('./liveness.ts');
const { createOutboxBus } = await import('./outboxBus.ts');
const { createRelayLoop } = await import('./relayLoop.ts');
const { createPersonErasureHandlers } = await import('./erasure.ts');
const { createSupportPurge, openSupportRequests, problemWorkspaces } = await import('@credalent/support/composition');
const { operatorEmailsOf } = await import('@credalent/ops');
const { bellEmailSweep, createApprovals, createBellSettings, createRoleRequests, operatorsInForce } =
  await import('@credalent/ops/composition');

// The module schemas with an outbox table, and each event type's queue (the consuming module's). A publishing module's
// ticket adds its schema, its events and their queue (infra/modules/messaging.bicep).
// shortcut: `files` (FileClean.v1, FileRejected.v1) is left out until something consumes them (CV parsing, AIV-P1-025):
// its events wait unsent in files.outbox rather than retry with no queue; that ticket adds the schema and the mapping.
const githubApp = env.GITHUB_APP_ID && env.GITHUB_APP_PRIVATE_KEY && env.GITHUB_APP_INSTALLATION_ID;
// Each evidence integration's events are mapped only when its consumer runs: an event with no handler is dead-lettered
// on arrival, while an unmapped one waits in its outbox (retried by the relay) until the owner configures it.
const fileReading = Boolean(env.AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT && env.AZURE_STORAGE_BLOB_URL);
// shortcut: `files` (FileClean.v1, FileRejected.v1) is relayed only with file reading, their one consumer (AIV-P1-025).
// `interviews` is relayed for MeetingSummarySubmitted.v1 (AIV-P1-115), InterviewScheduled.v1 (the guide, AIV-P2-003,
// and insights) and InterviewCompleted.v1 (insights, AIV-P2-024).
// `decisions` is relayed for PackReady.v1 and PackMembersAdded.v1, the pack summaries (AIV-P2-011), and for
// DecisionsRecorded.v1, the stage change in intake (AIV-P2-012).
// Where the daily pruning looks (AIV-P1-425): every workspace-scoped outbox and inbox. The candidate-account outboxes
// are not pruned (packages/db accountOutboxTable).
const MESSAGE_SCHEMAS = {
  outboxes: WORKSPACE_OUTBOXES,
  inboxes: [
    'assessment',
    'billing',
    'candidates',
    'decisions',
    'evidence',
    'insights',
    'intake',
    'interviews',
    'jobs',
    'notifications',
    'workspaces',
  ],
};
const OUTBOXES = [
  'candidates',
  'jobs',
  'intake',
  'evidence',
  'notifications',
  'interviews',
  'decisions',
  ...(fileReading ? ['files'] : []),
  // Last, so a fault in one schema never holds back the recruiter outboxes above it.
  'candidate_accounts',
  'billing',
  'workspaces',
];
// Evidence mapping (AIV-P1-027) consumes evidence and rubric changes when the worker has a model and the evidence queue
// has its consumer (the GitHub App or file reading, below), and its EvidenceMapped.v1 is scored on `assessment`;
// otherwise they go to `assessment` directly (AIV-P1-031), so the evidence queue never receives an event nothing handles.
const model = env.AZURE_OPENAI_RESOURCE_NAME !== undefined || env.AI_PROVIDER === 'fake';
const mapping = mapsEvidence({ model, githubApp: !!githubApp, fileReading });
const catalogueEval = model && env.CATALOGUE_EVAL === 'on';
// The code reading (AIV-P1-194) needs the reader app, mapping (to re-score) and the Python AI service, which the fake
// provider stands in for locally and in tests.
const aiService = aiServiceFromEnv(process.env);
const codeReading = mapping && !!githubApp && (!!aiService || env.AI_PROVIDER === 'fake');
// Set by the same apply that creates the queue (infra/modules/worker.bicep); without it they stay on the pack
// summaries' queue, so a release before the apply stalls nothing.
const decisionsQueue = env.DECISIONS_QUEUE === 'on' ? DECISIONS_QUEUE : PACK_SUMMARY_QUEUE;
const QUEUES: Record<string, string> = {
  // Nothing handles a new person yet: completed on arrival by `acknowledgeUnhandled`, its row kept in candidates.outbox.
  [PersonCreatedV1.type]: UNHANDLED_QUEUE,
  // An approved deletion request (AIV-P1-406): every erasure participant erases the person. Always consumed.
  [PersonErasureRequestedV1.type]: decisionsQueue,
  // One participant's report: the request's progress is stored with it, so nothing consumes this yet.
  [PersonErasedV1.type]: UNHANDLED_QUEUE,
  // shortcut: nothing consumes a withdrawn consent yet (a withdrawn application moves its stage directly, AIV-P3-014), so
  // it is completed on arrival; its row stays in candidate_accounts.outbox. A consumer of its own maps it to its queue.
  // The type is a literal: the worker is a recruiter app and may not import candidate-accounts (ADR-009).
  'ConsentWithdrawn.v1': UNHANDLED_QUEUE,
  // shortcut: nothing consumes a changed Plus yet (AIV-P4-005), so it is completed on arrival; the portfolio address
  // hold (AIV-P4-007) maps it to its own queue.
  [PlanChangedV1.type]: UNHANDLED_QUEUE,
  [RubricApprovedV1.type]: mapping ? EVIDENCE_QUEUE : ASSESSMENT_QUEUE,
  // A reopened job's applicants are mapped or scored with what it missed while closed (AIV-P1-747).
  [JobReopenedV1.type]: mapping ? EVIDENCE_QUEUE : ASSESSMENT_QUEUE,
  [EvidenceRecordedV1.type]: mapping ? EVIDENCE_QUEUE : ASSESSMENT_QUEUE,
  // A person picked a held application (AIV-P2-160): kept reads are queued, and it is mapped or scored.
  [ApplicationReleasedV1.type]: mapping ? EVIDENCE_QUEUE : ASSESSMENT_QUEUE,
  // Only with mapping: no handler otherwise, so it waits in evidence.outbox rather than dead-letter.
  ...(mapping && { [EvidenceMappingRequestedV1.type]: EVIDENCE_QUEUE }),
  [EvidenceMappedV1.type]: ASSESSMENT_QUEUE,
  [EvidenceMappingFailedV1.type]: ASSESSMENT_QUEUE,
  [ContradictionResolvedV1.type]: ASSESSMENT_QUEUE,
  // A pasted meeting summary to analyse (AIV-P1-115): always consumed; with no model its summary is marked "could not
  // be analysed" instead of waiting for ever.
  [MeetingSummarySubmittedV1.type]: SUMMARY_QUEUE,
  // A Teams transcript to fetch (AIV-P2-100): always consumed; with no Microsoft app it is marked "could not be fetched".
  [TeamsTranscriptRequestedV1.type]: SUMMARY_QUEUE,
  // A pack's members to summarise (AIV-P2-011): always consumed; with no model each is stored "Summary unavailable".
  [PackReadyV1.type]: PACK_SUMMARY_QUEUE,
  [PackMembersAddedV1.type]: PACK_SUMMARY_QUEUE,
  // A hiring owner's recorded decisions (AIV-P2-012): intake moves each decided candidate's stage. Always consumed.
  [DecisionsRecordedV1.type]: decisionsQueue,
  // A held candidate's final decision (AIV-P1-515): the insights read model only, so no stage moves.
  [DecisionChangedV1.type]: decisionsQueue,
  // A recorded hire (AIV-P2-032): the insights read model counts it. Always consumed.
  [HireCompletedV1.type]: decisionsQueue,
  // A recruiter's sheet import (AIV-P1-103): read and its CV links fetched wherever there is Blob storage to read it from
  // and store the CVs in; otherwise its requests wait in intake.outbox.
  // shortcut: on the pack summaries' queue, which every environment has; move it to an `intake` queue
  // (infra/modules/messaging.bicep) when imports need their own throughput.
  ...(env.AZURE_STORAGE_BLOB_URL && { [SheetImportRequestedV1.type]: PACK_SUMMARY_QUEUE }),
  // A linked Outlook folder's reads (AIV-P2-174), which store the attachments, so the same condition and queue.
  ...(env.AZURE_STORAGE_BLOB_URL && { [OutlookSyncRequestedV1.type]: PACK_SUMMARY_QUEUE }),
  // shortcut: nothing consumes these yet (applying from the candidate site is AIV-P3-008), so they are completed on
  // arrival like PersonCreated.v1 above; that ticket's consumer maps them to its own queue.
  [JobPublishedV1.type]: UNHANDLED_QUEUE,
  [JobUnpublishedV1.type]: UNHANDLED_QUEUE,
  // Interviews scheduled and held, counted by the insights read model (AIV-P2-024), and a scheduled interview's guide
  // (AIV-P2-003; with no model it is stored "could not be generated"): one queue, so createConsumer runs both handlers.
  // Always consumed.
  [InterviewScheduledV1.type]: INSIGHTS_QUEUE,
  [InterviewCompletedV1.type]: INSIGHTS_QUEUE,
  [EmailQueuedV1.type]: NOTIFICATIONS_QUEUE,
  // One person of a confirmed list to invite (AIV-P2-211): always consumed.
  // shortcut: on the emails' queue, which every environment has, as each makes one email; move it to a `workspaces`
  // queue (infra/modules/messaging.bicep) when the module publishes anything heavier.
  [TeamInvitationRequestedV1.type]: NOTIFICATIONS_QUEUE,
  // An email that was not delivered (AIV-P1-170): the evidence module marks its request "Not delivered", and the
  // interviews module its offer of times (AIV-P1-312). Always consumed, as the follow-ups keep the evidence queue's
  // consumer running everywhere.
  [EmailNotDeliveredV1.type]: EVIDENCE_QUEUE,
  // The catalogue draft eval (AIV-P2-048) runs only with a model and CATALOGUE_EVAL=on; otherwise its requests wait in
  // jobs.outbox, and the page says the run could not run once it times out.
  ...(catalogueEval && { [CatalogueEvalRequestedV1.type]: CATALOGUE_EVAL_QUEUE }),
  // The code reading turned on for a job, and each reading asked for (AIV-P1-194): otherwise they wait in their outboxes.
  ...(codeReading && {
    [JobCodeReadingOnV1.type]: EVIDENCE_QUEUE,
    [EvidenceCodeReadingRequestedV1.type]: EVIDENCE_QUEUE,
  }),
  ...(githubApp && {
    [RepositoryReadRequestedV1.type]: EVIDENCE_QUEUE,
    [RepositoryRefreshRequestedV1.type]: EVIDENCE_QUEUE,
    [GitHubProfileExpandRequestedV1.type]: EVIDENCE_QUEUE,
  }),
  // Arrivals queue repository reads (AIV-P1-076) and CV parses (AIV-P1-079), which wait in evidence.outbox until their
  // integration is configured; always consumed, as the recruiters are told of every new CV (AIV-P2-179).
  [ApplicationReceivedV1.type]: EVIDENCE_QUEUE,
  // A candidate's sent answers become evidence (AIV-P1-042), and whoever asked is told (AIV-P2-179): always consumed.
  [EvidenceRequestAnsweredV1.type]: EVIDENCE_QUEUE,
  // A scoring guide sent to its hiring owner, who is told (AIV-P2-179): the pack summaries' queue, as above.
  [RubricSubmittedV1.type]: PACK_SUMMARY_QUEUE,
  // CV parsing and document reads (AIV-P1-025, AIV-P1-028): each waits for its file's scan; a clean file runs it, a
  // rejected one ends it.
  ...(fileReading && {
    [CvParseRequestedV1.type]: EVIDENCE_QUEUE,
    [DocumentReadRequestedV1.type]: EVIDENCE_QUEUE,
    // Link reads (AIV-P1-077) are switched on with the other evidence reads.
    [LinkReadRequestedV1.type]: EVIDENCE_QUEUE,
    [FileCleanV1.type]: EVIDENCE_QUEUE,
    [FileRejectedV1.type]: EVIDENCE_QUEUE,
  }),
  // A sent request's automatic follow-ups (AIV-P1-040): always consumed, as the quiet flag needs no email.
  [EvidenceRequestSentV1.type]: EVIDENCE_QUEUE,
  // shortcut: nothing consumes a request's other outcomes yet, so they are completed on arrival like PersonCreated.v1;
  // My desk (AIV-P2-017) reads the request's status, and a consumer of its own maps them.
  [EvidenceRequestOpenedV1.type]: UNHANDLED_QUEUE,
  [EvidenceRequestQuietV1.type]: UNHANDLED_QUEUE,
};
// Types a feature that is off here leaves unmapped: their rows wait in the outbox for it, never parked (AIV-P1-425).
const waits = new Set(
  [
    EvidenceMappingRequestedV1,
    SheetImportRequestedV1,
    OutlookSyncRequestedV1,
    CatalogueEvalRequestedV1,
    JobCodeReadingOnV1,
    EvidenceCodeReadingRequestedV1,
    RepositoryReadRequestedV1,
    RepositoryRefreshRequestedV1,
    GitHubProfileExpandRequestedV1,
    CvParseRequestedV1,
    DocumentReadRequestedV1,
    LinkReadRequestedV1,
    FileCleanV1,
    FileRejectedV1,
  ]
    .map((event) => event.type)
    .filter((type) => !QUEUES[type]),
);

const stop = new AbortController();
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => stop.abort());
const now = () => new Date();

// Two pools on the app login, which the web app and a second revision during a deploy share (POOLS in packages/db):
// fewer connections than messages in flight, so a delivery waits its turn. Whatever a delivery needs while it holds one
// (the AI budget, a member's name, a fetched CV's row) and the readiness probe use `sideDb`, never `appDb`, so deliveries
// cannot wait for each other for ever (AIV-P1-552).
const sideDb = createDb(env.DATABASE_URL, { max: POOLS.worker.side, acquireTimeoutMs: 10_000 });
const appDb = createDb(env.DATABASE_URL, {
  max: POOLS.worker.main,
  // A transaction that waits this long for a connection fails and retries, rather than queueing for ever (AIV-P1-421).
  // Ten such deliveries and their back-off take 7.5 minutes, so a stuck queue dead-letters, and alerts, within 10.
  acquireTimeoutMs: 30_000,
  side: sideDb,
});
// The handlers that still call a model, GitHub, a page or Blob storage while they hold their transaction share one slot
// fewer than the pool has connections, over every queue, so the last connection always comes free for the rest. The
// Outlook folder read takes one only for each file it stores.
const slots = limiter(POOLS.worker.main - 1, stop.signal);
const scanning = env.MALWARE_SCANNING === 'on' && env.AZURE_STORAGE_BLOB_URL;
// Two connections: the readiness probe must not wait behind a relay pass held up by a Service Bus timeout.
const relayDb = createDb(env.RELAY_DATABASE_URL, {
  max: 2,
  ...(env.RELAY_CLIENT_ID && { clientId: env.RELAY_CLIENT_ID }),
});
// Two identities: Data Sender for the relay's, Data Receiver for the app's (infra/modules/messaging.bicep).
// One quick try per send: the relay retries with its own back-off, and a long SDK retry would hold the claimed rows.
const relayCredential = credentialFor(env.RELAY_CLIENT_ID);
const outboxBus = createOutboxBus(
  () =>
    new ServiceBusClient(env.AZURE_SERVICE_BUS_NAMESPACE, relayCredential, {
      retryOptions: { maxRetries: 0, timeoutInMs: 10_000 },
    }),
  env.OUTBOX_UNHEALTHY_AFTER,
);
const appCredential = credentialFor(env.AZURE_CLIENT_ID);
// One AI client for the process, so every handler feeds the same circuit breaker (AIV-P1-423). Built on first use: a
// process with no model never needs a provider. The catalogue eval keeps its own, for its own budget.
let shared: ReturnType<typeof createAiClient> | undefined;
const sharedAi = () => {
  if (shared) return shared;
  const provider = providerFromEnv(process.env, appCredential);
  shared = createAiClient({
    provider,
    budget: createAiTokenBudget(sideDb),
    service: aiService ?? (env.AI_PROVIDER === 'fake' ? fakeService(provider) : undefined),
    light: env.AI_LIGHT_DEPLOYMENT === 'on',
  });
  return shared;
};
const appBus = new ServiceBusClient(env.AZURE_SERVICE_BUS_NAMESPACE, appCredential);

const { identifiersOf } = await import('./identifiers.ts');

// The jobs a person applied to, and those a match run is checking them for (AIV-P2-021): both say what to read. Only the
// run itself maps the latter.
const jobsForCandidate = async (...args: Parameters<ReturnType<typeof createApplicationReads>['jobsForCandidate']>) => [
  ...new Set([
    ...(await createApplicationReads().jobsForCandidate(...args)),
    ...(await createMatchReads(now).jobsBeingMatched(...args)),
  ]),
];

// New evidence never re-scores a closed job (AIV-P1-747), and a match run stops on one (AIV-P2-021).
const jobOpen = async (...args: Parameters<typeof readJobAsSystem>) =>
  (await readJobAsSystem(...args))?.stage !== 'closed';

// Rate-limited reads and AI work held back by the daily budget are scheduled with the relay's sender: the worker-only
// identity holding Data Sender (infra/modules/messaging.bicep); the app identity, shared with the web app, stays receive-only.
const scheduler = createScheduler(outboxBus.senderFor);
// Each queue's handlers, exported by the consuming module's infrastructure. A consuming module's ticket adds its queue.
// shortcut: nothing consumes `candidates` yet, so PersonCreated.v1 dead-letters after its 14-day TTL and raises the dead-letter alert; add its consumer or drop the mapping with the first candidates handler (duplicate merge, AIV-P1-018, runs in the request and needs none)
const CONSUMERS: Record<string, Parameters<typeof createConsumer>[0]['handlers']> = {
  [NOTIFICATIONS_QUEUE]: [
    createEmailHandler({
      encryptionKey: env.NOTIFICATIONS_ENCRYPTION_KEY,
      now,
      // AIV-P2-075: an email about an application goes only while it stands.
      recheck: {
        requestCandidate: async (tx, workspaceId, requestId) =>
          (await readRequestAsSystem(tx, workspaceId, requestId))?.candidateId ?? null,
        decision: latestDecisionAsSystem,
        shareWaits: shareWaitsAsSystem,
        stage: async (tx, workspaceId, personId, jobId) =>
          (await readApplicationStageAsSystem(tx, workspaceId, personId, jobId))?.stage ?? null,
        person: contactableAsSystem,
        records: personRecordsAsSystem,
        requestWaits: async (tx, workspaceId, requestId) =>
          (await readRequestAsSystem(tx, workspaceId, requestId))?.status === 'answered',
        requestAsks: async (tx, workspaceId, requestId) =>
          ['sent', 'opened'].includes((await readRequestAsSystem(tx, workspaceId, requestId))?.status ?? ''),
        jobStage: async (tx, workspaceId, jobId) => (await readJobAsSystem(tx, workspaceId, jobId))?.stage ?? null,
        supportAccessWaits: (tx, workspaceId, accessId, userId) =>
          accessRequestWaitsAsSystem(tx, workspaceId, accessId, userId, now()),
        member: async (tx, workspaceId, userId, jobId) => {
          if (!jobId) return activeMemberAsSystem(tx, workspaceId, userId);
          const job = await readJobAsSystem(tx, workspaceId, jobId);
          return !!job && canSeeJobAsSystem(tx, workspaceId, userId, { jobId, clientId: job.clientId });
        },
      },
      acs: {
        endpoint: env.ACS_ENDPOINT,
        senderAddress: env.EMAIL_SENDER,
        // The app identity holds the email sender role on the ACS resource (infra/modules/communication.bicep).
        token: async () => {
          const token = await appCredential.getToken('https://communication.azure.com/.default');
          if (!token) throw new Error('No Entra token for Azure Communication Services');
          return token.token;
        },
      },
    }),
  ],
  // Scores candidates when their mapped evidence or the job's approved rubric changes (AIV-P1-031), and makes each
  // stored result's first pass (AIV-P1-020).
  [ASSESSMENT_QUEUE]: createAssessmentHandlers({
    audit: createAudit(appDb, now),
    ...createApprovedRubricReads(),
    evidenceForJob: readEvidenceForJobAsSystem,
    applications: createApplicationReads(),
    match: {
      evidence: createMatchEvidence(now),
      candidatesForJobs: createApplicationReads().candidatesForJobs,
    },
    jobOpen,
    released: ApplicationReleasedV1,
    scheduler,
    ai: model ? sharedAi() : undefined,
    identifiersOf,
    now,
  }),
};
// Evidence checks against the monthly quota (AIV-P5-045), one per application: a second handler of EvidenceMapped.v1,
// after assessment's, in a transaction of its own, so it never delays or changes a score.
(CONSUMERS[ASSESSMENT_QUEUE] ??= []).push(
  createEvidenceCheckMeterHandler({
    event: EvidenceMappedV1,
    pilot: env.PILOT_MODE === 'on',
    timeZoneOf: timeZoneAsSystem,
    now,
  }) as (typeof CONSUMERS)[string][number],
);
// The catalogue draft eval (AIV-P2-048, ADR-013 point 12): the golden sets live against this environment's deployment,
// each run within liveTokenCap and the platform eval budget's tokens left today, never a workspace's budget.
if (catalogueEval)
  CONSUMERS[CATALOGUE_EVAL_QUEUE] = [
    createCatalogueEvalHandler({
      now,
      evaluate: async (keys, tokensLeftToday) => {
        const budget = runBudget(tokensLeftToday);
        const ai = createAiClient({
          provider: providerFromEnv(process.env, appCredential),
          budget,
          light: env.AI_LIGHT_DEPLOYMENT === 'on',
        });
        return { ...(await evaluateCatalogue(ai, keys)), tokens: budget.used() };
      },
    }),
  ];
// The evidence handlers share the queue, each registered with its reader: an unknown event type is dead-lettered.
const evidenceHandlers: NonNullable<(typeof CONSUMERS)[string]> = [];
// This month's evidence checks (AIV-P5-045), for the guard's quota.
const usage = createUsage(sideDb, {
  pilot: env.PILOT_MODE === 'on',
  timeZoneOf: timeZoneAsSystem,
  now,
});
// Whether this mapping is an application's first evidence check, the only kind the quota holds.
const firstCheck = firstEvidenceCheck({
  applicationOf: (workspaceId, candidateId, jobId) =>
    withWorkspace(sideDb, workspaceId, (tx) => readApplicationStageAsSystem(tx, workspaceId, candidateId, jobId)),
  checkedSince: (workspaceId, candidateId, jobId, since) =>
    withWorkspace(sideDb, workspaceId, (tx) => readCheckedSinceAsSystem(tx, workspaceId, candidateId, jobId, since)),
  counted: (workspaceId, applicationId) => usage.counted(workspaceId, 'evidence.checks', applicationId),
});
// The feature guard (AIV-P5-043): asked at job intake, on the side pool, with no memo, so a changed plan applies to the
// next message.
const gate = createFeatureGate({
  entitlements: createEntitlements(sideDb, { pilot: env.PILOT_MODE === 'on', now }),
  used: { 'evidence.checks': (workspaceId) => usage.usedThisMonth(workspaceId, 'evidence.checks') },
  later: (envelope, at) => scheduler.schedule(EVIDENCE_QUEUE, envelope, at),
  now,
});
// The meeting-summary analysis (AIV-P1-115, AIV-P2-097) proposes ratings a person may fill the scorecard draft with; it
// applies nothing.
// Names are read only to remove them from the summary before the model sees it.
const identity = createIdentity(appDb, { trustedIssuer: 'worker: reads display names only' });
(CONSUMERS[SUMMARY_QUEUE] ??= []).push(
  ...createSummaryHandlers({
    ai: model ? sharedAi() : undefined,
    ...createApprovedRubricReads(),
    identifiersOf,
    memberName: async (userId) => (await identity.getUser(userId))?.displayName ?? null,
    scheduler,
    now,
  }),
);
// A Teams call's transcript (AIV-P2-100), asked of Graph between short transactions; it changes no score or rating.
(CONSUMERS[SUMMARY_QUEUE] ??= []).push(
  createTeamsTranscriptHandler({
    settings:
      env.TEAMS_CLIENT_ID && env.TEAMS_CLIENT_SECRET
        ? { clientId: env.TEAMS_CLIENT_ID, clientSecret: env.TEAMS_CLIENT_SECRET }
        : undefined,
    teamsTenant: async (tx, workspaceId) =>
      (await settingsAsSystem(tx, workspaceId)).teamsTranscripts?.tenantId ?? null,
    now,
  }),
);
// The interview guide (AIV-P2-003): questions and an optional live task per evidence gap, stored once when the
// interview gets its time. Guidance for the interviewer: it changes no score, stage or status.
(CONSUMERS[SUMMARY_QUEUE] ??= []).push(
  ...createGuideHandlers({
    draftGuide: createGuideDrafter({
      ai: model ? sharedAi() : undefined,
      ...createApprovedRubricReads(),
      evidence: readEvidenceForJobAsSystem,
      changes: readEvidenceChangesAsSystem,
      jobOf: readJobDomainAsSystem,
      identifiersOf,
    }),
    audit: createAudit(appDb, now),
    now,
  }),
);
// The decision pack's cited strengths, risks, Round 1 finding and recommendation per member (AIV-P2-011): written once
// when the member joins, never inside the page's request. It recommends only; it moves no stage.
(CONSUMERS[PACK_SUMMARY_QUEUE] ??= []).push(
  ...createPackSummaryHandlers({
    ai: model ? sharedAi() : undefined,
    ...createApprovedRubricReads(),
    snapshot: readAssessmentAsSystem,
    evidence: readEvidenceForJobAsSystem,
    recommendations: (tx, workspaceId, candidateId, jobId) =>
      readSubmittedRecommendationsAsSystem(tx, workspaceId, candidateId, jobId, now()),
    identifiersOf,
    scheduler,
    now,
  }),
);
// The stage after a recorded decision (AIV-P2-012), or a Hold's final one (AIV-P1-515): "Round 2 shortlist" or "Not
// advanced", audited as the hiring owner's.
(CONSUMERS[PACK_SUMMARY_QUEUE] ??= []).push(
  createDecisionStageHandler({
    event: DecisionsRecordedV1,
    decisionsOf: readDecisionsAsSystem,
    audit: createAudit(appDb, now),
  }),
  createDecisionStageHandler({
    event: DecisionChangedV1,
    decisionsOf: readDecisionsAsSystem,
    audit: createAudit(appDb, now),
  }),
);
// The insights read models (AIV-P2-024): interviews and recorded shortlist decisions, as opaque ids, for the metrics on
// Main and Desk. The shortlist job runs on the decisions event's own queue, beside intake's stage job.
(CONSUMERS[INSIGHTS_QUEUE] ??= []).push(
  ...createInterviewHandlers({
    scheduled: InterviewScheduledV1,
    completed: InterviewCompletedV1,
    interviewJobOf: readInterviewJobAsSystem,
    heldByHiringOwner: async (tx, workspaceId, interviewId, jobId) =>
      isInterviewerAsSystem(tx, workspaceId, interviewId, await readJobHiringOwnerAsSystem(tx, workspaceId, jobId)),
  }),
);
// Packs made ready (time to decision, AIV-P2-026) and recorded hires (AIV-P2-032) on the decisions events' own queue.
(CONSUMERS[PACK_SUMMARY_QUEUE] ??= []).push(
  createShortlistHandler({
    event: DecisionsRecordedV1,
    decisionsOf: readDecisionsAsSystem,
    hiringOwnerOf: readJobHiringOwnerAsSystem,
  }),
  createShortlistHandler({
    event: DecisionChangedV1,
    decisionsOf: readDecisionsAsSystem,
    hiringOwnerOf: readJobHiringOwnerAsSystem,
  }),
  createPackReadyHandler({ event: PackReadyV1 }),
  createHireHandler({ event: HireCompletedV1, applicationOf: readApplicationIdAsSystem }),
);
// Erasing a person across modules once a person approved the request (AIV-P1-406), each participant once per request.
(CONSUMERS[PACK_SUMMARY_QUEUE] ??= []).push(
  ...createPersonErasureHandlers({
    blobs: env.AZURE_STORAGE_BLOB_URL
      ? createBlobStore({ url: env.AZURE_STORAGE_BLOB_URL, credential: appCredential })
      : undefined,
    audit: createAudit(appDb, now),
    now,
  }),
);
// The sheet import's steps (AIV-P1-103): its header row, then its rows and their CV links, each fetched behind the SSRF
// guard into quarantine for Defender's scan. Nothing is added to a job here; the recruiter confirms that.
if (env.AZURE_STORAGE_BLOB_URL) {
  const blobs = createBlobStore({ url: env.AZURE_STORAGE_BLOB_URL, credential: appCredential });
  (CONSUMERS[PACK_SUMMARY_QUEUE] ??= []).push(
    createSheetImportHandler({
      readCleanFile: createCleanFileReader(blobs),
      fetchCv: createCvLinkFetcher({ db: appDb, blobs, malwareScanning: env.MALWARE_SCANNING === 'on', now }),
    }),
  );
}
if (mapping)
  evidenceHandlers.push(
    ...holdEvidenceChecks(
      gate,
      createEvidenceMappingHandlers({
        ai: sharedAi(),
        ...createApprovedRubricReads(),
        applications: createApplicationReads(),
        jobOpen,
        applicationOf: readApplicationStageAsSystem,
        readPerson: readPersonAsSystem,
        // A run takes at most three quarters of the day's budget (AIV-P2-021).
        matchBudgetSpent: async (workspaceId) => {
          const { spent, limit } = await createAiTokenBudget(sideDb).spentToday(
            workspaceId,
            now().toISOString().slice(0, 10),
          );
          return spent >= limit * 0.75;
        },
        matchWaiting: createMatchReads(now).waitingForModel,
        scheduler,
        now,
        // A new evidence check waits at the quota; nothing already assessed changes (ADR-023 point 5).
      }),
      {
        uses: (workspaceId, payload) => firstCheck(workspaceId, payload as MappingRequest),
        lost: (workspaceId, payload) =>
          withWorkspace(sideDb, workspaceId, (tx) => {
            const { candidateId, jobId } = payload as MappingRequest;
            return recordMappingFailureAsSystem(tx, workspaceId, candidateId, jobId, now());
          }),
      },
    ),
  );
else
  log.warn(
    'Evidence mapping off: it needs an AI model and the GitHub App or file reading; evidence is recorded but not mapped',
  );
// Evidence by meaning (AIV-P1-162): each recorded item is indexed for the top-bar search in its own job, on whichever
// queue EvidenceRecorded.v1 goes to. With no model nothing is indexed and the search's Evidence group says so.
if (model)
  (mapping ? evidenceHandlers : (CONSUMERS[ASSESSMENT_QUEUE] ??= [])).push(
    createEvidenceSearchHandler({
      db: appDb,
      ai: sharedAi(),
      readPerson: readPersonAsSystem,
      now,
    }) as (typeof evidenceHandlers)[number],
  );
// The reads kept while a person was held (AIV-P2-160), on whichever queue ApplicationReleased.v1 goes to.
(mapping ? evidenceHandlers : (CONSUMERS[ASSESSMENT_QUEUE] ??= [])).push(
  createReleasedReadsHandler({ now }) as (typeof evidenceHandlers)[number],
);
evidenceHandlers.push(
  createApplicationReceivedHandler({
    readArrival: readApplicationSourceAsSystem,
    readPerson: readPersonAsSystem,
    readFilePurpose: readFilePurposeAsSystem,
    personHeld: readPersonHeldAsSystem,
    now,
  }),
  createRequestAnsweredHandler({ now, readPerson: readPersonAsSystem }),
);
if (env.GITHUB_APP_ID && env.GITHUB_APP_PRIVATE_KEY && env.GITHUB_APP_INSTALLATION_ID) {
  const github = {
    appId: env.GITHUB_APP_ID,
    privateKey: env.GITHUB_APP_PRIVATE_KEY,
    installationId: env.GITHUB_APP_INSTALLATION_ID,
  };
  // The jobs a candidate applied to and their approved rubrics: a testing competency reads its test plan (AIV-P1-186), a
  // competency with code anchors the candidate's own files (AIV-P1-193, through `rubricGuides`), and the skills they name
  // choose which of a CV profile's repositories are read.
  const testingReads = { ...createApprovedRubricReads(), jobsForCandidate };
  evidenceHandlers.push(
    createRepositoryReadHandler({ github, scheduler, now, ...testingReads }),
    createProfileExpansionHandler({ github, scheduler, now, ...testingReads }),
    createRepositoryRefreshHandler({ github, scheduler, now, ...testingReads }),
  );
  if (codeReading) {
    evidenceHandlers.push(
      ...createCodeReadingHandlers({
        ai: sharedAi(),
        github,
        readingOn: readCodeReadingOnAsSystem,
        ...createApprovedRubricReads(),
        applications: createApplicationReads(),
        jobOpen,
        readPerson: readPersonAsSystem,
        scheduler,
        now,
      }),
    );
  }
}
// shortcut: without the GitHub App, the repository reads that arrivals queue wait unsent in their
// outboxes until the owner provisions the app and its Key Vault secrets (AIV-P1-074).
else log.warn('GitHub App not configured: repository reads are not consumed');
if (fileReading && env.AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT && env.AZURE_STORAGE_BLOB_URL) {
  const ai = sharedAi();
  const blobs = createBlobStore({ url: env.AZURE_STORAGE_BLOB_URL, credential: appCredential });
  evidenceHandlers.push(
    ...createFileReadHandlers({
      documentIntelligence: {
        endpoint: env.AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT,
        // The app identity holds Cognitive Services User on the AI resource (infra/modules/ai.bicep, AIV-P1-135).
        token: async () => {
          const token = await appCredential.getToken('https://cognitiveservices.azure.com/.default');
          if (!token) throw new Error('No Entra token for Document Intelligence');
          return token.token;
        },
      },
      ai,
      readCleanFile: createCleanFileReader(blobs),
      fetchCleanFile: createStepsCleanFileReader(blobs),
      recordContact: createContactRecorder(),
      readPerson: readPersonAsSystem,
      namePerson: nameUnnamedPerson,
      personHeld: readPersonHeldAsSystem,
      audit: createAudit(appDb, now),
      scheduler,
      now,
    }),
    createLinkReadHandler({ now }),
  );
}
// shortcut: without Document Intelligence, CV parses, document reads and link reads stay pending and their events wait unsent in
// evidence.outbox and files.outbox until AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT is set (Azure: infra/modules/worker.bicep,
// AIV-P1-135; local: .env.local).
else log.warn('Document Intelligence not configured: CV parses, document reads and link reads are not consumed');
// Automatic follow-ups (AIV-P1-040) in every environment: reminders go only to requests a person emailed with follow-up
// on, which exist only where the web app may send (OUTBOUND, AIV-P1-165); a link request is only ever flagged quiet.
// shortcut: the reminders do not read the worker's OUTBOUND, so an environment switched from on to off still reminds
// requests emailed before; give them a null queueReminder when off if an environment is ever switched.
evidenceHandlers.push(
  ...createFollowUpHandlers({
    scheduler,
    ...createReminderQueue({ encryptionKey: env.NOTIFICATIONS_ENCRYPTION_KEY, now }),
    audit: createAudit(appDb, now),
    now,
  }),
);
evidenceHandlers.push(
  createNotDeliveredHandler({ event: EmailNotDeliveredV1, now }) as (typeof evidenceHandlers)[number],
  createTimesNotDeliveredHandler({ event: EmailNotDeliveredV1, now }) as (typeof evidenceHandlers)[number],
);
CONSUMERS[EVIDENCE_QUEUE] = evidenceHandlers;
// What happened, told to the people it concerns (AIV-P2-179): each a second handler on its event's own queue. After
// the handlers that record a bounce, so a member never reads the row before the desk's own task exists.
const inboxReads = {
  recruiters: recruitersAsSystem,
  canSee: canSeeJobAsSystem,
  job: readJobAsSystem,
  request: readRequestAsSystem,
  approver: readRubricApproverAsSystem,
  hasCvs: readJobHasApplicationsAsSystem,
  arrival: readApplicationSourceAsSystem,
  interview: readInterviewAsSystem,
  timeOffer: readTimeOfferAsSystem,
};
for (const told of createInboxHandlers({
  events: {
    requestAnswered: EvidenceRequestAnsweredV1,
    rubricSubmitted: RubricSubmittedV1,
    rubricApproved: RubricApprovedV1,
    applicationReceived: ApplicationReceivedV1,
    interviewScheduled: InterviewScheduledV1,
  },
  reads: inboxReads,
  now,
})) {
  const queue = QUEUES[told.event.type];
  if (!queue) throw new Error(`No queue for ${told.event.type}`);
  (CONSUMERS[queue] ??= []).push(told as (typeof evidenceHandlers)[number]);
}
// A CV intake channel's arrival (AIV-P2-167) is filed once its file is clean, or listed for a person when refused. The
// same modules as the web app, as the system's channel actor; candidates with the merge wiring, so a returning archived
// person is restored and audited.
// shortcut: FileClean.v1 is relayed only with file reading (above), so without it an arrival stays waiting; map the
// `files` outbox whenever there is Blob storage if an environment takes arrivals without reading files.
{
  const audit = createAudit(appDb, now);
  const workspaces = createWorkspaces(appDb, audit, now);
  const jobs = createJobs(workspaces, audit, now);
  const blobUrl = env.AZURE_STORAGE_BLOB_URL;
  const files =
    blobUrl &&
    createFiles({
      db: appDb,
      workspaces,
      audit,
      blobs: createBlobStore({ url: blobUrl, credential: appCredential }),
      malwareScanning: env.MALWARE_SCANNING === 'on',
      now,
    });
  const intake = createIntake(
    workspaces,
    createCandidates(workspaces, now, { audit, applications: applicationRecords, evidence: createEvidenceRecords() }),
    jobs,
    displayNamesInWorkspace,
    audit,
    now,
    undefined,
    undefined,
    undefined,
    undefined,
    {
      fileState: readFileStateAsSystem,
      ...(files && {
        storeFile: (ctx, file, jobId) => files.storeUpload(ctx, { ...file, purpose: 'cv' as const }, jobId),
      }),
    },
  );
  const context = (tx: Tx, workspaceId: string) => channelContextAsSystem(tx, workspaceId, audit);
  // A linked Outlook folder (AIV-P2-174): read with its owner's own token, only while they still work on the job. Without
  // the settings a queued read finds nothing to open and ends.
  if (files)
    (CONSUMERS[PACK_SUMMARY_QUEUE] ??= []).push(
      createOutlookSyncHandler({
        workspaces,
        audit,
        jobs,
        intake,
        context,
        mayFile: async (tx, workspaceId, userId, job) =>
          (await recruitsAsSystem(tx, workspaceId, userId)) &&
          (await canInterviewAsSystem(tx, workspaceId, userId, job)),
        slots,
        settings:
          env.TEAMS_CLIENT_ID && env.TEAMS_CLIENT_SECRET && env.OUTLOOK_TOKEN_ENCRYPTION_KEY
            ? {
                clientId: env.TEAMS_CLIENT_ID,
                clientSecret: env.TEAMS_CLIENT_SECRET,
                encryptionKey: env.OUTLOOK_TOKEN_ENCRYPTION_KEY,
                // Only a browser's consent uses it: the worker refreshes.
                callback: '',
              }
            : undefined,
        origin: env.APP_ORIGIN,
        now,
      }),
    );
  evidenceHandlers.push(
    ...[FileCleanV1, FileRejectedV1].map(
      (event) => createChannelFileHandler({ event, intake, context }) as (typeof evidenceHandlers)[number],
    ),
  );
}
// A confirmed list of new people (AIV-P2-211): one message invites one person, as whoever confirmed the send, once their
// right, the row and the places are asked for again. The email was rendered and sealed by the web app at the confirm.
{
  const audit = createAudit(appDb, now);
  const workspaces = createWorkspaces(appDb, audit, now);
  // On the side pool: read while the delivery holds its own connection.
  const entitlements = createEntitlements(sideDb, { pilot: env.PILOT_MODE === 'on', now });
  (CONSUMERS[NOTIFICATIONS_QUEUE] ??= []).push(
    createTeamInvitationHandler({
      audit,
      workspaces,
      emailsOf: async (ctx, userIds) => [...(await identity.getUsers(userIds, ctx)).values()].map((user) => user.email),
      placesFree: placesFree({
        entitlements,
        workspaces,
        claim: (ctx) => claimLimit(ctx.tx, ctx.workspaceId, 'core.members'),
        pilot: env.PILOT_MODE === 'on',
      }),
      send: createPreparedQueue({ encryptionKey: env.NOTIFICATIONS_ENCRYPTION_KEY, now }),
      now,
    }) as (typeof CONSUMERS)[string][number],
  );
}

// Defender's scan results, which Event Grid puts on their own queue (infra/modules/storage.bicep): Event Grid events,
// not outbox envelopes, so not through createConsumer. A settled file ignores a redelivery, so no inbox is needed.
// Invalid bodies are dead-lettered at once; any other failure backs off and is redelivered, up to 10 times.
const scanResults =
  scanning && env.AZURE_STORAGE_BLOB_URL
    ? (() => {
        const files = createFiles({
          db: appDb,
          // Scan results carry no member: every request-context call is refused here.
          workspaces: { authorize: () => Promise.reject(new Error('no request context in the worker')) },
          audit: createAudit(appDb, now),
          blobs: createBlobStore({ url: env.AZURE_STORAGE_BLOB_URL, credential: appCredential }),
          malwareScanning: true,
          now,
        });
        const receiver = openReceiver(appBus, SCAN_RESULTS_QUEUE);
        const subscription = subscribe(
          receiver,
          systemConsumer(
            'Defender scan results; each settles only the file its blob path names, in that workspace',
            async (delivery) => {
              try {
                // Settling copies the blob inside the file's transaction.
                await slots(() => files.handleScanResult(delivery.body));
                await delivery.complete();
              } catch (error) {
                if (error instanceof z.ZodError) return delivery.deadLetter('invalid payload');
                log.warn({ err: error, ...dbFields(error), area: 'files' }, 'scan result failed');
                // The consumers' retry table: back off under the lock, then dead-letter after 10 deliveries (AIV-P0-015).
                const settlement = decide('failed', delivery.deliveryCount);
                if (settlement.action === 'deadLetter') return delivery.deadLetter(settlement.reason);
                if (settlement.action === 'abandon')
                  await sleep(settlement.delayMs, undefined, { signal: stop.signal }).catch(() => undefined);
                await delivery.abandon();
              }
            },
          ),
        );
        return { receiver, subscription };
      })()
    : null;

// The queue of the events nothing handles yet has its consumer too (AIV-P1-165): dev held 29 active messages on it.
const unhandledReceiver = openReceiver(appBus, UNHANDLED_QUEUE);
const unhandled = {
  receiver: unhandledReceiver,
  subscription: subscribe(
    unhandledReceiver,
    systemConsumer(
      'events with no handler yet: nothing is read or written, and only the event id is logged',
      acknowledgeUnhandled,
    ),
  ),
};

// The person-initiated events' handlers on their own queue, and still on the pack summaries' queue for events sent there
// before the switch.
if (decisionsQueue === DECISIONS_QUEUE)
  CONSUMERS[DECISIONS_QUEUE] = (CONSUMERS[PACK_SUMMARY_QUEUE] ?? []).filter(
    (h) => QUEUES[h.event.type] === DECISIONS_QUEUE,
  );

// A suspended workspace's messages wait in the database (AIV-P2-037). On the side pool, as a delivery already holds one.
const held = createHeldMessages(sideDb, now);
const consumers = Object.entries(CONSUMERS).map(([queue, handlers]) => {
  const consumer = createConsumer({ db: appDb, queue, handlers, now, scheduler, slots, pause: held });
  const receiver = openReceiver(appBus, queue);
  return { consumer, receiver, subscription: subscribe(receiver, consumer.handle) };
});

// Liveness: the event loop still ticks and both pools still answer within minutes; either failing restarts the container.
const liveness = createLiveness({ now: Date.now, pools: [appDb, sideDb], outboxUnhealthy: outboxBus.unhealthy });
setInterval(liveness.beat, 1000).unref();

// Internal port only (no ingress): Container Apps probes.
const health = createServer((request, response) => {
  if (request.url === '/health') {
    const failing = liveness.failing();
    return response
      .writeHead(failing.length ? 503 : 200, { 'content-type': 'application/json' })
      .end(JSON.stringify(failing.length ? { status: 'unavailable', failing } : { status: 'ok' }));
  }
  if (request.url !== '/ready') return response.writeHead(404).end();
  // shortcut: this readiness branch (the outbox entry) has no test of its own, only createLiveness's does; cover it when the probes move out of main.ts.
  void Promise.all([isReachable(sideDb, 2000), isReachable(relayDb, 2000)]).then(([app, relay]) => {
    const failing = [
      ...(app ? [] : ['postgres']),
      ...(relay ? [] : ['postgres-relay']),
      ...(outboxBus.unhealthy() ? ['outbox'] : []),
    ];
    response
      .writeHead(failing.length ? 503 : 200, { 'content-type': 'application/json' })
      .end(JSON.stringify(failing.length ? { status: 'unavailable', failing } : { status: 'ok' }));
  });
}).listen(env.PORT);

const relayOnce = createRelay({
  db: relayDb,
  schemas: OUTBOXES,
  queueFor: (type) => QUEUES[type],
  waits,
  send: (queue, envelope) => outboxBus.send(queue, envelope, stop.signal),
  now,
  signal: stop.signal,
});

// The daily purge of transcript lines past retention (AIV-P2-099), on the worker's one replica (worker.bicep).
const purgeTranscripts = systemConsumer(
  'purge transcripts past retention: every workspace in its own transaction, under its RLS',
  createTranscriptPurgeJob({
    db: appDb,
    audit: createAudit(appDb, now),
    workspaceIds: async () => (await createWorkspaceDirectory(appDb).listStatuses()).map((w) => w.id),
    now,
  }),
);
// Support requests left fixed for 14 days, or closed for 24 months (AIV-P2-184, ADR-028 point 7), on the same daily pass.
const purgeSupport = systemConsumer(
  'close support requests left fixed for 14 days and purge those closed for 24 months: each in its own workspace transaction, under its RLS',
  createSupportPurge(appDb, createAudit(appDb, now), now),
);
// A list of new people not sent for 30 days (AIV-P2-211), with its names and emails, on the same daily pass.
const purgeTeamImports = systemConsumer(
  'delete lists of new people untouched for 30 days: every workspace in its own transaction, under its RLS',
  createTeamImportPurge({
    db: appDb,
    workspaceIds: async () => (await createWorkspaceDirectory(appDb).listStatuses()).map((w) => w.id),
    now,
  }),
);
// Website role requests older than 180 days (AIV-P5-016), on the same daily pass.
const purgeRoleRequests = systemConsumer(
  'delete website role requests past retention: a platform table with no workspace, each audited by its id in the platform log',
  () => createRoleRequests(appDb, createAudit(appDb, now), now).purge(),
);
const PURGE_EVERY_MS = 24 * 60 * 60_000;
// Sent outbox rows and old inbox rows (AIV-P1-425). Unsent and parked rows are never deleted.
const pruneOldMessages = systemConsumer(
  'prune sent outbox rows and old inbox rows: every workspace in its own transaction, under its RLS',
  async () => {
    const removed = { outbox: 0, inbox: 0 };
    for (const { id } of await createWorkspaceDirectory(appDb).listStatuses()) {
      const pruned = await withWorkspace(appDb, id, (tx) => pruneMessages(tx, MESSAGE_SCHEMAS, now()));
      removed.outbox += pruned.outbox;
      removed.inbox += pruned.inbox;
    }
    return removed;
  },
);
let purgedAt = 0;

// The shortlist reminders after their answer-by day (AIV-P1-268), every 10 minutes on the worker's one replica. Only
// links whose email was queued are reminded: where OUTBOUND is off none was, so nothing is (see the evidence
// follow-ups' shortcut above).
const remindShortlists = systemConsumer(
  'remind shared shortlists past their answer-by day: every active workspace in its own transaction, under its RLS',
  createPackReminderSweep({
    db: appDb,
    audit: createAudit(appDb, now),
    reminders: createReminderQueue({ encryptionKey: env.NOTIFICATIONS_ENCRYPTION_KEY, now }),
    // AIV-P5-043
    workspaceIds: async () => remindable(gate, await createWorkspaceDirectory(appDb).listStatuses()),
    timeZone: timeZoneAsSystem,
    now,
  }),
);
const REMIND_EVERY_MS = 10 * 60_000;
let remindedAt = 0;

// Support access that lapsed or ran out is audited on the same pass (AIV-P5-060); access itself ends by the clock.
const sweepSupportAccess = systemConsumer(
  'audit lapsed and ended support access: every workspace in its own transaction, under its RLS',
  createSupportAccessSweep({
    db: appDb,
    audit: createAudit(appDb, now),
    workspaceIds: async () => (await createWorkspaceDirectory(appDb).listStatuses()).map((w) => w.id),
    closed: (tx, { id, workspaceId }) =>
      closeNotifications({ tx, workspaceId }, { subject: 'support_access', refId: id, at: now() }),
    now,
  }),
);

// A change of a company's owner two operators agreed to (AIV-P2-205) is applied on the same pass once its 3 days have
// passed, by the worker's clock; a suspended workspace's is cancelled there, so every workspace is swept.
const applyOwnerChanges = systemConsumer(
  "apply or cancel each workspace's change of owner whose 3 days have passed: every workspace in its own transaction, under its RLS and members lock",
  createOwnerChangeSweep({
    db: appDb,
    audit: createAudit(appDb, now),
    workspaceIds: async () => (await createWorkspaceDirectory(appDb).listStatuses()).map((w) => w.id),
    now,
    handOver: handOverBell(now),
  }),
);

// The month's invoice drafts (AIV-P5-047) on the same pass: a person sends each. None while the pilot runs, which bills
// nobody (ADR-023 point 1).
const draftInvoices = systemConsumer(
  "draft each workspace's invoice for the month in progress: every workspace in its own transaction, under its RLS",
  createInvoiceRun({
    pilot: env.PILOT_MODE === 'on',
    db: appDb,
    audit: createAudit(appDb, now),
    workspaceIds: async () => (await createWorkspaceDirectory(appDb).listStatuses()).map((w) => w.id),
    // The opaque id and the refusal's code: what the operator has to look at, never who.
    onFailed: (workspaceId, code) =>
      log.warn({ 'workspace.id': workspaceId, 'error.type': code }, 'invoice draft failed'),
    now,
  }),
);

// Overdue scorecards (AIV-P2-008) on the same 10-minute pass: each interviewer whose scorecard is still open a day or more
// after the interview is reminded once a day, up to the workspace's scorecardReminderMax. Only interviews whose booking
// email was queued are reminded (the reminder is sealed with it), so where OUTBOUND is off none is, as above.
const remindScorecards = systemConsumer(
  'remind interviewers of overdue scorecards: every active workspace in its own transaction, under its RLS',
  createScorecardReminderSweep({
    db: appDb,
    reminders: createReminderQueue({
      encryptionKey: env.NOTIFICATIONS_ENCRYPTION_KEY,
      now,
      timeZone: (ctx) => timeZoneAsSystem(ctx.tx, ctx.workspaceId),
      summary: env.NEEDS_YOU_SUMMARY === 'on',
    }),
    maxReminders: async (tx, workspaceId) => (await settingsAsSystem(tx, workspaceId)).scorecardReminderMax,
    readJob: readJobAsSystem,
    canInterview: canInterviewAsSystem,
    workspaceIds: async () =>
      (await createWorkspaceDirectory(appDb).listStatuses()).filter((w) => w.status === 'active').map((w) => w.id),
    now,
  }),
);

// "A scorecard is due" (AIV-P2-179), on the same pass: the notification, which needs no email.
const tellScorecardsDue = systemConsumer(
  'tell interviewers a scorecard is due: every active workspace in its own transaction, under its RLS',
  createScorecardDueSweep({
    db: appDb,
    reads: inboxReads,
    due: readDueScorecardsAsSystem,
    workspaceIds: async () =>
      (await createWorkspaceDirectory(appDb).listStatuses()).filter((w) => w.status === 'active').map((w) => w.id),
    now,
  }),
);
// What needs a member and they have not seen, by email, once (AIV-P2-183): every minute, so "act now" goes at once. The
// same reads as the bell, as that member, so work done elsewhere and a removed grant send nothing. Off unless OUTBOUND is
// on and the web app's address is set.
const emailWhatNeedsYou = (() => {
  const audit = createAudit(appDb, now);
  // As the web app wires it: a recruiter in a group reads what waits on the jobs they see (ADR-029 point 11).
  const workspaces: ReturnType<typeof createWorkspaces> = createWorkspaces(appDb, audit, now, undefined, async (ctx) =>
    (await jobs.listJobs(ctx)).map((job) => ({ jobId: job.id, clientId: job.clientId })),
  );
  const jobs = createJobs(workspaces, audit, now);
  return systemConsumer(
    'email members what needs them and they have not seen: each member in their own workspace transaction, as themselves',
    createNeedsYouSweep({
      db: appDb,
      outbound: env.OUTBOUND === 'on' && !!env.APP_ORIGIN,
      summary: env.NEEDS_YOU_SUMMARY === 'on',
      origin: env.APP_ORIGIN ?? '',
      // The synthetic-data band on every environment but the pilot and production (AGENTS.md 1.1).
      synthetic: env.APP_ENV !== 'pilot' && env.APP_ENV !== 'prod',
      encryptionKey: env.NOTIFICATIONS_ENCRYPTION_KEY,
      workspaces,
      jobs,
      evidence: createEvidence(workspaces, audit, now),
      interviews: createInterviews(workspaces, jobs, createApprovedRubricReads().approvedRubric, findApplication, now, {
        applicationStages,
      }),
      email: async (tx, userId) => (await identity.getUser(userId, { tx }))?.email ?? null,
      workspaceName: workspaceNameAsSystem,
      timeZone: (ctx) => timeZoneAsSystem(ctx.tx, ctx.workspaceId),
      workspaceIds: async () =>
        (await createWorkspaceDirectory(appDb).listStatuses()).filter((w) => w.status === 'active').map((w) => w.id),
      now,
    }),
  );
})();
// What waits for an operator (AIV-P2-231), on the same minute: at once when it waited 30 minutes with their bell unopened,
// and the 09:00 summary. The bell's own rules pick the items for each person's role as it is now. Off unless OUTBOUND is
// on and the web app's address is set.
const errorType = (error: unknown) => ({ 'error.type': error instanceof Error ? error.name : 'unknown' });
const emailOperators = (() => {
  const audit = createAudit(appDb, now);
  const configured = operatorEmailsOf(env.PLATFORM_OPERATOR_EMAILS);
  // Never its value: it holds the operators' emails (AGENTS.md 1.2).
  if (!configured) log.warn({ area: 'ops' }, 'platform operator config invalid');
  const owners = configured ?? new Set<string>();
  const skills = createSkillReview(appDb, audit);
  return systemConsumer(
    "email operators what waits for them: the bell's own reads, counts and a link only, in the reserved Credalent tenant",
    bellEmailSweep({
      outbound: env.OUTBOUND === 'on' && !!env.APP_ORIGIN,
      billing: env.PILOT_MODE === 'off',
      team: () => operatorsInForce(appDb, audit, { configuredOwners: () => owners, now }),
      settings: () => createBellSettings(appDb, audit).all(),
      sources: {
        workspaces: () => createWorkspaceDirectory(appDb).listForBell(),
        requests: () => createApprovals(appDb, audit, { configuredOwners: () => owners, now }).waiting(),
        support: () => openSupportRequests(appDb),
        listings: () => createListingModeration(appDb, audit).flaggedEverywhere(),
        skills: async () => {
          const pending = await skills.listPending();
          return { count: pending.length, oldest: pending[0]?.proposedAt ?? null };
        },
        evaluations: () => createCatalogueEditor(appDb, audit).listEvalRuns(),
        entries: (actions, since) => audit.listPlatformNews(actions, since),
      },
      mail: createOperatorBellMail({
        db: appDb,
        origin: env.APP_ORIGIN ?? '',
        synthetic: env.APP_ENV !== 'pilot' && env.APP_ENV !== 'prod',
        encryptionKey: env.NOTIFICATIONS_ENCRYPTION_KEY,
        now,
      }),
      onFailed: (kind, error) =>
        log.warn({ 'credalent.ops.bell_source': kind, ...errorType(error) }, 'operator bell read failed'),
      onRecipientFailed: (error) => log.error(errorType(error), 'operator email failed'),
      now,
    }),
  );
})();
// An operator's messages that are due (AIV-P2-190), on the same minute and before the email pass, so "act now" goes at
// once. Each workspace once, in its own transaction; a retry tells nobody twice.
const sendMessages = systemConsumer(
  'send operator messages that are due: every workspace in its own transaction, under its RLS',
  createMessageSweep({
    db: appDb,
    now,
    reads: {
      workspaceIds: async () => (await createWorkspaceDirectory(appDb).listStatuses()).map((w) => w.id),
      inWorkspace: (workspaceId, work) => withWorkspace(appDb, workspaceId, work),
      members: membersByRoleAsSystem,
      problemWorkspaces: (problemId) => appDb.transaction((tx) => problemWorkspaces(tx, problemId)),
    },
  }),
);
// Held work goes back after reactivation (AIV-P2-037), a hundred messages a workspace a minute so a long suspension does
// not flood the queues.
const releaseHeld = systemConsumer(
  "put a reactivated workspace's held messages back on their queues: each active workspace in its own transaction, under its RLS",
  async () =>
    held.releaseAll(
      (await createWorkspaceDirectory(appDb).listStatuses()).filter((w) => w.status === 'active').map((w) => w.id),
      releaseSender(scheduler, now),
      100,
      // The opaque id and the error's name only (AGENTS.md 1.2).
      (workspaceId, error) =>
        log.warn(
          { 'workspace.id': workspaceId, 'error.type': error instanceof Error ? error.name : 'unknown' },
          'held message release failed',
        ),
    ),
);
// An email that never left is ended and reported, never sent late (AIV-P2-242).
const sweepUnsentEmails = systemConsumer(
  'end unsent emails: every workspace not suspended, just reactivated or holding messages, in its own transaction, under its RLS',
  createUnsentEmailSweep({
    db: appDb,
    now,
    statuses: () => createWorkspaceDirectory(appDb).listStatuses(),
    reactivatedSince: async (since) =>
      // shortcut: the newest 50 reactivations (listPlatformNews); more than that in a day needs its own read.
      (await createAudit(appDb, now).listPlatformNews(['workspace.reactivated'], since)).flatMap((entry) =>
        entry.subject ? [entry.subject.id] : [],
      ),
    holding: held.waiting,
  }),
);
const NOTIFY_EVERY_MS = 60_000;
let notifiedAt = 0;

// Notifications are kept 90 days after their last change (ADR-028 point 7), on the transcripts' daily pass.
const purgeNotifications = systemConsumer(
  'purge notifications past retention: every workspace in its own transaction, under its RLS',
  createNotificationPurge({
    db: appDb,
    workspaceIds: async () => (await createWorkspaceDirectory(appDb).listStatuses()).map((w) => w.id),
    now,
  }),
);

const purgeCandidateNotifications = systemConsumer(
  "purge candidates' notifications past retention: every account in its own transaction, under its RLS",
  createCandidateNotificationPurge({ db: appDb, now }),
);
// AIV-P5-061: an identity link nobody opened in 14 days lapses, and its correction text goes with it.
const lapsePrivacyRequests = systemConsumer(
  'lapse unconfirmed privacy requests: the platform list, then every account in its own transaction, under its RLS',
  createPrivacyLapse({
    db: appDb,
    now,
    onError: (requestId, error) =>
      log.error(
        { area: 'candidate-privacy', requestId, 'error.type': error instanceof Error ? error.name : 'unknown' },
        'privacy lapse failed for an account',
      ),
  }),
);

// After a release changes the mapping method (AIV-P1-744): on start, and again on the 10-minute pass only while a
// workspace's sweep failed. A sweep queues only the pairs never requested under this method.
const remap =
  mapping &&
  systemConsumer(
    'map everyone in play again after the mapping method changed: every active workspace in its own transaction, under its RLS',
    createMappingRemapSweep({
      db: appDb,
      workspaceIds: async () =>
        (await createWorkspaceDirectory(appDb).listStatuses()).filter((w) => w.status === 'active').map((w) => w.id),
      applicationsInPlay: readApplicationsInPlayAsSystem,
      jobOf: readJobAsSystem,
      approvedRubric: createApprovedRubricReads().approvedRubric,
      now,
    }),
  );
let remapped = !remap;

// Every linked Outlook folder is read on this pass, whether or not Microsoft announced anything (AIV-P2-175): missed
// notifications, lapsed subscriptions and their renewal.
const sweepOutlook = systemConsumer(
  'queue a read of every linked Outlook folder: each workspace in its own transaction, under its RLS',
  createOutlookSweep({
    db: appDb,
    workspaceIds: async () =>
      (await createWorkspaceDirectory(appDb).listStatuses()).filter((w) => w.status === 'active').map((w) => w.id),
    now,
  }),
);
let sweptOutlookAt = 0;

const relayPass = createRelayLoop(relayOnce, () => now().getTime());
log.info('worker started');
if (env.NEEDS_YOU_SUMMARY === 'off')
  log.info('NEEDS_YOU_SUMMARY is off: no summary email, member emails go one by one');
while (!stop.signal.aborted) {
  const wait = await relayPass();
  if (env.OUTLOOK_TOKEN_ENCRYPTION_KEY && now().getTime() - sweptOutlookAt >= OUTLOOK_SWEEP_MS) {
    sweptOutlookAt = now().getTime();
    try {
      // A count only (AGENTS.md 1.2).
      log.info(await sweepOutlook(), 'outlook folders queued');
    } catch (error) {
      log.error({ 'error.type': error instanceof Error ? error.name : 'unknown' }, 'outlook sweep failed');
    }
  }
  // On start, then once a day. Idempotent, so a restart that runs it again purges nothing new.
  if (now().getTime() - purgedAt >= PURGE_EVERY_MS) {
    try {
      // Row counts only (AGENTS.md 1.2).
      log.info(await pruneOldMessages(), 'sent messages pruned');
    } catch (error) {
      log.error({ 'error.type': error instanceof Error ? error.name : 'unknown' }, 'message pruning failed');
    }
    purgedAt = now().getTime();
    try {
      // Counts only, never a transcript's text (AGENTS.md 1.2).
      log.info(await purgeTranscripts(), 'transcripts past retention purged');
    } catch (error) {
      log.error({ 'error.type': error instanceof Error ? error.name : 'unknown' }, 'transcript purge failed');
    }
    try {
      // A count only.
      log.info(await purgeSupport(), 'support requests closed and purged');
    } catch (error) {
      log.error({ 'error.type': error instanceof Error ? error.name : 'unknown' }, 'support request purge failed');
    }
    try {
      // A count only.
      log.info(await purgeRoleRequests(), 'role requests past retention deleted');
    } catch (error) {
      log.error({ 'error.type': error instanceof Error ? error.name : 'unknown' }, 'role request purge failed');
    }
    try {
      // Counts only, never a name or an email.
      log.info(await purgeTeamImports(), 'lists of new people past retention deleted');
    } catch (error) {
      log.error({ 'error.type': error instanceof Error ? error.name : 'unknown' }, 'team list purge failed');
    }
    try {
      log.info(await purgeCandidateNotifications(), 'candidate notifications past retention purged');
    } catch (error) {
      log.error(
        { 'error.type': error instanceof Error ? error.name : 'unknown' },
        'candidate notification purge failed',
      );
    }
    try {
      log.info(await lapsePrivacyRequests(), 'unconfirmed privacy requests lapsed');
    } catch (error) {
      log.error({ 'error.type': error instanceof Error ? error.name : 'unknown' }, 'privacy lapse failed; will retry');
    }
    try {
      log.info(await purgeNotifications(), 'notifications past retention purged');
    } catch (error) {
      log.error({ 'error.type': error instanceof Error ? error.name : 'unknown' }, 'notification purge failed');
    }
  }
  if (now().getTime() - remindedAt >= REMIND_EVERY_MS) {
    remindedAt = now().getTime();
    if (remap && !remapped)
      try {
        const swept = await remap();
        remapped = swept.failed === 0;
        // Counts only (AGENTS.md 1.2), under names the log allowlist keeps.
        log.info(
          {
            'credalent.evidence.remap_workspaces': swept.workspaces,
            'credalent.evidence.remap_requested': swept.requested,
            'credalent.evidence.remap_failed': swept.failed,
          },
          'mapping re-map swept',
        );
      } catch (error) {
        log.error({ 'error.type': error instanceof Error ? error.name : 'unknown' }, 'mapping re-map sweep failed');
      }
    try {
      const { failed } = await sweepSupportAccess();
      if (failed) log.warn({ 'credalent.support_access.failed': failed }, 'support access sweep failed in workspaces');
    } catch (error) {
      log.error({ 'error.type': error instanceof Error ? error.name : 'unknown' }, 'support access sweep failed');
    }
    try {
      // Counts only, never a workspace or a person.
      const { applied, cancelled, failed, errorType: kind } = await applyOwnerChanges();
      const counts = {
        'credalent.owner_change.applied': applied,
        'credalent.owner_change.cancelled': cancelled,
        'credalent.owner_change.failed': failed,
      };
      // A change that could not be applied stays for the next pass: said as a warning, with the kind of error only.
      if (failed) log.warn({ ...counts, 'error.type': kind }, 'changes of owner failed in workspaces');
      else if (applied || cancelled) log.info(counts, 'changes of owner swept');
    } catch (error) {
      log.error({ 'error.type': error instanceof Error ? error.name : 'unknown' }, 'owner change sweep failed');
    }
    try {
      // Counts only, never a customer.
      const swept = await draftInvoices();
      if (swept.failed) log.warn({ 'credalent.billing.drafts_failed': swept.failed }, 'invoice drafts failed');
    } catch (error) {
      log.error({ 'error.type': error instanceof Error ? error.name : 'unknown' }, 'invoice draft sweep failed');
    }
    try {
      // Counts only, never a client or candidate (AGENTS.md 1.2).
      log.info(await remindShortlists(), 'shortlist reminders swept');
    } catch (error) {
      log.error({ 'error.type': error instanceof Error ? error.name : 'unknown' }, 'shortlist reminder sweep failed');
    }
    try {
      // Counts only, never an interviewer or candidate (AGENTS.md 1.2).
      log.info(await remindScorecards(), 'scorecard reminders swept');
    } catch (error) {
      log.error({ 'error.type': error instanceof Error ? error.name : 'unknown' }, 'scorecard reminder sweep failed');
    }
    try {
      // Counts only (AGENTS.md 1.2).
      log.info(await tellScorecardsDue(), 'scorecard due notifications swept');
    } catch (error) {
      log.error({ 'error.type': error instanceof Error ? error.name : 'unknown' }, 'scorecard due sweep failed');
    }
    try {
      const swept = await sweepUnsentEmails();
      // Counts only (AGENTS.md 1.2).
      if (swept.ended || swept.failed)
        log.warn({ 'credalent.notifications.failed': swept.ended }, 'unsent emails ended');
    } catch (error) {
      log.error({ 'error.type': error instanceof Error ? error.name : 'unknown' }, 'unsent email sweep failed');
    }
  }
  if (now().getTime() - notifiedAt >= NOTIFY_EVERY_MS) {
    notifiedAt = now().getTime();
    try {
      const released = await releaseHeld();
      // A count only.
      if (released) log.info({ 'credalent.messages.sent': released }, 'held messages released');
    } catch (error) {
      log.error({ 'error.type': error instanceof Error ? error.name : 'unknown' }, 'held message release failed');
    }
    try {
      const swept = await sendMessages();
      // Counts only, never a message's words or who got it.
      if (swept.sent || swept.failed)
        log.info(
          { 'credalent.messages.sent': swept.sent, 'credalent.messages.failed': swept.failed },
          'operator messages swept',
        );
    } catch (error) {
      log.error({ 'error.type': error instanceof Error ? error.name : 'unknown' }, 'operator message sweep failed');
    }
    try {
      const swept = await emailWhatNeedsYou();
      // Counts only, never a member or what they are told (AGENTS.md 1.2).
      if (swept.queued || swept.failed)
        log.info(
          { 'credalent.notifications.queued': swept.queued, 'credalent.notifications.failed': swept.failed },
          'needs-you emails swept',
        );
    } catch (error) {
      log.error({ 'error.type': error instanceof Error ? error.name : 'unknown' }, 'needs-you email sweep failed');
    }
    try {
      const swept = await emailOperators();
      // Counts only, never an operator or what waits (AGENTS.md 1.2).
      if (swept.queued || swept.failed)
        log.info(
          { 'credalent.notifications.queued': swept.queued, 'credalent.notifications.failed': swept.failed },
          'operator emails swept',
        );
    } catch (error) {
      log.error({ 'error.type': error instanceof Error ? error.name : 'unknown' }, 'operator email sweep failed');
    }
  }
  // One pass a second keeps an event's send within the 5 seconds of AIV-P0-014; a failing relay backs off (relayLoop.ts).
  await sleep(wait, undefined, { signal: stop.signal }).catch(() => undefined);
}

// Shutdown: stop receiving, let messages in flight complete (or abandon those waiting out a back-off), then close.
// A message whose lock lapses meanwhile is redelivered by Service Bus, never lost.
const receiving = [...consumers, unhandled, ...(scanResults ? [scanResults] : [])];
await Promise.all(receiving.map(({ subscription }) => subscription.close()));
await Promise.all(consumers.map(({ consumer }) => consumer.drain()));
await Promise.all(receiving.map(({ receiver }) => receiver.close()));
// The relay pass in progress finished above, so every claimed row is marked sent or scheduled for retry.
await Promise.all([outboxBus.close(), appBus.close()]);
await Promise.all([appDb.$client.end(), sideDb.$client.end(), relayDb.$client.end()]);
health.close();
log.info('worker stopped');
