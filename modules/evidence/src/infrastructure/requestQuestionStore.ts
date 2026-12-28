import type { Tx } from '@credalent/db/client';
import { and, asc, desc, eq, exists, isNotNull, isNull, notExists, or, sql } from 'drizzle-orm';
import type { QuestionAnswer, RequestQuestion } from '../domain/questions.ts';
import type { RequestQuestionStore } from '../application/questions.ts';
import {
  documentRead,
  linkRead,
  portalSubmission,
  request,
  requestAnswer,
  requestItem,
  requestQuestion,
  requestQuestionAnswer,
} from './schema.ts';

const ofQuestions = (workspaceId: string, requestId: string) =>
  and(eq(requestQuestion.workspaceId, workspaceId), eq(requestQuestion.requestId, requestId));
const ofAnswers = (workspaceId: string, requestId: string) =>
  and(eq(requestQuestionAnswer.workspaceId, workspaceId), eq(requestQuestionAnswer.requestId, requestId));

/**
 * A request's questions and their answers (AIV-P2-163) over a workspace-scoped transaction. The `workspace_id` filter
 * here is the first layer; row-level security on the transaction's `app.workspace_id` is the second (ADR-005).
 * Never evidence: nothing that reads, maps or scores evidence imports this store (architecture rule facts-not-ranking).
 */
