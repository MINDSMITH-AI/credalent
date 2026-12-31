// Builds the assessment module for an app (ADR-002: only apps import this).
import type { EventDefinition } from '@credalent/db/outbox';
import type { AuditContract } from '@credalent/audit';
import type { Db, Tx } from '@credalent/db';
import { withWorkspace } from '@credalent/db/with-workspace';
import { MODEL_RETRY_MS, type Handler, type Scheduler } from '@credalent/db/consumer';
import { newEnvelope } from '@credalent/db/outbox';
import { uuidv7 } from '@credalent/db/uuidv7';
import {
  ContradictionResolvedV1,
  EvidenceMappedV1,
  EvidenceMappingFailedV1,
  EvidenceRecordedV1,
} from '@credalent/evidence';
import { JobReopenedV1, RubricApprovedV1, type JobsContract } from '@credalent/jobs';
import type { WorkspacesContract } from '@credalent/workspaces';
import { assessmentUseCases, type Ports } from './application/assessment.ts';
import { calibrationUseCases, type DraftPorts } from './application/calibration.ts';
import { calibrationChangeUseCases, type CalibrationChangePorts } from './application/calibrationChange.ts';
import { explainUseCases, type ExplainPorts } from './application/explain.ts';
import { feedbackUseCases, type FeedbackPorts } from './application/feedback.ts';
import { draftGuide, type GuidePorts } from './application/guide.ts';
import { firstPassUseCases, runFirstPass, type FirstPassPorts } from './application/firstPass.ts';
import { matchingUseCases, type MatchingPorts } from './application/matching.ts';
import { matchRunUseCases, settleMatch, type RunPorts } from './application/matchRun.ts';
import { STALLED_AFTER_MS } from './domain/matchRun.ts';
import { matchStore } from './infrastructure/matchRun.ts';
import { questionUseCases, type QuestionPorts } from './application/questions.ts';
import { scoreChangeUseCases, type ScoreChangePorts } from './application/scoreChange.ts';
import { tradeoffUseCases, type TradeoffPorts } from './application/tradeoffs.ts';
import { assessForJob, type WorkerPorts } from './application/worker.ts';
import { FirstPassLineRequestedV1 } from './contracts/index.ts';
import type {
  AssessmentContract,
  MatchingContract,
  MatchRunContract,
  QualitySignals,
  ReleaseEffects,
} from './contracts/index.ts';
import { feedbackStore } from './infrastructure/feedback.ts';
import { qualityCounts } from './infrastructure/quality.ts';
import { releaseEffects } from './infrastructure/releaseEffects.ts';
import { calibrationStore, calibrationViewsSince, draftSeal } from './infrastructure/calibration.ts';
import { agreementByMonth } from './domain/calibration.ts';
import { assessmentStore, explanationStore, firstPassStore, questionStore } from './infrastructure/repository.ts';
import { inbox } from './infrastructure/schema.ts';

export { assessmentErasure as personErasure } from './infrastructure/erasure.ts';

/** The queue the relay sends evidence and rubric changes to for scoring (infra/modules/messaging.bicep). */
export const ASSESSMENT_QUEUE = 'assessment';

const auditWith =
  (audit: Pick<AuditContract, 'record'>): Ports['auditScoreChange'] =>
  ({ tx, workspaceId, userId }, change) =>
    audit.record(
      { tx, workspaceId, actor: userId === null ? { type: 'system' } : { type: 'user', id: userId } },
      {
        action: 'score.changed',
        subject: { type: 'candidate', id: change.candidateId },
        note: change.note ?? 'Assessed from the evidence against the approved rubric version.',
        ...(change.before && { before: change.before }),
        after: change.after,
      },
    );

const notWired = async (): Promise<never> => {
  throw new Error('Interview-based score changes are not wired in this app');
};

const changeNotWired = async (): Promise<never> => {
  throw new Error('The suggested rubric change is not wired in this app');
};

const questionsNotWired = async (): Promise<never> => {
  throw new Error('Suggested interview questions are not wired in this app');
};

