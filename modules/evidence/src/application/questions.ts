import type { Tx } from '@credalent/db';
import { ForbiddenError, type Action, type JobResource, type WorkspaceContext } from '@credalent/workspaces';
import {
  asksForSchema,
  quotesAnswer,
  reviewedLimit,
  reviewedStrength,
  workReviewSchema,
  type ReviewRating,
} from '../domain/credentials.ts';
import { EvidenceError, type Strength } from '../domain/evidence.ts';
import type { AnsweredRequest, PortalSubmissionStore } from './portalSubmissions.ts';
import {
  factAsksSchema,
  questionsSchema,
  wordingSchema,
  type QuestionAnswer,
  type RequestQuestion,
} from '../domain/questions.ts';
import { claimGroups } from '../domain/request.ts';
import type { Ports } from './evidence.ts';
import { requestAccess, type RequestPorts } from './requests.ts';

/**
 * A request's questions and their answers (AIV-P2-163), over one workspace-scoped transaction; every method filters by
 * `workspaceId`. Never evidence: no file that reads, maps or scores evidence may import it (architecture rule
 * facts-not-ranking), so an answer is never a source, never mapped and never sent to a model.
 */
export type RequestQuestionStore = {
  /**
   * Answered requests `requestedBy` sent, processed, with no read of theirs still to run and something she sent left to
   * look at: an answer to an item or a question (none after a deletion), or, for a request with no item, the
   * "Practical facts" it asked for, which intake holds (AIV-P2-229); newest first.
   */
  answered(workspaceId: string, requestedBy: string): Promise<AnsweredRequest[]>;
  /** The request's questions in the order the candidate sees them. */
  list(workspaceId: string, requestId: string): Promise<RequestQuestion[]>;
  /** Replaces every question of the request with `questions`, in their order. */
  replace(workspaceId: string, requestId: string, questions: readonly RequestQuestion[]): Promise<void>;
  answers(workspaceId: string, requestId: string): Promise<QuestionAnswer[]>;
  /** Replaces every answer of the request with `answers`. */
  replaceAnswers(workspaceId: string, requestId: string, answers: readonly QuestionAnswer[], at: Date): Promise<void>;
  /** The request's reviewed work samples (AIV-P2-114). */
  reviews(workspaceId: string, requestId: string): Promise<{ questionId: string; rating: ReviewRating }[]>;
  /** Records the review on the answer once; false when it was already reviewed or there is no answer. */
  markReviewed(
    workspaceId: string,
    requestId: string,
    questionId: string,
    sourceId: string,
    rating: ReviewRating,
  ): Promise<boolean>;
  /** The candidate's newest sent request for the job; null when none was sent. */
  newestSent(
    workspaceId: string,
    candidateId: string,
    jobId: string,
  ): Promise<{ requestId: string; sentAt: Date; answered: boolean } | null>;
};

/**
 * "You told us" on the profile (AIV-P2-163): the questions of the candidate's newest sent request for the job and her
 * answer to each, null while unanswered. `answered` false while she has not sent them. `fileId` and `link` are null for
 * a member who may not open raw candidate files (AGENTS.md 1.9).
 */
export type QuestionAnswers = {
  requestId: string;
  sentAt: Date;
  answered: boolean;
  rows: {
    question: RequestQuestion;
    answer: QuestionAnswer | null;
    /** A work sample a person rated (AIV-P2-114); null while unreviewed. */
    review: ReviewRating | null;
  }[];
  /** The member may submit a scorecard on the job, so may review a work sample. */
  canReview: boolean;
};

export type QuestionPorts = Pick<
  RequestPorts,
  'requestStoreFor' | 'authorize' | 'audit' | 'approvedRubric' | 'jobsInReach'
> &
  Pick<Ports, 'candidateJob'> & {
    requestQuestionStoreFor(tx: Tx): RequestQuestionStore;
    submissionStoreFor(tx: Tx): Pick<PortalSubmissionStore, 'insert'>;
    recordWorkSample(ctx: WorkspaceContext, input: RecordWorkSample): Promise<{ sourceId: string }>;
  };

