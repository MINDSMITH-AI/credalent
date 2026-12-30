// Calibrate (AIV-P2-070): the recruiter and the hiring owner check six candidates against their own judgement. A view
// writes one row and its audit entry and nothing else: no score, rank or stage changes, and nothing that scores or
// ranks reads it (architecture rule `calibration-not-ranking`). The reason stays in the database (AGENTS.md 1.2).
import { CANDIDATE_PLACEHOLDER, draftCalibrationRequest, SchemaMismatch, type AiClient } from '@credalent/ai';
import type { Tx } from '@credalent/db';
import { log } from '@credalent/observability';
import { ForbiddenError, type Action, type InWorkspace, type WorkspaceContext } from '@credalent/workspaces';
import {
  agreement,
  chooseSix,
  viewInput,
  type MovedTogether,
  type Origin,
  type PersonAgreement,
  type RecordedView,
  type View,
  type ViewInput,
} from '../domain/calibration.ts';
import type { JobRanking, Ports, RankingRow } from './assessment.ts';
import { KIND, unusable, type ExplainPorts } from './explain.ts';

export type Calibration = { id: string; jobId: string; rubricVersionId: string; candidateIds: string[] };

/** The calibration store over a workspace-scoped transaction. Every method filters by `workspaceId`. */
export type CalibrationStore = {
  forVersion(workspaceId: string, jobId: string, rubricVersionId: string): Promise<Calibration | null>;
  byId(workspaceId: string, id: string): Promise<Calibration | null>;
  /** Inserts the calibration unless the job already has one on that rubric version. */
  insert(row: Calibration & { workspaceId: string; startedBy: string; startedAt: Date }): Promise<void>;
  /** The calibration's views, oldest first. */
  views(workspaceId: string, calibrationId: string): Promise<RecordedView[]>;
  /** Inserts the person's view of the candidate, or replaces their earlier one. */
  upsertView(row: RecordedView & { workspaceId: string; calibrationId: string; recordedAt: Date }): Promise<void>;
};

/**
 * A job's calibration on its approved rubric version: `awaiting_rubric` until one is approved, `not_started` until
 * someone starts it, then the six (`candidateIds`, in rank order when it started), their ranking rows now (rank, backed
 * score, "up to" and the one-line reason's citation; a candidate no longer ranked has none), every view with its
 * reason and origin, "{agreed} of {candidateIds.length}" and the AI-drafted count per person, and the candidates two people moved the same way.
 */
export type CalibrationSummary =
  | { status: 'awaiting_rubric' }
  | { status: 'not_started'; rubricVersionId: string }
  | {
      status: 'started';
      calibrationId: string;
      rubricVersionId: string;
      candidateIds: string[];
      rows: RankingRow[];
      views: RecordedView[];
      people: PersonAgreement[];
      movedTogether: MovedTogether[];
    };

/** Seals a draft's fields so a confirm can prove the server produced that view and reason (infrastructure/calibration.ts). */
export type DraftSeal = {
  sign(fields: readonly string[]): string;
  verify(fields: readonly string[], seal: string): boolean;
};

/** What "Calibrate with AI" reads besides the calibration (AIV-P2-142); the app's composition root wires each. */
export type DraftPorts = Pick<ExplainPorts, 'evidence' | 'identifiersOf' | 'approvedRubric'> & {
  ai: Pick<AiClient, 'generateStructured'>;
  /** The job's title as the context may see it, or null. */
  jobTitle(ctx: WorkspaceContext, jobId: string): Promise<string | null>;
  seal: DraftSeal;
};

/** One cited source of a draft: the evidence item, its source's label and the exact words quoted. */
export type DraftCitation = { itemId: string; label: string; quote: string };
/** One drafted view, with the seal a confirm sends back to store it as `ai_draft`. */
export type CalibrationDraft = { view: View; reason: string | null; citations: DraftCitation[]; seal: string };
/**
 * The six drafts, in the calibration's order: `draft` null when that candidate's answer was rejected or could not be
 * asked for. `failed` when none was drafted (no AI, the budget spent, every answer rejected).
 */
export type DraftedViews =
  | { status: 'drafted'; calibrationId: string; drafts: { candidateId: string; draft: CalibrationDraft | null }[] }
  | { status: 'failed' };

