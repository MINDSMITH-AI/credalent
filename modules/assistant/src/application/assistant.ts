import {
  AiUnavailable,
  assistantAnswerRequest,
  BudgetExceeded,
  ContentFiltered,
  InvalidCitation,
  SchemaMismatch,
  SourceTooLong,
  UncitedOutput,
  type AiClient,
  type ASSISTANT_REFUSALS,
} from '@credalent/ai';
import type { Tx } from '@credalent/db';
import { log } from '@credalent/observability';
import type { Action, WorkspaceContext } from '@credalent/workspaces';
import { askInputSchema, pageContextSchema, type ContextLine } from '../domain/context.ts';
import { fromKeys, toKeys, type Keyed } from '../domain/keys.ts';
import {
  AssistantError,
  expired,
  PROPOSAL_TTL_MS,
  type Preview,
  type PreviewBody,
  type Proposal,
  type ProposedAction,
  type Skipped,
} from '../domain/proposal.ts';
import { describe, gather, type Gathered, type Reads } from './tools.ts';

export type Refusal = (typeof ASSISTANT_REFUSALS)[number];

/** A citation as the recruiter sees it: what it is and the page in this workspace that shows it. */
export type AnswerCitation = { sourceId: string; label: string; href: string };
/** One statement of an answer; `claim` when it rests only on the candidate's own words (AGENTS.md 1.6). */
export type AnswerStatement = { text: string; claim: boolean; citations: AnswerCitation[] };

/**
 * Where a person does what the assistant refused (AIV-P1-490): a link only, nothing changes (AGENTS.md 1.5). `ranking`
 * with `below`: the job's ranking with everyone below that backed score ticked, `count` of them, the first 10 named.
 */
export type PersonPath =
  | { to: 'ranking'; href: string; below: number | null; count: number; names: string[] }
  | { to: 'message'; href: string };

/**
 * `answered`: statements that each cite a source the tools returned, a refusal, or previews of proposed changes.
 * `unanswered`: "I could not answer that with sources." `unavailable`: the model could not be reached.
 */
export type Answer =
  | {
      status: 'answered';
      statements: AnswerStatement[];
      refused: Refusal | null;
      /** With a refusal on a job's page: where a person acts instead. */
      path?: PersonPath;
      /** The question asked for someone's contact details: the drawer says where they are, never what they are. */
      contact?: true;
      previews: Preview[];
      skipped: Skipped[];
    }
  | { status: 'unanswered' }
  | { status: 'unavailable' };

/** `applied`: the owning module made the change. `stale`: it changed since the preview; nothing was applied. */
export type ConfirmResult =
  { status: 'applied' } | { status: 'stale'; preview: Preview | null; skipped: Skipped | null };

export type AssistantStore = {
  /** Stores one question and its answer, first deleting the workspace's turns and proposals older than `before`. */
  saveTurn(
    turn: { id: string; workspaceId: string; userId: string; page: string; question: string; answer: Answer; at: Date },
    before: Date,
  ): Promise<void>;
  insertProposals(proposals: Proposal[]): Promise<void>;
  /** Marks the member's unused proposal used and returns it; null when there is none (used, another member's, absent). */
  claim(workspaceId: string, userId: string, proposalId: string, at: Date): Promise<Proposal | null>;
};