/** `now` is the injected clock (AGENTS.md 3.9); tests pass a fixed one. */
export function createAssessment(
  workspaces: Pick<WorkspacesContract, 'authorize' | 'getWorkspace'>,
  audit: Pick<AuditContract, 'record' | 'listFor'>,
  jobs: Pick<
    JobsContract,
    'getJob' | 'jobsFor' | 'getApprovedRubric' | 'listRubricVersions' | 'saveRubric' | 'submitRubric'
  >,
  now: () => Date = () => new Date(),
  // Fails closed: with no resolver a hiring owner or interviewer reads no assessment (intake's resolver, AIV-P1-091).
  candidateJob: Ports['candidateJob'] = async () => null,
  // Intake's candidatesForJobs, so the ranking lists only current applicants (AIV-P1-018).
  applicants?: Ports['applicants'],
  // The model, rubric names, evidence and identifiers behind `explainRanking` (AIV-P1-033); without them it throws.
  explain?: Pick<ExplainPorts, 'ai' | 'approvedRubric' | 'evidence' | 'identifiersOf'>,
  // The evidence read and the interview lookup behind interview-based score changes (AIV-P1-117); without them they throw.
  scoreChange?: Pick<ScoreChangePorts, 'evidenceForJob' | 'interviewOf'>,
  // The model, rubric meanings, evidence, identifiers, mapping checks, code readings and job behind the suggested questions (AIV-P1-113); without them they throw.
  questions?: Pick<
    QuestionPorts,
    'ai' | 'approvedRubric' | 'evidence' | 'identifiersOf' | 'changes' | 'codeRead' | 'jobOf'
  >,
  // The model, rubric names, evidence and identifiers behind a comparison's trade-offs (AIV-P1-047); without them it throws.
  tradeoffs?: Pick<TradeoffPorts, 'ai' | 'approvedRubric' | 'evidence' | 'identifiersOf'>,
  // The interviews module's meeting-summary proposals, for feedback on them (AIV-P1-126); without it that feedback is refused.
  proposalOf?: FeedbackPorts['proposalOf'],
  // Evidence's readJobEvidenceAsSystem, for the job's evidence by competency (AIV-P1-105); without it that read throws.
  jobEvidence?: Ports['jobEvidence'],
  // The model, rubric names, evidence and identifiers behind "Calibrate with AI" (AIV-P2-142), and the secret its draft
  // seals derive from; without them the draft throws and every view is stored as the person's.
  calibrate?: Pick<DraftPorts, 'ai' | 'approvedRubric' | 'evidence' | 'identifiersOf'> & { sealSecret: string },
  // The model, rubric weights and identifiers behind the suggested rubric change (AIV-P2-072); without them it throws.
  calibrationChange?: Pick<CalibrationChangePorts, 'ai' | 'approvedRubric' | 'identifiersOf'>,
): AssessmentContract {
  const base: Ports = {
    storeFor: assessmentStore,
    authorize: (ctx, action, resource) => workspaces.authorize(ctx, action, resource),
    isSyntheticWorkspace: async (ctx) => (await workspaces.getWorkspace(ctx))?.synthetic === true,
    candidateJob,
    ...(applicants && { applicants }),
    matched: (tx, workspaceId, jobIds) => matchStore(tx).matched(workspaceId, jobIds),
    ...(jobEvidence && { jobEvidence }),
    rankingJob: async (ctx, jobId) => {
      // The one job asked, whatever the case of the id: the map is keyed by the stored id.
      const [job] = (await jobs.jobsFor(ctx, 'job.view', [jobId])).values();
      return job ? { resource: job, approvedVersionId: job.approvedVersionId } : null;
    },
    rankingJobs: (ctx, action, jobIds) => jobs.jobsFor(ctx, action, jobIds),
    auditScoreChange: auditWith(audit),
    scoreChanges: async ({ tx, workspaceId }, candidateId) =>
      (await audit.listFor(workspaceId, { type: 'candidate', id: candidateId }, { tx }))
        .filter((e) => e.action === 'score.changed')
        .map((e) => ({ ...e, actorId: e.actor.type === 'system' ? null : e.actor.id })),
    newId: () => uuidv7(),
    now,
  };
  const core = assessmentUseCases(base);
  return {
    ...core,
    ...calibrationUseCases({
      ...base,
      listRanking: core.listRanking,
      calibrationFor: calibrationStore,
      auditView: (ctx, candidateId, after) =>
        audit.record(
          { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
          { action: 'calibration.view_recorded', subject: { type: 'candidate', id: candidateId }, after },
        ),
      ...(calibrate && {
        draft: {
          ...calibrate,
          jobTitle: async (ctx, jobId) => (await jobs.getJob(ctx, jobId))?.title ?? null,
          seal: draftSeal(calibrate.sealSecret),
        },
      }),
    }),
    ...(calibrationChange
      ? calibrationChangeUseCases({
          ...base,
          ...calibrationChange,
          calibrationFor: calibrationStore,
          jobs,
          auditChoice: (ctx, calibrationId, action, after) =>
            audit.record(
              { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
              { action, subject: { type: 'calibration', id: calibrationId }, after },
            ),
          choicesOf: (ctx, calibrationId) =>
            audit.listFor(ctx.workspaceId, { type: 'calibration', id: calibrationId }, { tx: ctx.tx }),
        })
      : {
          suggestRubricChange: changeNotWired,
          proposeRubricChange: changeNotWired,
          keepRubricVersion: changeNotWired,
        }),
    ...firstPassUseCases({ ...base, firstPassFor: firstPassStore }),
    explainRanking: explain
      ? explainUseCases({ ...base, ...explain, explanationsFor: explanationStore }).explainRanking
      : async () => {
          throw new Error('Ranking explanations are not wired in this app');
        },
    ...(scoreChange
      ? scoreChangeUseCases({ ...base, ...scoreChange })
      : { previewScoreChange: notWired, applyScoreChange: notWired }),
    ...(questions
      ? questionUseCases({ ...base, ...questions, questionsFor: questionStore })
      : { getSuggestedQuestions: questionsNotWired, suggestInterviewQuestions: questionsNotWired }),
    ...feedbackUseCases({
      ...base,
      explanationsFor: explanationStore,
      feedbackFor: feedbackStore,
      ...(proposalOf && { proposalOf }),
      auditFeedback: (ctx, feedbackId, after) =>
        audit.record(
          { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
          { action: 'ai_feedback.recorded', subject: { type: 'ai_feedback', id: feedbackId }, after },
        ),
    }),
    compareTradeoffs: tradeoffs
      ? tradeoffUseCases({ ...base, ...tradeoffs }).compareTradeoffs
      : async () => {
          throw new Error('Comparison trade-offs are not wired in this app');
        },
  };
}

/** Who can be added to a job from the workspace's candidates (AIV-P2-155), over the other modules' contracts. */
export const createMatching = (
  workspaces: Pick<WorkspacesContract, 'authorize'>,
  modules: Pick<MatchingPorts, 'jobs' | 'evidence' | 'candidates' | 'intake' | 'decisions'>,
): MatchingContract =>
  matchingUseCases({
    ...modules,
    storeFor: assessmentStore,
    authorize: (ctx, action, resource) => workspaces.authorize(ctx, action, resource),
  });

type RunReads = Pick<RunPorts, 'evidence' | 'approvedRubric' | 'jobOpen' | 'candidatesForJobs'>;

/** Match runs (AIV-P2-021). `matching` is `createMatching`'s, `evidence` the evidence module's `createMatchEvidence`. */
export const createMatchRuns = (
  workspaces: Pick<WorkspacesContract, 'authorize'>,
  audit: Pick<AuditContract, 'record'>,
  modules: RunReads & { matching: MatchingContract; jobs: Pick<JobsContract, 'jobsFor' | 'listJobs'> },
  now: () => Date = () => new Date(),
): MatchRunContract => {
  const { matching, ...rest } = modules;
  return matchRunUseCases({
    ...rest,
    matchStoreFor: matchStore,
    storeFor: assessmentStore,
    authorize: (ctx, action, resource) => workspaces.authorize(ctx, action, resource),
    eligible: (ctx, jobId) => matching.listEligible(ctx, jobId),
    auditStart: (ctx, jobId, after) =>
      audit.record(
        { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
        {
          action: 'match.started',
          subject: { type: 'job', id: jobId },
          note: 'Started checking eligible candidates against the approved scoring guide.',
          after,
        },
      ),
    newId: () => uuidv7(),
    now,
  });
};

/**
 * The jobs a run is checking this person for, for the worker: what they are read and mapped for, beside the jobs they
 * applied to. An hour from the run's last word on them, so a repository read it released still counts.
 */
export const createMatchReads = (now: () => Date = () => new Date()) => ({
  jobsBeingMatched: (tx: Tx, workspaceId: string, candidateId: string) =>
    matchStore(tx).jobsCheckedSince(workspaceId, candidateId, new Date(now().getTime() - STALLED_AFTER_MS)),
  /** A queued mapping is waiting out a model outage (AIV-P1-424): the run and the check are still going on. */
  async waitingForModel(tx: Tx, workspaceId: string, jobId: string, candidateId: string): Promise<void> {
    const store = matchStore(tx);
    const check = await store.check(workspaceId, jobId, candidateId);
    if (check?.state !== 'queued') return;
    await store.lockRun(workspaceId, check.runId);
    await store.setCheck(workspaceId, jobId, candidateId, { updatedAt: now() });
    await store.touchRun(workspaceId, check.runId, now());
  },
});

/**
 * One stored assessment by id, as the system in a workspace-scoped transaction with no member: for the decision pack's
 * summary job (AIV-P2-011), which reads the snapshot a pack member joined with. Unauthorised: the worker reads only the
 * ids a pack in the same workspace holds.
 */
export const readAssessmentAsSystem = (tx: Tx, workspaceId: string, id: string) =>
  assessmentStore(tx).byId(workspaceId, id);

/**
 * Drafts one interview's guide (AIV-P2-003) as the system, in the worker's workspace transaction: the interviews
 * module's guide job calls it after `InterviewScheduled.v1`. The jobs, evidence and candidates reads come from the
 * worker's composition root; `ai` undefined (no model) drafts a failed guide.
 */
export const createGuideDrafter =
  (config: Omit<GuidePorts, 'latest'>) => (tx: Tx, workspaceId: string, input: Parameters<typeof draftGuide>[3]) =>
    draftGuide(
      { ...config, latest: (t, w, candidateId, jobId) => assessmentStore(t).latest(w, candidateId, jobId) },
      tx,
      workspaceId,
      input,
    );

/** What a release moved and how often a person corrected a prompt (AIV-P2-252, ADR-012), per workspace scope: counts only. */
export function createReleaseEffects(db: Db): ReleaseEffects {
  return {
    effectsFor: (workspaceId, facts) => withWorkspace(db, workspaceId, (tx) => releaseEffects(tx, workspaceId, facts)),
  };
}

/** The operator console's AI quality read (AIV-P1-127) on the app's pool: one workspace-scoped transaction per call. */
export function createQualitySignals(db: Db): QualitySignals {
  return {
    countsFor: (workspaceId, since) => withWorkspace(db, workspaceId, (tx) => qualityCounts(tx, workspaceId, since)),
    agreementFor: (workspaceId, since) =>
      withWorkspace(db, workspaceId, async (tx) =>
        agreementByMonth(await calibrationViewsSince(tx, workspaceId, since)),
      ),
  };
}

/** Who applied to what, read in the worker's transaction (the intake module's `createApplicationReads`). */
type ApplicationsPort = {
  jobsForCandidate(tx: Tx, workspaceId: string, candidateId: string): Promise<string[]>;
  candidatesForJob(tx: Tx, workspaceId: string, jobId: string): Promise<string[]>;
  submittedToClient: FirstPassPorts['submittedToClient'];
};

type WorkerConfig = {
  audit: Pick<AuditContract, 'record'>;
  approvedRubric: WorkerPorts['approvedRubric'];
  evidenceForJob: WorkerPorts['evidenceForJob'];
  applications: ApplicationsPort;
  ai?: FirstPassPorts['ai'];
  identifiersOf: FirstPassPorts['identifiersOf'];
  now?: () => Date;
  /** A match run's way on (AIV-P2-021): each mapping answer settles one person, and the last queues the next batch. */
  match?: Pick<RunPorts, 'evidence' | 'candidatesForJobs'>;
  /** Asks again later for a first pass line a model outage lost (AIV-P1-424). */
  scheduler?: Scheduler;
  /** Intake's `ApplicationReleased.v1` (AIV-P2-160), which the worker sends here only while evidence mapping is off. */
  released?: EventDefinition<{ applicationId: string; candidateId: string; jobId: string }>;
  /**
   * Whether the job is open (the jobs module's `readJobAsSystem`): neither new evidence (AIV-P1-747) nor a one-off
   * re-score (AIV-P1-766) scores a closed one.
   */
  jobOpen: RunPorts['jobOpen'];
};

const workerPorts = (config: WorkerConfig): WorkerPorts => ({
  storeFor: assessmentStore,
  auditScoreChange: auditWith(config.audit),
  approvedRubric: config.approvedRubric,
  evidenceForJob: config.evidenceForJob,
  firstPassFor: firstPassStore,
  ai: config.ai,
  identifiersOf: config.identifiersOf,
  ...(config.scheduler && {
    onOutage: async (_error: unknown, { workspaceId, candidateId, jobId }) => {
      const now = config.now?.() ?? new Date();
      await config.scheduler?.schedule(
        ASSESSMENT_QUEUE,
        newEnvelope(FirstPassLineRequestedV1, { workspaceId, payload: { candidateId, jobId }, occurredAt: now }),
        new Date(now.getTime() + MODEL_RETRY_MS),
      );
    },
  }),
  submittedToClient: config.applications.submittedToClient,
  matched: async (tx, workspaceId, jobId, candidateId) => {
    if ((await matchStore(tx).check(workspaceId, jobId, candidateId)) === null) return null;
    return (await config.applications.candidatesForJob(tx, workspaceId, jobId)).includes(candidateId)
      ? 'added'
      : 'only';
  },
  newId: () => uuidv7(),
  now: config.now ?? (() => new Date()),
});

type ReassessConfig = WorkerConfig & { db: Db; workspaceIds(): Promise<string[]> };

/**
 * A one-off re-assessment, as the system, of the candidates `pick` lists, one job per workspace-scoped transaction,
 * through the same path as the queue's jobs. Each new result is audited as a score change with `note`, the last write
 * of its transaction; a rerun finds nothing left and writes nothing. Closed jobs are left alone (AIV-P1-766): `JobReopened.v1`
 * scores one again when a person reopens it.
 */
const reassessJob =
  (config: ReassessConfig, pick: 'legacy' | 'rescorable' | 'every', note: string) =>
  async (): Promise<{ workspaces: number; jobsChecked: number }> => {
    const ports = workerPorts(config);
    const ids = await config.workspaceIds();
    // Jobs checked, not jobs written: a job whose rubric is no longer approved is skipped by assessForJob and stays
    // listed, so a rerun checks it again; its results keep what they hold until its next approved version.
    let jobsChecked = 0;
    for (const workspaceId of ids) {
      const legacy = await withWorkspace(config.db, workspaceId, (tx) => assessmentStore(tx)[pick](workspaceId));
      for (const { jobId, candidateIds } of legacy) {
        jobsChecked += await withWorkspace(config.db, workspaceId, async (tx) => {
          // SAFETY: a closed job's scores stay as they were; reopening it scores its applicants with today's formula.
          // shortcut: someone a match run checked who never applied is not an applicant, so their skipped result waits for
          // their next check; rerun the one-off after the reopening if that is seen to matter.
          if (!(await config.jobOpen(tx, workspaceId, jobId))) return 0;
          await assessForJob(ports, tx, workspaceId, jobId, candidateIds, {
            cause: 'rubric',
            causeId: jobId,
            // shortcut: an English literal, as the classifier note above; key it in en.json when audit notes are translated.
            note,
          });
          return 1;
        });
      }
    }
    return { workspaces: ids.length, jobsChecked };
  };

/** The one-off backfill of verified levels (AIV-P1-263): every candidate whose latest result predates them. */
export const createVerifiedBackfillJob = (config: ReassessConfig) =>
  reassessJob(config, 'legacy', 'Re-assessed with the current scoring to add the verified share.');

/**
 * The one-off re-score after the cap at the level needed (AIV-P1-271): every candidate whose latest result holds scores
 * other than today's formula gives its own competencies, so a ranking never mixes the two formulas for long.
 */
export const createCappedRescoreJob = (config: ReassessConfig) =>
  reassessJob(
    config,
    'rescorable',
    'Re-assessed with the capped scoring: 100 means the work meets every level the job asked for.',
  );

/**
 * The one-off re-assessment after one CV line counts once (AIV-P1-285): every candidate, since a stored result holds no
 * line identity to pick by; only the results that change are stored and audited, so a rerun writes nothing.
 */
export const createCvLineRescoreJob = (config: ReassessConfig) =>
  reassessJob(config, 'every', 'Re-assessed so one CV line widens "up to" once.');

/** Why a score fell when a repository with no commit matched to the candidate stopped counting (AIV-P1-459). */
const UNMATCHED_AUTHORSHIP_NOTE = 'Authorship unclear: no commits matched; evidence no longer counted';

/**
 * The `assessment` queue's worker jobs (AIV-P1-031): each scores the candidates an event touches against the job's
 * approved rubric version and stores a result only when it changed, as the system in the envelope's workspace.
 * `EvidenceMapped.v1` scores that candidate for that job; `RubricApproved.v1`, `JobReopened.v1` and
 * `EvidenceRecorded.v1` reach this queue only while evidence mapping is off (apps/backend/worker), and score every
 * applicant of the job, or every open job of the candidate. Each also makes the stored result's first pass (AIV-P1-020): its "What it rests on" line through `ai` (none
 * without a model) with the person's identifiers redacted. The jobs, evidence, intake and candidates reads come from the
 * worker's composition root.
 */
export function createAssessmentHandlers(config: WorkerConfig): Handler<unknown>[] {
  const ports = workerPorts(config);
  const settle = async (tx: Tx, workspaceId: string, input: Parameters<typeof settleMatch>[3]): Promise<void> => {
    if (!config.match) return;
    await settleMatch(
      {
        ...config.match,
        jobOpen: config.jobOpen,
        matchStoreFor: matchStore,
        approvedRubric: config.approvedRubric,
        now: ports.now,
      },
      tx,
      workspaceId,
      input,
    );
  };
  return [
    {
      event: FirstPassLineRequestedV1,
      inbox,
      consumer: 'assessment.first-pass-line',
      holdsWhileCalling: true,
      handle: async (tx, { candidateId, jobId }, envelope, delivery) => {
        const { workspaceId } = envelope;
        const rubric = await config.approvedRubric(tx, workspaceId, jobId);
        if (!rubric) return;
        await ports.storeFor(tx).lock(workspaceId, candidateId, jobId);
        const result = await ports.storeFor(tx).latest(workspaceId, candidateId, jobId);
        if (result?.rubricVersionId !== rubric.id) return;
        // Two re-assessments in one outage ask twice: the first answer is enough.
        const pass = await ports.firstPassFor(tx).latest(workspaceId, candidateId, jobId, rubric.id);
        if (pass?.resultId === result.id && pass.restsOn) return;
        await runFirstPass(
          {
            ...ports,
            // Thrown, so the consumer tries this message again; past its window the pass keeps no line.
            onOutage: async (error) => {
              if (delivery?.last === false) throw error;
            },
          },
          tx,
          workspaceId,
          { result, rubric, evidence: await config.evidenceForJob(tx, workspaceId, candidateId, jobId), replace: true },
        );
      },
    } satisfies Handler<{ candidateId: string; jobId: string }>,
    {
      event: EvidenceMappedV1,
      inbox,
      consumer: 'assessment.evidence-mapped',
      holdsWhileCalling: true,
      handle: async (
        tx,
        {
          candidateId,
          jobId,
          rubricVersionId,
          mappingId,
          classifierVersion,
          unmatchedAuthorship,
          githubProven,
          narrowedReferences,
          heldReadings,
          evidenceSignature,
        },
        envelope,
      ) => {
        // shortcut: English literals the score history shows as stored, like the default note above; key them in en.json
        // when audit notes are translated (Arabic, AIV-P5).
        const note = [
          classifierVersion && `repository re-read: classifier version ${classifierVersion}`,
          unmatchedAuthorship && UNMATCHED_AUTHORSHIP_NOTE,
          githubProven && 'GitHub account proven',
          narrowedReferences && 'Corroboration narrowed to confirmed claims',
          heldReadings && 'Code reading level held to what its cited findings show',
        ]
          .filter(Boolean)
          .join('; ');
        // Before the assessment, whose audit entry stays the last write (AGENTS.md 3.6). A mapping against a guide
        // since replaced settles too: the run then finds the guide moved and stops.
        await settle(tx, envelope.workspaceId, {
          jobId,
          candidateId,
          outcome: 'checked',
          signature: evidenceSignature,
        });
        await assessForJob(
          ports,
          tx,
          envelope.workspaceId,
          jobId,
          [candidateId],
          { cause: 'evidence', causeId: mappingId, ...(note && { note }) },
          rubricVersionId,
        );
      },
    } satisfies Handler<{
      candidateId: string;
      jobId: string;
      rubricVersionId: string;
      mappingId: string;
      classifierVersion?: number | undefined;
      unmatchedAuthorship?: true | undefined;
      githubProven?: true | undefined;
      narrowedReferences?: true | undefined;
      heldReadings?: true | undefined;
      evidenceSignature?: string | undefined;
    }>,
    {
      event: EvidenceMappingFailedV1,
      inbox,
      consumer: 'assessment.mapping-failed',
      handle: (tx, { candidateId, jobId, reason, evidenceSignature }, envelope) =>
        settle(tx, envelope.workspaceId, { jobId, candidateId, outcome: reason, signature: evidenceSignature }),
    } satisfies Handler<{
      candidateId: string;
      jobId: string;
      reason: 'budget' | 'failed';
      evidenceSignature?: string | undefined;
    }>,
    {
      event: ContradictionResolvedV1,
      inbox,
      consumer: 'assessment.contradiction-resolved',
      holdsWhileCalling: true,
      handle: (tx, { candidateId, jobId, rubricVersionId, comparisonId }, envelope) =>
        assessForJob(
          ports,
          tx,
          envelope.workspaceId,
          jobId,
          [candidateId],
          { cause: 'contradiction', causeId: comparisonId },
          rubricVersionId,
        ),
    } satisfies Handler<{ candidateId: string; jobId: string; rubricVersionId: string; comparisonId: string }>,
    {
      event: RubricApprovedV1,
      inbox,
      consumer: 'assessment.rubric-approved',
      holdsWhileCalling: true,
      handle: async (tx, { jobId, rubricVersionId }, envelope) =>
        assessForJob(
          ports,
          tx,
          envelope.workspaceId,
          jobId,
          await config.applications.candidatesForJob(tx, envelope.workspaceId, jobId),
          { cause: 'rubric', causeId: rubricVersionId },
        ),
    } satisfies Handler<{ jobId: string; rubricVersionId: string; supersededVersionId: string | null }>,
    {
      event: EvidenceRecordedV1,
      inbox,
      consumer: 'assessment.evidence-recorded',
      holdsWhileCalling: true,
      async handle(tx, { candidateId, sourceId }, envelope) {
        for (const jobId of await config.applications.jobsForCandidate(tx, envelope.workspaceId, candidateId))
          // SAFETY: a closed job's scores stay as they were; `JobReopened.v1` below scores what it missed.
          if (await config.jobOpen(tx, envelope.workspaceId, jobId))
            await assessForJob(ports, tx, envelope.workspaceId, jobId, [candidateId], {
              cause: 'evidence',
              causeId: sourceId,
            });
      },
    } satisfies Handler<{ candidateId: string; sourceId: string; itemIds: string[] }>,
    {
      event: JobReopenedV1,
      inbox,
      consumer: 'assessment.job-reopened',
      holdsWhileCalling: true,
      async handle(tx, { jobId }, envelope) {
        // Closed again before this was delivered: the next reopening asks.
        if (!(await config.jobOpen(tx, envelope.workspaceId, jobId))) return;
        await assessForJob(
          ports,
          tx,
          envelope.workspaceId,
          jobId,
          await config.applications.candidatesForJob(tx, envelope.workspaceId, jobId),
          { cause: 'evidence', causeId: jobId },
        );
      },
    } satisfies Handler<{ jobId: string }>,
    ...(config.released
      ? [
          {
            event: config.released,
            inbox,
            consumer: 'assessment.application-released',
            holdsWhileCalling: true,
            handle: (tx, { applicationId, candidateId, jobId }, envelope) =>
              assessForJob(ports, tx, envelope.workspaceId, jobId, [candidateId], {
                cause: 'evidence',
                causeId: applicationId,
              }),
          } satisfies Handler<{ applicationId: string; candidateId: string; jobId: string }>,
        ]
      : []),
  ];
}