/** What a seal covers: the person, the calibration, the candidate, the view and the reason as stored. */
const sealFields = (
  ctx: Pick<WorkspaceContext, 'workspaceId' | 'userId'>,
  calibrationId: string,
  candidateId: string,
  view: View,
  reason: string | null,
) => [ctx.workspaceId, ctx.userId, calibrationId, candidateId, view, reason ?? ''];

// A placeholder the model repeats in a reason reads as words, as in a suggested question.
const plain = (text: string) => text.replaceAll(CANDIDATE_PLACEHOLDER, 'the candidate');

type DraftAsk = {
  jobId: string;
  workspaceId: string;
  labels: ReadonlyMap<string, string>;
  identifiers: Awaited<ReturnType<DraftPorts['identifiersOf']>>;
  request: ReturnType<typeof draftCalibrationRequest>;
};

/**
 * One candidate's draft, or null when the model could not be asked or its answer was rejected (off the schema, citing
 * a source it was not given, "lower" on thin evidence): that card stays blank and the others keep theirs.
 */
async function drafted(
  ai: DraftPorts['ai'],
  { jobId, workspaceId, labels, identifiers, request }: DraftAsk,
  seal: (view: View, reason: string | null) => string,
): Promise<CalibrationDraft | null> {
  try {
    // The citation check (AGENTS.md 3.12): every quote is checked against this candidate's own evidence first.
    const { draft } = await ai.generateStructured({ ...request, workspaceId, jobId, identifiers });
    const reason = draft.view === 'agree' || !draft.reason ? null : plain(draft.reason).trim();
    // AIV-P1-776: one line is listed once, from the first source to cite it; a quote inside another from the same
    // source is that line again.
    const lines = draft.citations.map((c) => c.quote.replace(/\s+/g, ' ').trim());
    const once = draft.citations.filter(
      (c, i) =>
        !lines.some((other, j) =>
          other === lines[i] ? j < i : draft.citations[j]?.sourceId === c.sourceId && other.includes(lines[i] ?? ''),
        ),
    );
    return {
      view: draft.view,
      reason,
      citations: once.map((c) => ({ itemId: c.sourceId, label: labels.get(c.sourceId) ?? '', quote: c.quote })),
      seal: seal(draft.view, reason),
    };
  } catch (error) {
    if (!unusable(error)) throw error;
    // The rule's name only: no output, quote, reason or candidate value reaches the log (AGENTS.md 1.2).
    log.warn(
      {
        'credalent.ai.task': 'assessment.draftCalibration',
        'error.type': error.name,
        code: error instanceof SchemaMismatch ? (error.rules[0]?.split(':')[1] ?? 'schema') : error.name,
      },
      'calibration view not drafted',
    );
    return null;
  }
}

export type CalibrationPorts = Pick<Ports, 'authorize' | 'rankingJob' | 'newId' | 'now'> & {
  listRanking(ctx: WorkspaceContext, jobId: string): Promise<JobRanking>;
  calibrationFor(tx: Tx): CalibrationStore;
  /** Writes `calibration.view_recorded` in `ctx.tx`: the last statement before commit (AGENTS.md 3.6). Never the reason. */
  auditView(
    ctx: WorkspaceContext,
    candidateId: string,
    after: { calibrationId: string; jobId: string; view: View; origin: Origin },
  ): Promise<void>;
  /** "Calibrate with AI"; without it the draft throws and every view is stored as the person's. */
  draft?: DraftPorts;
};