/** The owning modules' commands a confirmed proposal calls, each as the confirming member, with their permissions. */
export type Commands = {
  planNextRound(ctx: WorkspaceContext, interviewId: string): Promise<void>;
  /** False when there turns out to be nothing to ask; nothing is created then. */
  /** True when drafted; false with nothing to ask; `not_assessed` for someone held (AIV-P2-160). */
  createDraftRequest(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<boolean | 'not_assessed'>;
  /** Whether the candidate has an open evidence request for the job. */
  hasOpenRequest(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<boolean>;
  /** The evidence-linked questions the next round's scorecard will carry; null when the job's plan has no such round. */
  roundQuestions(ctx: WorkspaceContext, jobId: string, candidateId: string, round: number): Promise<number | null>;
};

export type Ports = {
  storeFor(tx: Tx): AssistantStore;
  authorize(ctx: WorkspaceContext, action: Action): Promise<void>;
  reads: Reads;
  commands: Commands;
  ai: Pick<AiClient, 'generateStructured'>;
  /** Writes the confirmation's audit entry, the last statement before commit (AGENTS.md 3.6). */
  auditConfirmed(ctx: WorkspaceContext, proposal: Proposal, note: string): Promise<void>;
  /** The confirming member's name, for the audit note. */
  memberName(ctx: WorkspaceContext): Promise<string>;
  now(): Date;
  newId(): string;
};

/** Conversations and proposals are kept 90 days (AIV-P2-028). */
export const RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

// What the client throws once it has asked twice: the answer did not hold to the citation contract or the schema, so
// nothing of it is shown (Scenario: An uncited claim is not shown).
const UNANSWERED = [InvalidCitation, UncitedOutput, SchemaMismatch, SourceTooLong, ContentFiltered];
const UNAVAILABLE = [AiUnavailable, BudgetExceeded];

// "below 30", "under 30", "less than 30": a backed score out of 100, as the ranking shows it, never an age: "under 30
// years old", "aged under 30" and "under age 30" are a protected trait (AGENTS.md 1.5), so a number with an age word
// before or after it is not a threshold.
const THRESHOLD =
  /(?<!\bage[sd]?\s+)\b(?:below|under|less than|lower than)\s+(?!ages?\b)(\d{1,3})\b(?!\s*(?:-\s*)?(?:years?|yrs?|y\/o|yo|age))/i;
const NAMED_MAX = 10;

// "their phone number", "Sara's email", "contact details". Read here and not by the model, whose refusal answers only
// one part of a question (F47); "email everyone" and "an email of rejection" ask to write, "by phone for an hour" and
// "their number one strength" ask for neither.
const CONTACT =
  /\b(?:phone|mobile|telephone|whatsapp|contact) (?:numbers?|details?|info(?:rmation)?)\b|\be-?mail address(?:es)?\b|(?<!\ban )\be-?mail of\b|(?<!\bby )\b(?:phone|mobile) of\b|(?<!\bby )\bphone for\b|(?:\b(?:his|her|their)|['’]s) (?:(?:e-?mail|phone|mobile)\b|number(?=\s*(?:[?.!,;]|$|and\b|please\b)))/i;

/** The person's path for a refusal on a job's page (AIV-P1-490), from the page's own reads; none elsewhere. */
function personPath(refused: Refusal, question: string, page: Gathered): PersonPath | undefined {
  if (!page.jobId) return undefined;
  if (refused === 'auto_send') return { to: 'message', href: `/app/jobs/${page.jobId}/message` };
  if (refused !== 'reject') return undefined;
  const ranking = `/app/jobs/${page.jobId}/candidates`;
  const matched = THRESHOLD.exec(question);
  const below = matched ? Number(matched[1]) : null;
  if (below === null || below > 100) return { to: 'ranking', href: ranking, below: null, count: 0, names: [] };
  // A result citing no evidence has no backed score to compare (AIV-P1-325): it is not "below" anything.
  const under = page.ranking
    .filter((r) => !r.notYetScored && r.backedScore < below)
    .flatMap((r) => page.applications.filter((a) => a.personId === r.candidateId));
  return {
    to: 'ranking',
    // The ranking's own selection link (`?selected=` application ids): opaque ids only (AGENTS.md 1.2).
    href: under.length ? `${ranking}?selected=${under.map((a) => a.applicationId).join(',')}` : ranking,
    below,
    count: under.length,
    names: under.flatMap((a) => (a.name ? [a.name] : [])).slice(0, NAMED_MAX),
  };
}

export function assistantUseCases(ports: Ports) {
  const { storeFor, authorize, reads, commands, now, newId } = ports;

  /** The preview for one person and action, or why there is none, read from current state. */
  async function propose(
    ctx: WorkspaceContext,
    type: ProposedAction['type'],
    person: Keyed,
    jobId: string,
    ranking: Gathered['ranking'],
  ): Promise<{ action: ProposedAction; preview: PreviewBody } | Skipped> {
    const { candidateId, name: candidateName } = person;
    if (type === 'draft_evidence_request') {
      const row = ranking.find((r) => r.candidateId === candidateId);
      if (await commands.hasOpenRequest(ctx, candidateId, jobId)) return { candidateName, reason: 'open_request' };
      if (!row || row.upperBound <= row.backedScore) return { candidateName, reason: 'nothing_to_request' };
      return { action: { type, candidateId, jobId }, preview: { type, candidateName } };
    }
    const rounds = (await reads.interviews(ctx, { candidateId, jobId })).filter((i) => i.status !== 'cancelled');
    const last = rounds.toSorted((a, b) => b.round - a.round)[0];
    if (!last || last.status !== 'completed')
      return { candidateName, reason: last && last.round > 1 ? 'next_round_planned' : 'not_held' };
    const questions = await commands.roundQuestions(ctx, jobId, candidateId, last.round + 1);
    if (questions === null) return { candidateName, reason: 'no_next_round' };
    return {
      action: { type, candidateId, jobId, interviewId: last.id, round: last.round },
      preview: { type, candidateName, fromRound: last.round, toRound: last.round + 1, questions },
    };
  }

  /** Stores proposals for what `propose` allowed and returns their previews; propose writes nothing elsewhere. */
  async function store(ctx: WorkspaceContext, made: Awaited<ReturnType<typeof propose>>[]) {
    const at = now();
    const previews: Preview[] = [];
    const skipped: Skipped[] = [];
    const proposals: Proposal[] = [];
    for (const m of made) {
      if (!('action' in m)) {
        skipped.push(m);
        continue;
      }
      const id = newId();
      proposals.push({
        id,
        workspaceId: ctx.workspaceId,
        userId: ctx.userId,
        action: m.action,
        createdAt: at,
        expiresAt: new Date(at.getTime() + PROPOSAL_TTL_MS),
        usedAt: null,
      });
      previews.push({ ...m.preview, proposalId: id });
    }
    if (proposals.length) await storeFor(ctx.tx).insertProposals(proposals);
    return { previews, skipped };
  }

  return {
    /** The drawer's context line (AIV-P2-029). Admins and recruiters; an id the member may not see is refused (403). */
    async describeContext(ctx: WorkspaceContext, raw: unknown): Promise<ContextLine> {
      const context = pageContextSchema.parse(raw);
      await authorize(ctx, 'assistant.ask');
      return describe(reads, ctx, context);
    },

    /**
     * Answers a question about the page (AIV-P2-028): the page's tools read its sources as the member, one structured
     * call through @credalent/ai answers with names as keys, and every statement keeps only citations of those
     * sources. A proposed change becomes a stored proposal and its preview; nothing else is written (AIV-P2-030).
     */
    async ask(ctx: WorkspaceContext, raw: unknown): Promise<Answer> {
      const { context, question } = askInputSchema.parse(raw);
      await authorize(ctx, 'assistant.ask');
      // Refuses a foreign id before anything is sent to the model.
      const page = await gather(reads, ctx, context, question);
      let answer: Answer;
      try {
        const checked = await ports.ai.generateStructured({
          ...assistantAnswerRequest(toKeys(question, page.people), page.sources),
          workspaceId: ctx.workspaceId,
          ...(page.jobId && { jobId: page.jobId }),
          // Names are keys already; these catch any variant left, as [PERSON], with every email and phone.
          identifiers: {
            names: [],
            emails: page.persons.flatMap((p) => p.emails),
            phones: page.persons.flatMap((p) => p.phones),
            others: page.others,
          },
        });
        const statements = checked.statements.map((s) => ({
          text: fromKeys(s.text, page.people),
          claim: s.claim,
          citations: [...new Set(s.citations.map((c) => c.sourceId))].map((sourceId) => ({
            sourceId,
            ...(page.cite.get(sourceId) as { label: string; href: string }),
          })),
        }));
        // SAFETY: a refusal offers no action, whatever else the model returned (AGENTS.md 1.5).
        const refused = checked.refusal;
        const action = refused ? null : checked.action;
        const asked = action
          ? action.candidates.flatMap((key) => page.people.filter((p) => p.key === key)).slice(0, 10)
          : [];
        // A job the member only looks at takes no change from them (ADR-029 point 11): none is previewed.
        const proposed =
          action && page.jobId && !ctx.reach?.lookJobIds.includes(page.jobId)
            ? await store(
                ctx,
                await Promise.all(asked.map((p) => propose(ctx, action.type, p, page.jobId as string, page.ranking))),
              )
            : { previews: [], skipped: [] };
        const path = refused ? personPath(refused, question, page) : undefined;
        const contact = CONTACT.test(question);
        answer =
          !refused &&
          !contact &&
          statements.length === 0 &&
          proposed.previews.length === 0 &&
          proposed.skipped.length === 0
            ? { status: 'unanswered' }
            : {
                status: 'answered',
                statements: refused ? [] : statements,
                refused,
                ...(path && { path }),
                ...(contact && { contact }),
                ...proposed,
              };
      } catch (error) {
        const unanswered = UNANSWERED.some((kind) => error instanceof kind);
        if (!unanswered && !UNAVAILABLE.some((kind) => error instanceof kind)) throw error;
        // The error's name only: never the question, a source or the answer (AGENTS.md 1.2).
        log.warn({ 'workspace.id': ctx.workspaceId, 'error.type': (error as Error).name }, 'assistant not answered');
        answer = { status: unanswered ? 'unanswered' : 'unavailable' };
      }
      const at = now();
      await storeFor(ctx.tx).saveTurn(
        { id: newId(), workspaceId: ctx.workspaceId, userId: ctx.userId, page: context.page, question, answer, at },
        new Date(at.getTime() - RETENTION_MS),
      );
      return answer;
    },

    /**
     * Applies a proposal (AIV-P2-030): only the member who asked, once, within 15 minutes, re-checked against current
     * state. The owning module's command runs as this member, with their permissions (an interviewer gets 403), and
     * the confirmation is audited last. A proposal whose basis changed applies nothing and comes back as a new preview.
     */
    async confirmAction(ctx: WorkspaceContext, proposalId: string): Promise<ConfirmResult> {
      await authorize(ctx, 'assistant.ask');
      const at = now();
      const proposal = await storeFor(ctx.tx).claim(ctx.workspaceId, ctx.userId, proposalId, at);
      if (!proposal) throw new AssistantError('proposal_not_found');
      // Throwing rolls the claim back with the transaction; an expired proposal stays unusable anyway.
      if (expired(proposal, at)) throw new AssistantError('proposal_expired');
      const { action } = proposal;
      const person = await reads.person(ctx, action.candidateId);
      if (!person) throw new AssistantError('proposal_not_found');
      const keyed = { key: 'C1', candidateId: person.id, name: person.name };
      const again = await propose(ctx, action.type, keyed, action.jobId, await reads.ranking(ctx, action.jobId));
      // SAFETY: applied only on the state the preview showed (Scenario: A stale proposal is refused).
      const same =
        'action' in again &&
        (action.type !== 'move_stage' ||
          (again.action.type === 'move_stage' && again.action.interviewId === action.interviewId));
      if (!same) {
        const { previews, skipped } = await store(ctx, [again]);
        return { status: 'stale', preview: previews[0] ?? null, skipped: skipped[0] ?? null };
      }
      if (action.type === 'move_stage') await commands.planNextRound(ctx, action.interviewId);
      else {
        const drafted = await commands.createDraftRequest(ctx, action.candidateId, action.jobId);
        if (drafted !== true) {
          // The ranking can show a claimed range the draft has nothing to ask about (AIV-P1-699).
          const reason = drafted === 'not_assessed' ? drafted : ('nothing_to_request' as const);
          return { status: 'stale', preview: null, skipped: { candidateName: person.name, reason } };
        }
      }
      await ports.auditConfirmed(ctx, proposal, `Proposed by Credalent, confirmed by ${await ports.memberName(ctx)}`);
      return { status: 'applied' };
    },
  };
}
