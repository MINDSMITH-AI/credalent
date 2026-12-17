// "Suggested rubric change" on Calibrate (AIV-P2-072): the model turns the reasons people gave for "should be higher"
// and "should be lower" into weight changes, this module works out their effect on the ranking in code, and a person
// proposes them as a new draft rubric version or keeps the version in force. Nothing here changes a score or a rank:
// the job is ranked on its approved version until someone approves the new one (AIV-P1-031, AGENTS.md 1.5).
import {
  competencyKey,
  detectUnusualContent,
  MAX_MOVE,
  suggestRubricChangeRequest,
  type AiClient,
  type Identifiers,
  type RubricChangeInput,
} from '@credalent/ai';
import type { Tx } from '@credalent/db';
import { JobError, type JobsContract, type RubricVersion } from '@credalent/jobs';
import { log } from '@credalent/observability';
import { ForbiddenError, type Action, type InWorkspace, type WorkspaceContext } from '@credalent/workspaces';
import { z } from 'zod';
import type { RecordedView } from '../domain/calibration.ts';
import { reweighed, type WeightChange } from '../domain/reweigh.ts';
import { rank, type Ports } from './assessment.ts';
import type { CalibrationStore } from './calibration.ts';
import { unusable } from './explain.ts';

/**
 * "Propose as rubric version N" as the page sends it back: the version it was suggested on, the weight changes and the
 * views it cites. The changes keep the total (what one competency gains others lose), name each competency once and
 * change each by at most `MAX_MOVE` points; the use case checks `from` against the approved version. Issue messages name the rule only.
 */
const proposalInput = z
  .strictObject({
    jobId: z.uuid(),
    rubricVersionId: z.uuid(),
    weights: z
      .array(
        z.strictObject({
          competencyId: z.uuid(),
          from: z.int().min(1).max(100),
          to: z.int().min(1).max(100),
        }),
      )
      .min(2)
      .max(3),
    views: z
      .array(z.strictObject({ candidateId: z.uuid(), userId: z.uuid() }))
      .min(1)
      .max(60),
  })
  .refine((p) => p.weights.reduce((sum, w) => sum + w.to - w.from, 0) === 0, {
    path: ['weights'],
    message: 'weights_total',
  })
  .refine((p) => new Set(p.weights.map((w) => w.competencyId)).size === p.weights.length, {
    path: ['weights'],
    message: 'competency_twice',
  })
  .refine((p) => p.weights.every((w) => w.from !== w.to), { path: ['weights'], message: 'no_change' })
  // The suggestion's own limit (assessment.suggestRubricChange): a proposal "From calibration" moves no more.
  .refine((p) => p.weights.every((w) => Math.abs(w.to - w.from) <= MAX_MOVE), {
    path: ['weights'],
    message: 'move_too_large',
  });
export type ProposalInput = z.input<typeof proposalInput>;

/** The reason a draft version proposed from Calibrate carries (its change note). */
export const FROM_CALIBRATION = 'From calibration';

/** A view the suggestion cites: whose view of which candidate. */
export type CitedView = { candidateId: string; userId: string };

/**
 * The section's state for the job's calibration on its approved version: `none` ("No rubric change suggested."): nobody
 * gave a reason, the model could not be asked, or its answer was rejected; `suggested` with the weight changes, the views
 * they cite and how many of those an AI drafted, and each cited candidate's rank now and under the change; `proposed`
 * or `kept` once a person chose (the draft's or the kept version's number, and for a draft the version still in force).
 * `version` is the approved version's number.
 */
export type RubricSuggestion =
  | { status: 'none'; version: number }
  | {
      status: 'suggested';
      rubricVersionId: string;
      version: number;
      weights: (WeightChange & { name: string })[];
      views: CitedView[];
      drafted: number;
      moves: { candidateId: string; from: number; to: number }[];
      topThreeSame: boolean;
    }
  | { status: 'proposed'; version: number; inForce: number }
  | { status: 'kept'; version: number };

export type CalibrationChangePorts = Pick<Ports, 'authorize' | 'rankingJob' | 'storeFor' | 'applicants'> & {
  calibrationFor(tx: Tx): CalibrationStore;
  ai: Pick<AiClient, 'generateStructured'>;
  /** The approved version's competencies by id, in the guide's order (the jobs module's `approvedRubric`). */
  approvedRubric(
    tx: Tx,
    workspaceId: string,
    jobId: string,
  ): Promise<{
    id: string;
    competencies: readonly { id: string; name: string; weightPercent: number; levelNeeded: number }[];
  } | null>;
  identifiersOf(ctx: WorkspaceContext, candidateId: string): Promise<Identifiers | undefined>;
  jobs: Pick<JobsContract, 'getApprovedRubric' | 'listRubricVersions' | 'saveRubric' | 'submitRubric'>;
  /** Writes a `calibration.change_*` entry about the calibration in `ctx.tx`: the last statement before commit. */
  auditChoice(
    ctx: WorkspaceContext,
    calibrationId: string,
    action: 'calibration.change_proposed' | 'calibration.change_kept',
    after: Record<string, string | number>,
  ): Promise<void>;
  /** The calibration's audit entries, oldest first, read in `ctx.tx`. */
  choicesOf(
    ctx: WorkspaceContext,
    calibrationId: string,
  ): Promise<{ action: string; after?: Record<string, unknown> | null | undefined }[]>;
};