export function requestQuestionStore(tx: Tx): RequestQuestionStore {
  /** A read of one of the request's submitted files or links that has not run yet. */
  const pendingRead = (table: typeof documentRead | typeof linkRead) =>
    tx
      .select({ one: sql`1` })
      .from(portalSubmission)
      .innerJoin(
        table,
        and(eq(table.workspaceId, portalSubmission.workspaceId), eq(table.sourceId, portalSubmission.sourceId)),
      )
      .where(
        and(
          eq(portalSubmission.workspaceId, request.workspaceId),
          eq(portalSubmission.requestId, request.id),
          eq(table.status, 'pending'),
        ),
      );
  return {
    // Here, not in the submission store: the ingest and mapping files never name the question answers (architecture
    // rule facts-not-ranking). It returns ids only, never an answer.
    // shortcut: a request that asked only for the listed profile (AIV-P1-210) has no request_answer row, so once answered
    // it is not listed here (unless it also holds a question answer or the facts block); list it when AIV-P1-042's
    // follow-up (#106) reads the submitted repository.
    async answered(workspaceId, requestedBy) {
      const rows = await tx
        .select({
          requestId: request.id,
          candidateId: request.candidateId,
          jobId: request.jobId,
          ingestedAt: request.ingestedAt,
        })
        .from(request)
        .where(
          and(
            eq(request.workspaceId, workspaceId),
            eq(request.requestedBy, requestedBy),
            eq(request.status, 'answered'),
            isNotNull(request.ingestedAt),
            // Something she sent is left to look at: "Delete what I sent" empties the first two.
            or(
              exists(
                tx
                  .select({ one: sql`1` })
                  .from(requestAnswer)
                  .where(
                    and(eq(requestAnswer.workspaceId, request.workspaceId), eq(requestAnswer.requestId, request.id)),
                  ),
              ),
              exists(
                tx
                  .select({ one: sql`1` })
                  .from(requestQuestionAnswer)
                  .where(
                    and(
                      eq(requestQuestionAnswer.workspaceId, request.workspaceId),
                      eq(requestQuestionAnswer.requestId, request.id),
                    ),
                  ),
              ),
              // A request with no item (AIV-P2-229) is listed for its "Practical facts": they are intake's and that
              // deletion does not remove them. One with items keeps today's rule: no answer, no card.
              // shortcut: so listed when she left the whole block empty, which this module cannot see, while a request
              // of optional questions all left empty is not; ask intake from My desk's loader if recruiters open cards
              // that hold nothing.
              and(
                sql`cardinality(${request.factsAsked}) > 0`,
                notExists(
                  tx
                    .select({ one: sql`1` })
                    .from(requestItem)
                    .where(
                      and(eq(requestItem.workspaceId, request.workspaceId), eq(requestItem.requestId, request.id)),
                    ),
                ),
              ),
            ),
            notExists(pendingRead(documentRead)),
            notExists(pendingRead(linkRead)),
          ),
        )
        .orderBy(desc(request.ingestedAt));
      return rows.flatMap((r) => (r.ingestedAt ? [{ ...r, ingestedAt: r.ingestedAt }] : []));
    },
    async list(workspaceId, requestId) {
      const rows = await tx
        .select()
        .from(requestQuestion)
        .where(ofQuestions(workspaceId, requestId))
        .orderBy(asc(requestQuestion.position));
      return rows.map((r): RequestQuestion => ({
        id: r.id,
        type: r.type,
        label: r.label,
        help: r.help,
        required: r.required,
        options: r.options ?? [],
        competencyId: r.competencyId,
        task: r.task,
        minutes: r.minutes as RequestQuestion['minutes'],
        aiPolicy: r.aiPolicy,
      }));
    },
    async replace(workspaceId, requestId, questions) {
      // Their answers go with them (cascade); a draft has none.
      await tx.delete(requestQuestion).where(ofQuestions(workspaceId, requestId));
      if (questions.length > 0)
        await tx.insert(requestQuestion).values(
          questions.map((q, position) => ({
            ...q,
            workspaceId,
            requestId,
            position,
            options: q.options.length ? q.options : null,
          })),
        );
    },
    async answers(workspaceId, requestId) {
      const rows = await tx
        .select()
        .from(requestQuestionAnswer)
        .where(ofAnswers(workspaceId, requestId))
        .orderBy(asc(requestQuestionAnswer.questionId));
      return rows.map((r): QuestionAnswer => ({
        questionId: r.questionId,
        text: r.text,
        number: r.number,
        yes: r.yesNo,
        choices: r.choices,
        fileId: r.fileId,
        link: r.link,
        declined: r.declined,
        aiUse: r.aiUse,
      }));
    },
    async replaceAnswers(workspaceId, requestId, answers, at) {
      await tx.delete(requestQuestionAnswer).where(ofAnswers(workspaceId, requestId));
      if (answers.length > 0)
        await tx
          .insert(requestQuestionAnswer)
          .values(answers.map(({ yes, ...a }) => ({ ...a, yesNo: yes, workspaceId, requestId, updatedAt: at })));
    },
    async reviews(workspaceId, requestId) {
      const rows = await tx
        .select({ questionId: requestQuestionAnswer.questionId, rating: requestQuestionAnswer.reviewRating })
        .from(requestQuestionAnswer)
        .where(and(ofAnswers(workspaceId, requestId), isNotNull(requestQuestionAnswer.reviewRating)));
      return rows.flatMap((r) => (r.rating ? [{ questionId: r.questionId, rating: r.rating }] : []));
    },
    async markReviewed(workspaceId, requestId, questionId, sourceId, rating) {
      const changed = await tx
        .update(requestQuestionAnswer)
        .set({ reviewSourceId: sourceId, reviewRating: rating })
        .where(
          and(
            ofAnswers(workspaceId, requestId),
            eq(requestQuestionAnswer.questionId, questionId),
            isNull(requestQuestionAnswer.reviewSourceId),
          ),
        )
        .returning({ questionId: requestQuestionAnswer.questionId });
      return changed.length === 1;
    },
    // shortcut: the newest sent request only, so a later request with no questions hides an earlier one's answers on the
    // profile; take the newest request that has questions if recruiters send several requests per candidate and job.
    async newestSent(workspaceId, candidateId, jobId) {
      const [row] = await tx
        .select({ id: request.id, sentAt: request.sentAt, status: request.status, ingestedAt: request.ingestedAt })
        .from(request)
        .where(
          and(
            eq(request.workspaceId, workspaceId),
            eq(request.candidateId, candidateId),
            eq(request.jobId, jobId),
            // Sent: a draft closed unsent has no send time.
            isNotNull(request.sentAt),
          ),
        )
        // Ids are UUIDv7, so two sent in one clock reading still order newest first.
        .orderBy(desc(request.sentAt), desc(request.id))
        .limit(1);
      return row?.sentAt
        ? {
            requestId: row.id,
            sentAt: row.sentAt,
            // Sent by the candidate: answered, or since closed once the worker took the answers in (as the profile's
            // "Answers to your request" reads it, AIV-P1-276).
            answered: row.status === 'answered' || (row.status === 'closed' && row.ingestedAt !== null),
          }
        : null;
    },
  };
}