export function calibrationUseCases(ports: CalibrationPorts) {
  const { authorize, rankingJob, listRanking, calibrationFor } = ports;

  /** The job once `action` is authorised on it; a job outside the context's scope is refused, as if it did not exist. */
  const onJob = async (ctx: WorkspaceContext, jobId: string, action: Action) => {
    const job = await rankingJob(ctx, jobId);
    if (!job) throw new ForbiddenError();
    await authorize(ctx, action, job.resource);
    return job;
  };

  const summary = async (ctx: WorkspaceContext, jobId: string): Promise<CalibrationSummary> => {
    const { approvedVersionId } = await onJob(ctx, jobId, 'calibration.view');
    if (!approvedVersionId) return { status: 'awaiting_rubric' };
    const store = calibrationFor(ctx.tx);
    const found = await store.forVersion(ctx.workspaceId, jobId, approvedVersionId);
    if (!found) return { status: 'not_started', rubricVersionId: approvedVersionId };
    const ranking = await listRanking(ctx, jobId);
    const views = await store.views(ctx.workspaceId, found.id);
    return {
      status: 'started',
      calibrationId: found.id,
      rubricVersionId: approvedVersionId,
      candidateIds: found.candidateIds,
      rows: ranking.status === 'ranked' ? ranking.rows.filter((r) => found.candidateIds.includes(r.candidateId)) : [],
      views,
      ...agreement(found.candidateIds, views),
    };
  };

  return {
    /**
     * Starts the job's calibration on its approved rubric version, fixing the six (`chooseSix` over the scored rows of
     * the ranking), or returns the one already started. Stores nothing while no rubric version is approved or nobody is
     * scored. `calibration.record` on the job.
     */
    async startCalibration(ctx: WorkspaceContext, jobId: string): Promise<CalibrationSummary> {
      const { approvedVersionId } = await onJob(ctx, jobId, 'calibration.record');
      if (!approvedVersionId) return { status: 'awaiting_rubric' };
      const store = calibrationFor(ctx.tx);
      if (!(await store.forVersion(ctx.workspaceId, jobId, approvedVersionId))) {
        const ranking = await listRanking(ctx, jobId);
        // A result citing nothing has no score to check against anyone's judgement (AIV-P1-325).
        const candidateIds = ranking.status === 'ranked' ? chooseSix(ranking.rows.filter((r) => !r.notYetScored)) : [];
        if (candidateIds.length === 0) return { status: 'not_started', rubricVersionId: approvedVersionId };
        await store.insert({
          id: ports.newId(),
          workspaceId: ctx.workspaceId,
          jobId,
          rubricVersionId: approvedVersionId,
          candidateIds,
          startedBy: ctx.userId,
          startedAt: ports.now(),
        });
      }
      return summary(ctx, jobId);
    },

    /** `calibration.view` on the job. Writes nothing. */
    calibrationSummary: summary,

    /**
     * Records the person's view of one of the six, replacing their earlier one, and audits it (actor, candidate, view,
     * origin, time; never the reason) as the last statement. A zod error, before anything is read, when "higher" or "lower" has
     * no reason. `calibration.record` on the calibration's job; `ForbiddenError`, recording nothing, for anyone else, a
     * calibration the context cannot see or of a rubric version no longer approved, or a candidate not among its six. Changes no score, rank or stage.
     */
    recordView: (ctx: WorkspaceContext, raw: ViewInput): Promise<void> => record(ctx, [raw]),

    /**
     * "Confirm all" (AIV-P2-142): `recordView` for several views of one calibration, all or none, each audited; the
     * audit entries are the last statements, after every view is written.
     */
    recordViews: (ctx: WorkspaceContext, raws: readonly ViewInput[]): Promise<void> => record(ctx, raws),

    /**
     * "Calibrate with AI" (AIV-P2-142): a draft of the person's view of each of the six, one model call per candidate
     * on their evidence alone (nobody's views are sent), each citing that candidate's evidence. Stores nothing: the
     * drafts go back to the person, each with its seal, and only `recordView` stores a view once they confirm it.
     * `calibration.record` on the job, checked before anything is read or asked: `ForbiddenError` otherwise. Null
     * while the calibration is not started on the approved rubric version. Two steps (AIV-P1-169): authorise and read
     * in one `inWorkspace` transaction, then ask the model with none open.
     */
    async draftCalibration(inWorkspace: InWorkspace, jobId: string): Promise<DraftedViews | null> {
      const draft = ports.draft;
      if (!draft) throw new Error('Calibrate with AI is not wired in this app');
      const prepared = await inWorkspace((ctx) => prepareDraft(ctx, draft, jobId));
      if (!prepared) return null;
      const { asks, calibrationId, scope } = prepared;
      const sign = (candidateId: string) => (view: View, reason: string | null) =>
        draft.seal.sign(sealFields(scope, calibrationId, candidateId, view, reason));
      // SAFETY: no transaction is open here: six slow answers hold no pooled connection (AIV-P1-169).
      const drafts = await Promise.all(
        asks.map(async ({ candidateId, ask }) => ({
          candidateId,
          draft: ask && (await drafted(draft.ai, ask, sign(candidateId))),
        })),
      );
      return drafts.some((d) => d.draft) ? { status: 'drafted', calibrationId, drafts } : { status: 'failed' };
    },
  };

  /** Writes the views of one calibration, then audits each: the audit writes are the last statements (AGENTS.md 3.6). */
  async function record(ctx: WorkspaceContext, raws: readonly ViewInput[]) {
    const inputs = raws.map((raw) => viewInput.parse(raw));
    const calibrationId = inputs[0]?.calibrationId;
    if (!calibrationId || inputs.some((input) => input.calibrationId !== calibrationId)) throw new ForbiddenError();
    const store = calibrationFor(ctx.tx);
    const found = await store.byId(ctx.workspaceId, calibrationId);
    if (!found) throw new ForbiddenError();
    const { approvedVersionId } = await onJob(ctx, found.jobId, 'calibration.record');
    // A calibration of a superseded rubric version is closed: its views would tune a rubric no longer in force.
    if (
      found.rubricVersionId !== approvedVersionId ||
      inputs.some((input) => !found.candidateIds.includes(input.candidateId))
    )
      throw new ForbiddenError();
    const rows = inputs.map((input) => {
      // SAFETY: the origin is the server's: `ai_draft` only with the seal of this person's draft of this view and reason.
      const sealed = sealFields(ctx, found.id, input.candidateId, input.view, input.reason);
      const origin: Origin = input.draft && ports.draft?.seal.verify(sealed, input.draft) ? 'ai_draft' : 'person';
      return { ...input, origin };
    });
    for (const row of rows)
      await store.upsertView({
        workspaceId: ctx.workspaceId,
        calibrationId: found.id,
        candidateId: row.candidateId,
        userId: ctx.userId,
        view: row.view,
        reason: row.reason,
        origin: row.origin,
        recordedAt: ports.now(),
      });
    for (const row of rows)
      await ports.auditView(ctx, row.candidateId, {
        calibrationId: found.id,
        jobId: found.jobId,
        view: row.view,
        origin: row.origin,
      });
  }

  /** The read step: authorises, then everything the six model calls need, as plain data. */
  async function prepareDraft(ctx: WorkspaceContext, draft: DraftPorts, jobId: string) {
    // SAFETY: authorised before anything is read or any model is asked.
    const { approvedVersionId } = await onJob(ctx, jobId, 'calibration.record');
    if (!approvedVersionId) return null;
    const found = await calibrationFor(ctx.tx).forVersion(ctx.workspaceId, jobId, approvedVersionId);
    const ranking = found && (await listRanking(ctx, jobId));
    const rubric = await draft.approvedRubric(ctx.tx, ctx.workspaceId, jobId);
    const title = await draft.jobTitle(ctx, jobId);
    if (!found || ranking?.status !== 'ranked' || rubric?.id !== approvedVersionId || title === null) return null;
    const names = new Map(rubric.competencies.map((c) => [c.id, c.name]));
    const asks: { candidateId: string; ask: DraftAsk | null }[] = [];
    for (const candidateId of found.candidateIds) {
      const row = ranking.rows.find((r) => r.candidateId === candidateId);
      const items = row ? (await draft.evidence(ctx, candidateId, jobId)).filter((item) => item.excerpt.trim()) : [];
      if (!row || items.length === 0) {
        asks.push({ candidateId, ask: null });
        continue;
      }
      const request = draftCalibrationRequest(
        { title },
        {
          rank: row.rank,
          ranked: ranking.rows.length,
          backedScore: row.backedScore,
          upperBound: row.upperBound,
          competencies: row.skills.flatMap((s) => {
            const name = names.get(s.competencyId);
            return name ? [{ ...s, name }] : [];
          }),
          evidence: items.map((item) => ({
            evidence: `${item.strength}, ${item.provenance}`,
            mappedTo: item.competencies.flatMap((link) => names.get(link.competencyId) ?? []),
          })),
        },
        items.map((item) => ({ id: item.id, kind: KIND[item.source.kind], text: item.excerpt })),
      );
      asks.push({
        candidateId,
        ask: {
          jobId,
          workspaceId: ctx.workspaceId,
          labels: new Map(items.map((item) => [item.id, item.source.label])),
          identifiers: await draft.identifiersOf(ctx, candidateId),
          request,
        },
      });
    }
    return { asks, calibrationId: found.id, scope: { workspaceId: ctx.workspaceId, userId: ctx.userId } };
  }
}