const none = (version: number, reason?: string): RubricSuggestion => {
  // The reason only: no output, quote, reason or name reaches the log (AGENTS.md 1.2).
  if (reason)
    log.warn({ 'credalent.ai.task': 'assessment.suggestRubricChange', 'error.type': reason }, 'no rubric change');
  return { status: 'none', version };
};

const viewId = (v: CitedView) => `${v.candidateId}/${v.userId}`;

export function calibrationChangeUseCases(ports: CalibrationChangePorts) {
  const { authorize, rankingJob, storeFor, applicants, calibrationFor, jobs } = ports;

  /** The job once `actions` are authorised on it; a job outside the context's scope is refused, as if it did not exist. */
  const onJob = async (ctx: WorkspaceContext, jobId: string, ...actions: Action[]) => {
    const job = await rankingJob(ctx, jobId);
    if (!job) throw new ForbiddenError();
    for (const action of actions) await authorize(ctx, action, job.resource);
    return job;
  };

  /** The job's results of its current applicants, as `listRanking` ranks them. */
  const results = async (ctx: WorkspaceContext, jobId: string) => {
    const all = await storeFor(ctx.tx).listForJob(ctx.workspaceId, jobId);
    const current =
      applicants && ((await applicants(ctx.tx, ctx.workspaceId, [jobId])).get(jobId) ?? new Set<string>());
    return current ? all.filter((r) => current.has(r.candidateId)) : all;
  };

  /**
   * The choice a person already made on this calibration, if any: the latest keep, or the latest proposal while its
   * draft still waits for approval. A draft returned or taken back to draft no longer says "sent", and the suggestion
   * is offered again (proposing then is `stale` while that draft is open).
   */
  const chosen = async (ctx: WorkspaceContext, jobId: string, calibrationId: string) => {
    const entry = (await ports.choicesOf(ctx, calibrationId))
      .filter((e) => e.action === 'calibration.change_proposed' || e.action === 'calibration.change_kept')
      .at(-1);
    if (!entry) return null;
    const version = Number(entry.after?.['version']);
    if (entry.action === 'calibration.change_kept') return { status: 'kept', version } satisfies RubricSuggestion;
    const draft = (await jobs.listRubricVersions(ctx, jobId))?.find((v) => v.id === entry.after?.['rubricVersionId']);
    return draft?.status === 'awaiting_approval'
      ? ({ status: 'proposed', version, inForce: Number(entry.after?.['fromVersion']) } satisfies RubricSuggestion)
      : null;
  };

  /** The read step: authorises, and gives the choice already made or everything the model call needs. */
  async function prepare(ctx: WorkspaceContext, jobId: string) {
    const job = await onJob(ctx, jobId, 'calibration.record');
    if (!job.approvedVersionId) return { done: null };
    const found = await calibrationFor(ctx.tx).forVersion(ctx.workspaceId, jobId, job.approvedVersionId);
    if (!found) return { done: null };
    const approved = await jobs.getApprovedRubric(ctx, jobId);
    const rubric = await ports.approvedRubric(ctx.tx, ctx.workspaceId, jobId);
    if (!approved || rubric?.id !== found.rubricVersionId || approved.id !== rubric.id) return { done: null };
    const decided = await chosen(ctx, jobId, found.id);
    if (decided) return { done: decided };

    const ranked = await results(ctx, jobId);
    const rows = rank(ranked, rubric.id);
    // A reason is a view of someone still ranked: one whose candidate left the ranking has nothing to move.
    // SAFETY: a reason holding chat-template or tool-call syntax (AIV-P1-070) is never sent, so the model can neither
    // obey nor cite it; the view stays the person's, read by people. Prose instructions are a member's own words
    // ("Please rank her higher, …") and go as data in the untrusted block; an AI draft cannot carry one (#1324).
    // shortcut: only machine syntax is left out; leave out prose aimed at an AI too if reasons ever come from elsewhere.
    const views = (await calibrationFor(ctx.tx).views(ctx.workspaceId, found.id)).filter(
      (v): v is RecordedView & { view: 'higher' | 'lower'; reason: string } =>
        v.view !== 'agree' &&
        !!v.reason &&
        !detectUnusualContent(v.reason).some((f) => f.reason !== 'instruction') &&
        rows.some((r) => r.candidateId === v.candidateId),
    );
    if (views.length === 0) return { done: none(approved.version) };
    const candidateIds = [...new Set(views.map((v) => v.candidateId))];
    const people: Identifiers[] = [];
    for (const id of candidateIds) {
      const person = await ports.identifiersOf(ctx, id);
      // SAFETY: fails closed: with one person's identifiers unknown, no reason is sent.
      if (!person) return { done: none(approved.version, 'MissingIdentifiers') };
      people.push(person);
    }
    // A reason may name another candidate ("should rank above …"): every ranked person's identifiers go too.
    // shortcut: one identifiers read per ranked candidate; batch it in the candidates module if a job passes ~200.
    const others: Identifiers[] = [];
    for (const row of rows.filter((r) => !candidateIds.includes(r.candidateId))) {
      const person = await ports.identifiersOf(ctx, row.candidateId);
      if (person) others.push(person);
    }
    const input: RubricChangeInput = {
      competencies: rubric.competencies.map(({ name, weightPercent, levelNeeded }) => ({
        name,
        weightPercent,
        levelNeeded,
      })),
      candidates: candidateIds.map((id) => {
        const row = rows.find((r) => r.candidateId === id);
        return {
          rank: row?.rank ?? 0,
          levels: rubric.competencies.map((c) => {
            const skill = row?.skills.find((s) => s.competencyId === c.id);
            return { proven: skill?.proven ?? 0, claimed: skill?.claimed ?? 0 };
          }),
        };
      }),
      ranked: rows.length,
      views: views.map((v) => ({ candidate: candidateIds.indexOf(v.candidateId), view: v.view })),
    };
    return { workspaceId: ctx.workspaceId, approved, rubric, ranked, views, input, people, others };
  }

  return {
    /**
     * The suggestion for the job's calibration on its approved version: one model call on the reasons of "should be
     * higher" and "should be lower" (names and contacts replaced, reasons marked as data), then each cited candidate's
     * rank now and under the change, computed here (`reweighed`, `rank`) and never stored. Null until a calibration is
     * started on an approved version. `calibration.record` on the job, checked before anything is read or asked
     * (`ForbiddenError` for interviewers and anyone not on the job). Reads in one `inWorkspace` step, asks with none open.
     */
    // shortcut: not stored, so each visit with a reason to read is one model call; store it per set of views if pilot
    // recruiters reopen Calibrate often before choosing.
    async suggestRubricChange(inWorkspace: InWorkspace, jobId: string): Promise<RubricSuggestion | null> {
      const read = await inWorkspace((ctx) => prepare(ctx, jobId));
      if ('done' in read) return read.done;
      const { approved, rubric, ranked, views, input, people, others } = read;
      let answer;
      try {
        answer = await ports.ai.generateStructured({
          ...suggestRubricChangeRequest(
            input,
            views.map((v) => ({ id: viewId(v), kind: 'document' as const, text: v.reason })),
          ),
          workspaceId: read.workspaceId,
          jobId,
          // Every ranked person's identifiers are replaced in every reason (ADR-006 point 7, AIV-P1-080).
          identifiers: {
            names: people.flatMap((p) => p.names),
            emails: [...people, ...others].flatMap((p) => p.emails),
            phones: [...people, ...others].flatMap((p) => p.phones),
            others: others.flatMap((p) => p.names),
          },
        });
      } catch (error) {
        if (!unusable(error)) throw error;
        return none(approved.version, error.name);
      }
      if (!answer.change) return none(approved.version);

      const byKey = new Map(rubric.competencies.map((c, i) => [competencyKey(i), c]));
      // A weight listed unchanged is no change: only the moved ones are shown and proposed.
      const weights = answer.change.weights.flatMap(({ competency, from, to }) => {
        if (from === to) return [];
        const c = byKey.get(competency);
        return c ? [{ competencyId: c.id, name: c.name, from, to }] : [];
      });
      // The citation check gave back the views' own ids: every cited view exists (AGENTS.md 3.12).
      const cited = new Set(answer.change.citations.map((c) => c.sourceId));
      const citedViews = views.filter((v) => cited.has(viewId(v)));
      const before = rank(ranked, rubric.id);
      const after = rank(reweighed(ranked, weights), rubric.id);
      const rankIn = (rows: typeof before, id: string) => rows.find((r) => r.candidateId === id)?.rank ?? 0;
      const top = (rows: typeof before) => rows.slice(0, 3).map((r) => r.candidateId);
      return {
        status: 'suggested',
        rubricVersionId: rubric.id,
        version: approved.version,
        weights,
        views: citedViews.map(({ candidateId, userId }) => ({ candidateId, userId })),
        drafted: citedViews.filter((v) => v.origin === 'ai_draft').length,
        moves: [...new Set(citedViews.map((v) => v.candidateId))].map((id) => ({
          candidateId: id,
          from: rankIn(before, id),
          to: rankIn(after, id),
        })),
        topThreeSame: top(before).join() === top(after).join(),
      };
    },

    /**
     * "Propose as rubric version N": the approved version's competencies with the suggested weights saved as the next
     * draft version (`saveRubric`, change note "From calibration") and sent for approval (`submitRubric`, `alongside`
     * queues the approval email), then `calibration.change_proposed` audited last with the cited views. Scores and ranks
     * stay on the approved version until it is approved (ADR-014). `calibration.record` and `rubric.edit` on the job
     * (`ForbiddenError` for interviewers and hiring owners, nothing written); a zod error for a malformed input;
     * `JobError('stale')`, nothing written, when the version is no longer the approved one, another version is open, a
     * `from` is not the weight now or a cited view is not the calibration's.
     */
    async proposeRubricChange(
      ctx: WorkspaceContext,
      raw: ProposalInput,
      alongside?: (sent: RubricVersion) => Promise<void>,
    ): Promise<{ version: number }> {
      const input = proposalInput.parse(raw);
      const job = await onJob(ctx, input.jobId, 'calibration.record', 'rubric.edit');
      if (job.approvedVersionId !== input.rubricVersionId) throw new JobError('stale');
      const store = calibrationFor(ctx.tx);
      const found = await store.forVersion(ctx.workspaceId, input.jobId, input.rubricVersionId);
      const approved = await jobs.getApprovedRubric(ctx, input.jobId);
      const rubric = await ports.approvedRubric(ctx.tx, ctx.workspaceId, input.jobId);
      if (!found || !approved || !rubric || approved.id !== input.rubricVersionId || rubric.id !== approved.id)
        throw new JobError('stale');
      const recorded = await store.views(ctx.workspaceId, found.id);
      const cited = input.views.map((v) => recorded.find((r) => viewId(r) === viewId(v) && r.reason));
      const to = new Map(input.weights.map((w) => [w.competencyId, w]));
      const fits =
        cited.every(Boolean) &&
        input.weights.every((w) =>
          rubric.competencies.some((c) => c.id === w.competencyId && c.weightPercent === w.from),
        ) &&
        approved.competencies.every((c, i) => c.name === rubric.competencies[i]?.name);
      if (!fits) throw new JobError('stale');
      const competencies = approved.competencies.map((c, i) => ({
        ...c,
        weightPercent: to.get(rubric.competencies[i]?.id ?? '')?.to ?? c.weightPercent,
      }));
      // Another open version makes this `stale` in saveRubric: a proposal never overwrites someone's draft.
      const saved = await jobs.saveRubric(ctx, input.jobId, {
        successStatement: approved.successStatement,
        changeNote: FROM_CALIBRATION,
        competencies,
        base: { versionId: approved.id, revision: approved.revision },
      });
      const sent = await jobs.submitRubric(ctx, saved.id, alongside);
      await ports.auditChoice(ctx, found.id, 'calibration.change_proposed', {
        jobId: input.jobId,
        rubricVersionId: sent.id,
        version: sent.version,
        fromVersionId: approved.id,
        fromVersion: approved.version,
        views: input.views.map(viewId).join(' '),
        drafted: cited.filter((v) => v?.origin === 'ai_draft').length,
      });
      return { version: sent.version };
    },

    /**
     * "Keep version N": records the choice (`calibration.change_kept`, the kept version) and changes nothing else.
     * Access and `stale` as `proposeRubricChange`.
     */
    async keepRubricVersion(ctx: WorkspaceContext, jobId: string, rubricVersionId: string): Promise<void> {
      const job = await onJob(ctx, jobId, 'calibration.record', 'rubric.edit');
      if (job.approvedVersionId !== rubricVersionId) throw new JobError('stale');
      const found = await calibrationFor(ctx.tx).forVersion(ctx.workspaceId, jobId, rubricVersionId);
      const approved = await jobs.getApprovedRubric(ctx, jobId);
      if (!found || approved?.id !== rubricVersionId) throw new JobError('stale');
      await ports.auditChoice(ctx, found.id, 'calibration.change_kept', {
        jobId,
        rubricVersionId,
        version: approved.version,
      });
    },
  };
}
