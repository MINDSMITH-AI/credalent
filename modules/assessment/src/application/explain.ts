import {
  AiUnavailable,
  recordFallback,
  BudgetExceeded,
  CANDIDATE_PLACEHOLDER,
  ContentFiltered,
  EXPLAIN_RANKING_VERSION,
  EXPLAIN_REFUSED,
  InvalidCitation,
  MissingIdentifiers,
  SchemaMismatch,
  SourceTooLong,
  UncitedOutput,
  explainRankingRequest,
  figuresQuoted,
  type AiClient,
  type Identifiers,
  type Source,
} from '@credalent/ai';
import type { Tx } from '@credalent/db';
import type { EvidenceItemView } from '@credalent/evidence';
import { log } from '@credalent/observability';
import type { InWorkspace, WorkspaceContext } from '@credalent/workspaces';
import {
  citationOf,
  factsOf,
  fill,
  statementAllowed,
  FACTS_ID,
  SECOND_SOURCE,
  templateStatements,
  type ExplainSource,
  type ExplanationStatement,
} from '../domain/explain.ts';
import type { Ports } from './assessment.ts';

/**
 * A ranking explanation (AIV-P1-033): `ai` when the model wrote it, `template` when it was built without one and must
 * be shown as "Summary generated without AI". `resultId` is the snapshot it explains.
 */
export type RankingExplanation = { resultId: string; source: 'ai' | 'template'; statements: ExplanationStatement[] };

export type ExplanationStore = {
  /** An accepted answer is under the prompt version; a refused one is an empty list under EXPLAIN_REFUSED (AIV-P1-779). */
  get(workspaceId: string, resultId: string, promptVersion: string): Promise<ExplanationStatement[] | null>;
  put(row: {
    resultId: string;
    promptVersion: string;
    workspaceId: string;
    statements: ExplanationStatement[];
    createdAt: Date;
  }): Promise<void>;
};