/** Ids and counts only on every audit entry: never a question's text or an answer (AGENTS.md 1.2). */
export function questionUseCases(p: QuestionPorts) {
  /** The draft, its row locked to the transaction's end, so a send racing the edit waits for it. */
  const lockDraft = async (ctx: WorkspaceContext, requestId: string) => {
    const found = await p.requestStoreFor(ctx.tx).get(ctx.workspaceId, requestId, true);
    if (!found) throw new EvidenceError('request_not_found');
    if (found.status !== 'draft') throw new EvidenceError('request_status');
    return found;
  };

  const onRequest = requestAccess(p);

  const may = (ctx: WorkspaceContext, action: Action, resource?: JobResource) =>
    p.authorize(ctx, action, resource).then(
      () => true,
      (error: unknown) => {
        if (error instanceof ForbiddenError) return false;
        throw error;
      },
    );

  return {
    /** A request's questions, in order (the preview's editor). Admins and recruiters. */
    async listRequestQuestions(ctx: WorkspaceContext, requestId: string): Promise<RequestQuestion[]> {
      // A read, so a recruiter in a group also has it on a job they only look at (ADR-029 point 11).
      await onRequest(ctx, ctx.reach ? 'evidence_request.view' : 'candidate.create', requestId);
      return p.requestQuestionStoreFor(ctx.tx).list(ctx.workspaceId, requestId);
    },

    /**
     * A person's questions for a draft, the whole list in its order: added, edited, moved or removed. Nothing is sent.
     * A work sample must name a competency of the job's approved rubric (`not_on_rubric`); anything else off the
     * schema is `questions`. Audited `evidence_request.edited` with ids and counts, last. Admins and recruiters.
     */
    async saveRequestQuestions(ctx: WorkspaceContext, requestId: string, input: unknown): Promise<void> {
      // SAFETY: mutation check: removed this authorize -> request-questions.test.ts "Scenario Outline: Only the job's admins and recruiters" failed
      await onRequest(ctx, 'candidate.create', requestId);
      const parsed = questionsSchema.safeParse(input);
      if (!parsed.success) throw new EvidenceError('questions');
      const questions = parsed.data;
      const found = await lockDraft(ctx, requestId);
      if (questions.some((q) => q.type === 'work_sample')) {
        const rubric = await p.approvedRubric?.(ctx.tx, ctx.workspaceId, found.jobId);
        // SAFETY: a work sample is for a competency the job's approved rubric holds, never one the client names freely.
        // SAFETY: mutation check: removed the throw below -> request-questions.test.ts outside-the-guide case failed
        if (
          questions.some((q) => q.type === 'work_sample' && !rubric?.competencies.some((c) => c.id === q.competencyId))
        )
          throw new EvidenceError('not_on_rubric');
      }
      const store = p.requestQuestionStoreFor(ctx.tx);
      const before = (await store.list(ctx.workspaceId, requestId)).length;
      await store.replace(ctx.workspaceId, requestId, questions);
      await p.audit(ctx, {
        action: 'evidence_request.edited',
        subject: { type: 'evidence_request', id: requestId },
        before: { questions: before },
        after: { status: 'draft', questions: questions.length, questionIds: questions.map((q) => q.id).join(',') },
      });
    },

    /**
     * Adds, changes or removes (none) the "Practical facts" block on a draft (AIV-P2-163): which facts it asks
     * (`FACT_ASKS`), never a value; `fact_asks` for anything else. The candidate's answers go to the application's
     * practical facts as hers when she sends; nothing here scores. Audited `evidence_request.edited` with the parts'
     * names, last. Admins and recruiters.
     */
    async saveRequestFacts(ctx: WorkspaceContext, requestId: string, input: unknown): Promise<void> {
      // SAFETY: mutation check: removed this authorize -> evidence-request-facts.test.ts "only the job's admins and recruiters" failed
      await onRequest(ctx, 'candidate.create', requestId);
      const parsed = factAsksSchema.safeParse(input);
      if (!parsed.success) throw new EvidenceError('fact_asks');
      const found = await lockDraft(ctx, requestId);
      const before = found.factsAsked ?? [];
      if (before.join() === parsed.data.join()) return;
      await p.requestStoreFor(ctx.tx).setFactsAsked(ctx.workspaceId, requestId, parsed.data);
      await p.audit(ctx, {
        action: 'evidence_request.edited',
        subject: { type: 'evidence_request', id: requestId },
        before: { facts: before.join(',') },
        after: { status: 'draft', facts: parsed.data.join(',') },
      });
    },

    /**
     * A person's wording of one claim or competency ask on a draft (`competencyId`: the item as the upload page keys
     * it), shown on the upload page in place of the item's text; a claim on several competencies is one item, reworded
     * whole. `request_item` for a link item or any id the draft does not hold. Audited `evidence_request.edited` with
     * the item ids, never the words, last. Admins and recruiters.
     */
    async saveRequestItemWording(
      ctx: WorkspaceContext,
      requestId: string,
      competencyId: string,
      wording: string,
    ): Promise<void> {
      await onRequest(ctx, 'candidate.create', requestId);
      const parsed = wordingSchema.safeParse(wording);
      if (!parsed.success) throw new EvidenceError('item_wording');
      const found = await lockDraft(ctx, requestId);
      const group = claimGroups(found.items).find((g) => g.sourceId === null && g.competencyIds.includes(competencyId));
      if (!group) throw new EvidenceError('request_item');
      if (
        (await p.requestStoreFor(ctx.tx).setWording(ctx.workspaceId, requestId, group.competencyIds, parsed.data)) === 0
      )
        throw new EvidenceError('request_item');
      await p.audit(ctx, {
        action: 'evidence_request.edited',
        subject: { type: 'evidence_request', id: requestId },
        after: { status: 'draft', items: group.competencyIds.join(',') },
      });
    },

    /**
     * "You told us" (AIV-P2-163): every role granted the candidate's job reads the questions and the text answers; only
     * a member who may open raw files gets the file id and the link (AGENTS.md 1.9). Null when no sent request asked
     * a question.
     */
    async getQuestionAnswers(
      ctx: WorkspaceContext,
      candidateId: string,
      jobId: string,
    ): Promise<QuestionAnswers | null> {
      const job = (await p.candidateJob(ctx, candidateId, jobId)) ?? undefined;
      await p.authorize(ctx, 'candidate.view', job);
      const store = p.requestQuestionStoreFor(ctx.tx);
      const sent = await store.newestSent(ctx.workspaceId, candidateId, jobId);
      if (!sent) return null;
      const questions = await store.list(ctx.workspaceId, sent.requestId);
      if (questions.length === 0) return null;
      const answers = sent.answered ? await store.answers(ctx.workspaceId, sent.requestId) : [];
      const reviews = sent.answered ? await store.reviews(ctx.workspaceId, sent.requestId) : [];
      // SAFETY: one rule, `file.download`, decides who gets the way to a raw file or link, as for the items' answers.
      // SAFETY: mutation check: returned `answers` unstripped -> request-questions.test.ts "\"You told us\": … never the file" failed
      // A recruiter in a group opens files on the job they see her on (ADR-029 point 11); with no job they are refused.
      const opens = await may(ctx, 'file.download', ctx.reach ? job : undefined);
      return {
        ...sent,
        canReview: await may(ctx, 'scorecard.submit', job),
        rows: questions.map((question) => {
          const answer = answers.find((a) => a.questionId === question.id) ?? null;
          return {
            question,
            answer: answer && !opens ? { ...answer, fileId: null, link: null } : answer,
            review: reviews.find((r) => r.questionId === question.id)?.rating ?? null,
          };
        }),
      };
    },

    /**
     * A person's review of a work sample (AIV-P2-114): a scorecard rating, and the passage of the answer it rests on.
     * It becomes one `portal_submission` item, at most Medium, tied to the request so "Delete what I sent" removes it.
     * Anyone who may submit a scorecard on the job. Audited `work_sample.reviewed` with the source id, rating and
     * level, last; the reviewer's note is its deletable audit note, never the quote.
     */
    // shortcut: a sample answered with a file only has no stored text to quote, so it cannot be reviewed; read the
    // file's text (as documents are read) if recruiters ask to review uploaded samples.
    async reviewWorkSample(
      ctx: WorkspaceContext,
      where: { candidateId: string; jobId: string; questionId: string },
      input: unknown,
    ): Promise<void> {
      const { candidateId, jobId, questionId } = where;
      const job = await p.candidateJob(ctx, candidateId, jobId);
      // SAFETY: mutation check: removed this authorize -> portal-submissions.test.ts "only someone who may rate the job reviews" failed
      await p.authorize(ctx, 'scorecard.submit', job ?? undefined);
      if (!job) throw new EvidenceError('not_found');
      const parsed = workReviewSchema.safeParse(input);
      if (!parsed.success) throw new EvidenceError('work_review');
      const { rating, quote, note } = parsed.data;
      const store = p.requestQuestionStoreFor(ctx.tx);
      const sent = await store.newestSent(ctx.workspaceId, candidateId, jobId);
      if (!sent?.answered) throw new EvidenceError('request_not_found');
      // The request's row is locked, so two reviews of one sample run one after the other.
      await p.requestStoreFor(ctx.tx).get(ctx.workspaceId, sent.requestId, true);
      const question = (await store.list(ctx.workspaceId, sent.requestId)).find((q) => q.id === questionId);
      const answer = (await store.answers(ctx.workspaceId, sent.requestId)).find((a) => a.questionId === questionId);
      const rubric = await p.approvedRubric?.(ctx.tx, ctx.workspaceId, jobId);
      const competency = rubric?.competencies.find((c) => c.id === question?.competencyId);
      if (question?.type !== 'work_sample' || !answer?.text) throw new EvidenceError('request_item');
      if (!competency?.levelNeeded) throw new EvidenceError('not_on_rubric');
      // SAFETY: the rating rests on words the candidate wrote, checked here, never on words typed for them.
      // SAFETY: mutation check: skipped this check -> portal-submissions.test.ts "the quote must be in the answer" failed
      if (!quotesAnswer(answer.text, quote)) throw new EvidenceError('work_quote');
      if ((await store.reviews(ctx.workspaceId, sent.requestId)).some((r) => r.questionId === questionId))
        throw new EvidenceError('work_reviewed');
      const { strength, level } = reviewedStrength(rating, competency.levelNeeded);
      const { sourceId } = await p.recordWorkSample(ctx, {
        candidateId,
        jobId,
        competencyId: competency.id,
        quote,
        strength,
        level,
        limit: reviewedLimit(ctx.role),
      });
      await p.submissionStoreFor(ctx.tx).insert([
        {
          workspaceId: ctx.workspaceId,
          requestId: sent.requestId,
          sourceId,
          candidateId,
          competencyId: competency.id,
        },
      ]);
      await store.markReviewed(ctx.workspaceId, sent.requestId, questionId, sourceId, rating);
      await p.audit(ctx, {
        action: 'work_sample.reviewed',
        subject: { type: 'evidence_source', id: sourceId },
        after: { candidateId, jobId, rating, level },
        note,
      });
    },

    /**
     * Sets (or with null clears) what one claim or competency ask on a draft is asked to be shown with (AIV-P1-561):
     * a take-home exercise, a test result, a portfolio or a certificate. Audited `evidence_request.edited` with item
     * ids and the choice, last. Admins and recruiters.
     */
    async saveRequestItemAsk(
      ctx: WorkspaceContext,
      requestId: string,
      competencyId: string,
      asksFor: unknown,
    ): Promise<void> {
      await onRequest(ctx, 'candidate.create', requestId);
      const parsed = asksForSchema.nullable().safeParse(asksFor);
      if (!parsed.success) throw new EvidenceError('request_item');
      const found = await lockDraft(ctx, requestId);
      const group = claimGroups(found.items).find((g) => g.sourceId === null && g.competencyIds.includes(competencyId));
      if (!group) throw new EvidenceError('request_item');
      await p.requestStoreFor(ctx.tx).setAsksFor(ctx.workspaceId, requestId, group.competencyIds, parsed.data);
      await p.audit(ctx, {
        action: 'evidence_request.edited',
        subject: { type: 'evidence_request', id: requestId },
        after: { status: 'draft', items: group.competencyIds.join(','), asksFor: parsed.data ?? 'any' },
      });
    },

    /**
     * My desk's "answered your evidence request" items (AIV-P1-042): the member's own answered requests whose answers
     * have been read. Admins and recruiters, as every request is. Here because it reads whether a question was answered
     * (AIV-P2-229), which the ingest's own file never names.
     */
    async listAnsweredRequests(ctx: WorkspaceContext): Promise<AnsweredRequest[]> {
      // A recruiter in a group reads those on the jobs they see (ADR-029 point 11), not a refusal: My desk asks this
      // for everyone, as `listUndeliveredRequests` is asked.
      const mine = await p.jobsInReach(ctx);
      if (!mine) await p.authorize(ctx, 'candidate.create');
      // A read, so also on a job they only look at.
      for (const job of mine ?? []) await p.authorize(ctx, 'evidence_request.view', job);
      const rows = await p.requestQuestionStoreFor(ctx.tx).answered(ctx.workspaceId, ctx.userId);
      return mine ? rows.filter((r) => mine.some((j) => j.jobId === r.jobId)) : rows;
    },
  };
}

type RecordWorkSample = {
  candidateId: string;
  jobId: string;
  competencyId: string;
  quote: string;
  strength: Strength;
  level: number;
  limit: string;
};