/** What the explanation reads besides the snapshot; the app's composition root wires each from its module. */
export type ExplainPorts = Pick<Ports, 'storeFor' | 'authorize' | 'candidateJob' | 'now'> & {
  explanationsFor(tx: Tx): ExplanationStore;
  ai: Pick<AiClient, 'generateStructured'>;
  /** The job's approved rubric version and its competencies' names (the jobs module's `approvedRubric`). */
  approvedRubric(
    tx: Tx,
    workspaceId: string,
    jobId: string,
  ): Promise<{ id: string; competencies: readonly { id: string; name: string }[] } | null>;
  /** The candidate's evidence for the job (the evidence contract's `listEvidenceForCandidate`). */
  evidence(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<EvidenceItemView[]>;
  /** The person's identifiers the client replaces in every source (ADR-006 point 7); undefined: none known. */
  identifiersOf(ctx: WorkspaceContext, candidateId: string): Promise<Identifiers | undefined>;
};

// The kinds the client's citation contract knows (citations.ts SourceKind), for each evidence source kind.
export const KIND: Record<EvidenceItemView['source']['kind'], Source['kind']> = {
  cv: 'cv',
  repository: 'repo',
  document: 'document',
  shipped_product: 'document',
  reference_call: 'reference',
  portal_submission: 'document',
  interview_note: 'interview',
  assessment: 'document',
  portfolio: 'document',
  certification: 'document',
};

// The model could not give a usable answer: the template is shown instead. Anything else (a bug, a database error)
// still throws. Errors carry the task and a reason, never output or candidate values (AGENTS.md 1.2).
export const unusable = (error: unknown): error is Error =>
  error instanceof AiUnavailable ||
  error instanceof ContentFiltered ||
  error instanceof BudgetExceeded ||
  error instanceof SourceTooLong ||
  error instanceof MissingIdentifiers ||
  error instanceof InvalidCitation ||
  error instanceof SchemaMismatch ||
  error instanceof UncitedOutput;

// The model answered and code refused the answer: the same request would be paid for again to the same end.
const refused = (error: Error) =>
  error instanceof SchemaMismatch || error instanceof UncitedOutput || error instanceof InvalidCitation;

export function explainUseCases(ports: ExplainPorts) {
  return {
    /**
     * Why the candidate's latest snapshot is what it is, in up to three statements each citing a snapshot fact or an
     * evidence item. The score's numbers are filled from the snapshot, in a statement and in a quote of the facts; a
     * figure of the work stands only where the statement quotes it from the excerpt it cites. A statement with no
     * citation, or with a placeholder the snapshot has no fact for, is dropped; an answer off the schema or citing a source it was not given is rejected
     * and the template shown. Cached per snapshot and prompt version. Null with no snapshot, or one on a rubric
     * version that is no longer the approved one (it is being scored again). `candidate.view` on the job, as `getLatestAssessment`.
     * A refused answer is remembered per snapshot and EXPLAIN_REFUSED, so the template shows at once; a model that did not
     * answer (outage, content filter, budget) is asked again (AIV-P1-779).
     * Three steps (AIV-P1-421): authorise and read in one `inWorkspace` transaction, ask the model with none open, then
     * store in another, which authorises again.
     */
    // shortcut: two requests for one snapshot may both call the model (the first answer is kept); lock per snapshot if
    // pilot traffic shows it.
    // shortcut: a refusal stands until a new snapshot, prompt version or rules number (EXPLAIN_REFUSED), bumped by hand.
    async explainRanking(
      inWorkspace: InWorkspace,
      candidateId: string,
      jobId: string,
    ): Promise<RankingExplanation | null> {
      const prepared = await inWorkspace((ctx) => prepare(ctx, candidateId, jobId));
      if ('done' in prepared) return prepared.done;
      const { snapshotId, facts, template, shown, identifiers, workspaceId } = prepared;
      let statements: ExplanationStatement[] = [];
      try {
        // SAFETY: no transaction is open here: a slow model holds no pooled connection (AIV-P1-421).
        const answer = await ports.ai.generateStructured({
          ...explainRankingRequest(
            shown.map((s) => ({ id: s.id, kind: s.kind === 'facts' ? 'document' : KIND[s.kind], text: s.text })),
          ),
          workspaceId,
          jobId,
          identifiers,
        });
        const byId = new Map(shown.map((s) => [s.id, s]));
        statements = answer.statements.flatMap(({ text, citations }) => {
          const filled = fill(text.replaceAll(CANDIDATE_PLACEHOLDER, 'the candidate'), facts.values);
          const cites = citations.flatMap((c) => {
            const source = byId.get(c.sourceId);
            return (source && citationOf(source, c.quote, facts.values)) ?? [];
          });
          // Again on the quotes as stored: redaction may have cut the part of a quote that held a figure.
          const quoted = figuresQuoted(
            text,
            cites.filter((c) => c.itemId !== null).map((c) => c.quote),
          );
          // The model is told the rules; code decides (statementAllowed).
          return filled === null || !statementAllowed(text, facts) || !quoted || cites.length === 0
            ? []
            : [{ text: filled, citations: cites }];
        });
      } catch (error) {
        if (!unusable(error)) throw error;
        // The error name only: no output, quote or candidate value reaches the log.
        log.warn(
          { 'credalent.ai.task': 'assessment.explainRanking', 'error.type': (error as Error).name },
          'ranking explanation fell back to the template',
        );
        if (!refused(error)) {
          await recordFallback('assessment.explainRanking', workspaceId, jobId);
          return template;
        }
      }
      if (statements.length === 0) await recordFallback('assessment.explainRanking', workspaceId, jobId);
      return inWorkspace(async (ctx) => {
        // Authorised again: the member's access may have changed while the model answered.
        await authorized(ctx, candidateId, jobId);
        const cache = ports.explanationsFor(ctx.tx);
        // Stored for the snapshot it was asked for; an answer already stored for it wins (`put` drops the second). A refusal
        // has its own key, so it never stands in an accepted answer's way.
        await cache.put({
          resultId: snapshotId,
          promptVersion: statements.length ? EXPLAIN_RANKING_VERSION : EXPLAIN_REFUSED,
          workspaceId: ctx.workspaceId,
          statements,
          createdAt: ports.now(),
        });
        // Re-read, so a concurrent viewer whose answer lost the insert shows the stored text, not its own.
        const stored = await cache.get(ctx.workspaceId, snapshotId, EXPLAIN_RANKING_VERSION);
        return stored ? { resultId: snapshotId, source: 'ai' as const, statements: stored } : template;
      });
    },
  };

  async function authorized(ctx: WorkspaceContext, candidateId: string, jobId: string) {
    await ports.authorize(ctx, 'candidate.view', (await ports.candidateJob(ctx, candidateId, jobId)) ?? undefined);
  }

  /** The read step: authorises, and gives the stored answer or the template, or everything the model call needs. */
  async function prepare(ctx: WorkspaceContext, candidateId: string, jobId: string) {
    const { storeFor, explanationsFor, approvedRubric, evidence, identifiersOf } = ports;
    await authorized(ctx, candidateId, jobId);
    const snapshot = await storeFor(ctx.tx).latest(ctx.workspaceId, candidateId, jobId);
    if (!snapshot) return { done: null };
    // Read only after the job was authorised above, as the ranked page does.
    const rubric = await approvedRubric(ctx.tx, ctx.workspaceId, jobId);
    if (rubric?.id !== snapshot.rubricVersionId) return { done: null };
    const cache = explanationsFor(ctx.tx);
    const cached = await cache.get(ctx.workspaceId, snapshot.id, EXPLAIN_RANKING_VERSION);
    const refusedBefore = !cached && (await cache.get(ctx.workspaceId, snapshot.id, EXPLAIN_REFUSED)) !== null;

    // shortcut: evidence read after the snapshot, so an item recorded since is not yet in the snapshot's citations and
    // one cited by it but no longer listed is left out; the next snapshot catches up.
    const facts = factsOf(
      snapshot,
      new Map(rubric.competencies.map((c) => [c.id, c.name])),
      await evidence(ctx, candidateId, jobId),
    );
    const template = { resultId: snapshot.id, source: 'template' as const, statements: templateStatements(facts) };
    // Not counted again: the fallback was counted when the answer was refused (the alert divides fallbacks by calls).
    if (refusedBefore) return { done: template };
    // SAFETY: a stored answer saying "independently checked" with no second source now is not shown (AGENTS.md 1.6).
    if (cached)
      return {
        done:
          facts.counts.checked === 0 && cached.some((s) => SECOND_SOURCE.test(s.text))
            ? template
            : { resultId: snapshot.id, source: 'ai' as const, statements: cached },
      };
    if (facts.factsText === null) return { done: template };
    const shown: ExplainSource[] = [
      { id: FACTS_ID, label: 'Snapshot', kind: 'facts', text: facts.factsText },
      ...facts.items,
    ];
    return {
      snapshotId: snapshot.id,
      facts,
      template,
      shown,
      identifiers: await identifiersOf(ctx, candidateId),
      workspaceId: ctx.workspaceId,
    };
  }
}
