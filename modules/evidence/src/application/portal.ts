import type { AsksFor } from '../domain/credentials.ts';
import type { NewEntry } from '@credalent/audit';
import type { Tx } from '@credalent/db';
import { EvidenceError } from '../domain/evidence.ts';
import {
  FILE_TYPES,
  questionAnswersFor,
  requiredAnswered,
  type FactAsk,
  type QuestionAnswer,
  type RequestQuestion,
} from '../domain/questions.ts';
import { isGitHubLogin } from '../domain/repository.ts';
import {
  answeredAll,
  answersFor,
  claimGroups,
  inAskOrder,
  portalOpen,
  thingsAsked,
  splitProfileAnswer,
  spreadAnswers,
  type PortalAnswer,
} from '../domain/request.ts';
import type { Ports } from './evidence.ts';
import type { PortalSubmissionStore } from './portalSubmissions.ts';
import type { RequestQuestionStore } from './questions.ts';
import { recordRequestOutcome, type EvidenceRequestView, type OutcomePorts } from './requests.ts';

/** What the portal page shows for one request, and nothing else: no recruiter, score or other candidate. */
export type PortalView = {
  jobTitle: string;
  /** The candidate's name as recorded; null for an applicant still unnamed. */
  candidateName: string | null;
  /**
   * The recruiter's message (AIV-P1-783), which a copied link does not carry: as sent, or, in the recruiter's preview of a
   * draft, the edit saved on it. Null on a draft with no saved edit, and once answered.
   */
  message: string | null;
  /**
   * The request's asks in its order, one per claim sentence (AIV-P1-172), each with the names of the competencies it
   * rests on (a competency the rubric no longer has is left out). An answer is given against `competencyId`, the
   * claim's first competency, and saved for all of them. The listed-profile item (AIV-P1-210), last when the request
   * has one, is `listedProfile`: keyed (`competencyId` and `itemId`) by its expansion id, with no names, and its claim
   * the GitHub login the CV lists. A competency ask (AIV-P1-455) is `ask`: keyed `itemId` by its competency id, its
   * claim the rubric's "Evidence expected" line, never her words. An item a person reworded on the draft (AIV-P2-163)
   * is `ask` too, its `claim` that wording: the workspace's words, never quoted back as hers.
   */
  items: {
    competencyId: string;
    itemId: string;
    names: string[];
    claim: string;
    listedProfile: boolean;
    ask: boolean;
    /** A CV link Credalent could not open (AIV-P1-500): keyed `itemId` by its source id, its `claim` the address. */
    link: boolean;
    /** What the ask wants to see (AIV-P1-561); absent: any work. */
    asksFor?: AsksFor;
    /** The skills it asks to be shown (AIV-P1-564), in the job's own words; an item may ask for these alone. */
    skills?: { name: string; ask: string }[];
  }[];
  /** What the candidate saved so far. */
  answers: PortalAnswer[];
  /**
   * The recruiter's own questions and work sample (AIV-P2-163), after the items, with a work sample's competency named;
   * and what she saved for them. Never evidence.
   */
  questions: (RequestQuestion & { competencyName: string | null })[];
  questionAnswers: QuestionAnswer[];
  /**
   * The parts of the "Practical facts" block the request asks (AIV-P2-163), after the questions; none, no block. Her
   * answers are sent with the send to the application's practical facts (the app, through intake), never kept here.
   */
  facts: FactAsk[];
  /** The sign-in ask and the proven login, never an old typed answer. */
  confirmLogin: boolean;
  login: string | null;
  /**
   * Sent to the hiring team already (AIV-P1-042): the page then offers only "Delete what I sent", until the link
   * expires. With no answers left, what was sent has been deleted.
   */
  answered: boolean;
};

/**
 * What opens the portal: the emailed link's token, or a request the candidate's own account led to (AIV-P3-013). The ids
 * are the server's, found through the account's workspace links (candidate-accounts' `findMyRequest`), never client input.
 */
export type PortalKey = string | { workspaceId: string; requestId: string };

/** A candidate's own request as My applications shows it (AIV-P3-013): how many things it asks, and their competencies. */
export type MyRequest = { id: string; state: 'waiting' | 'sent'; count: number; names: string[] };

/** The request a live link opened, in its workspace's scoped transaction. */
export type PortalScope = { tx: Tx; workspaceId: string; request: EvidenceRequestView };

export type AnswerStore = {
  list(workspaceId: string, requestId: string): Promise<PortalAnswer[]>;
  /** Replaces every answer of the request with `answers`. */
  replace(workspaceId: string, requestId: string, answers: PortalAnswer[], at: Date): Promise<void>;
  /**
   * The listed-profile item's answer (AIV-P1-210), keyed by its expansion id, with no file; null when unanswered. Kept
   * apart from `list`, which the evidence ingest reads, so it is never read as evidence.
   */
  listedProfileAnswer(workspaceId: string, requestId: string): Promise<PortalAnswer | null>;
  /** Sets the listed-profile item's answer (null clears it); nothing for a request without the item. */
  setListedProfileAnswer(workspaceId: string, requestId: string, answer: PortalAnswer | null, at: Date): Promise<void>;
};

type Account = { accountId: number; login: string };
export type PortalPorts = OutcomePorts & {
  proofStore(
    tx: Tx,
    workspaceId: string,
    requestId: string,
  ): {
    issue(hash: string, expiresAt: Date): Promise<void>;
    consume(hash: string, now: Date): Promise<boolean>;
    current(hash: string, now: Date): Promise<boolean>;
    record(candidateId: string, accountId: number, login: string, now: Date): Promise<void>;
    /** Returns the jobs of the other requests whose proof of the same account went too. */
    remove(): Promise<string[]>;
  };
  provenLogin(tx: Tx, request: EvidenceRequestView): Promise<string | null>;
  newState(): string;
  publishProof(scope: PortalScope, sourceId: string, login: string, at: Date): Promise<void>;
  /** False where no GitHub app is registered: sign-in cannot be completed, so sending must not wait for it. */
  canProve: boolean;
  exchange(code: string, verifier: string): Promise<Account | null>;
  /** SHA-256 hex of a token, as `sendRequest` stored it. */
  hash(token: string): string;
  /** The link with this hash, read across workspaces as aivera_public (its hash, workspace, request, expiry only). */
  findToken(hash: string): Promise<{ workspaceId: string; requestId: string; expiresAt: Date } | null>;
  /** Runs `work` in the workspace's row-level security scope. */
  inWorkspace<T>(workspaceId: string, work: (tx: Tx) => Promise<T>): Promise<T>;
  answerStoreFor(tx: Tx): AnswerStore;
  /** The request's questions and their answers (AIV-P2-163): kept apart from `answerStoreFor`, which the ingest reads. */
  requestQuestionStoreFor(tx: Tx): RequestQuestionStore;
  /** True only for a clean `portal` file uploaded through this request's link. */
  cleanPortalFile(tx: Tx, workspaceId: string, requestId: string, fileId: string): Promise<boolean>;
  /** Whether the workspace's requests may be answered: also while it is suspended (AIV-P2-037). */
  takesAnswers(tx: Tx, workspaceId: string): Promise<boolean>;
  /** The job's title, the candidate's name and the job's competency names, read as the system in `tx`. */
  describe(
    tx: Tx,
    request: EvidenceRequestView,
  ): Promise<{
    jobTitle: string;
    candidateName: string | null;
    competencyNames: Map<string, string>;
    /** The approved rubric's competencies in its order, with what orders the asks (AIV-P1-466). */
    competencies: { id: string; type?: string; weightPercent?: number }[];
  }>;
  /** Deletes the request's own `portal` uploads, blob and record, and returns how many there were (AIV-P1-042). */
  deletePortalFiles(tx: Tx, workspaceId: string, requestId: string): Promise<number>;
  submissionStoreFor(tx: Tx): Pick<PortalSubmissionStore, 'sourcesOf' | 'deleteSources'>;
  publishMappingRequested: Ports['publishMappingRequested'];
  /** Writes the entry in `tx` as the candidate: the last statement before commit (AGENTS.md 3.6). */
  audit(tx: Tx, workspaceId: string, candidateId: string, entry: NewEntry): Promise<void>;
  now(): Date;
};

export type SaveOutcome = 'saved' | 'sent' | 'answered' | 'incomplete' | 'invalid';

/**
 * The candidate upload portal (AIV-P1-041). The token is the only credential: only its hash is looked up, and every
 * read and write after that runs in the token's workspace under row-level security. An unknown or expired link, or one
 * whose request no longer waits for an answer, opens nothing (null) and says nothing about why.
 */
export function portalUseCases(p: PortalPorts) {
  /**
   * The request a live link opens, in its workspace's scoped transaction; 'answered' when it was sent already. `write`
   * locks the request row, so a save waits for a send in flight and then sees it answered, never overwriting it.
   */
  async function scoped<T>(
    key: PortalKey,
    write: boolean,
    work: (scope: PortalScope) => Promise<T>,
    /**
     * 'answered': run `work` only for a request already answered, or answered and since closed by a person (its answers
     * turned into evidence), while its link has not expired (AIV-P1-042): a close never ends the right to deletion.
     */
    when: 'waiting' | 'answered' = 'waiting',
  ): Promise<{ value: T } | 'answered' | null> {
    const found: { workspaceId: string; requestId: string; expiresAt?: Date } | null =
      typeof key === 'string' ? await p.findToken(p.hash(key)) : key;
    if (!found) return null;
    return p.inWorkspace(found.workspaceId, async (tx) => {
      // A pending or rejected workspace's links open nothing.
      if (!(await p.takesAnswers(tx, found.workspaceId))) return null;
      const store = p.requestStoreFor(tx);
      // The account's way in keeps the link's own days: a request whose link has expired opens for neither.
      const expiresAt = found.expiresAt ?? (await store.linkExpiry(found.workspaceId, found.requestId));
      if (!expiresAt) return null;
      const request = await store.get(found.workspaceId, found.requestId, write);
      // portalOpen('sent', …) here asks only "is the link not expired".
      const answered = request?.status === 'answered' && portalOpen('sent', expiresAt, p.now());
      if (when === 'answered') {
        const sent = answered || (request?.status === 'closed' && !!request.ingestedAt);
        // SAFETY: only a request the candidate sent opens as sent; a waiting or never-answered one does not.
        return sent && portalOpen('sent', expiresAt, p.now())
          ? { value: await work({ tx, workspaceId: found.workspaceId, request }) }
          : null;
      }
      if (answered) return 'answered';
      // SAFETY: an expired link, or a request answered, closed or never sent, opens nothing.
      if (!request || !portalOpen(request.status, expiresAt, p.now())) return null;
      return { value: await work({ tx, workspaceId: found.workspaceId, request }) };
    });
  }

  /** Runs `work` as a live link, with the request row locked (the web app's uploads, as the request). */
  async function withToken<T>(key: PortalKey, work: (scope: PortalScope) => Promise<T>): Promise<{ value: T } | null> {
    const done = await scoped(key, true, work);
    return done === 'answered' ? null : done;
  }

  async function viewOf(
    tx: Tx,
    request: EvidenceRequestView,
    answers: PortalAnswer[],
    answered = false,
    questionAnswers: QuestionAnswer[] = [],
  ): Promise<PortalView> {
    const { jobTitle, candidateName, competencyNames, competencies } = await p.describe(tx, request);
    // The asks in the order the recruiter's preview showed them (AIV-P1-466).
    const items = claimGroups(inAskOrder(request.items, competencies)).map(
      ({ competencyIds, itemId, claim, sourceId, wording, asksFor, skills }) => ({
        competencyId: competencyIds[0] as string,
        itemId: itemId ?? (competencyIds[0] as string),
        names: competencyIds.flatMap((id) => competencyNames.get(id) ?? []),
        claim: wording ?? claim,
        listedProfile: false,
        ask: (itemId === null && sourceId === null) || wording !== null,
        link: sourceId !== null,
        ...(asksFor && { asksFor }),
        ...(skills && { skills: skills.map(({ name, ask }) => ({ name, ask })) }),
      }),
    );
    const questions = (await p.requestQuestionStoreFor(tx).list(request.workspaceId, request.id)).map((q) => ({
      ...q,
      competencyName: (q.competencyId && competencyNames.get(q.competencyId)) || null,
    }));
    const listed = request.listedProfile;
    if (listed)
      items.push({
        competencyId: listed.expansionId,
        itemId: listed.expansionId,
        names: [],
        claim: listed.login,
        listedProfile: true,
        ask: false,
        link: false,
      });
    return {
      jobTitle,
      candidateName,
      message: answered ? null : request.message,
      items,
      answers,
      questions,
      questionAnswers,
      facts: request.factsAsked ?? [],
      answered,
      confirmLogin: !!request.loginSourceId,
      login: await p.provenLogin(tx, request),
    };
  }

  /** Every saved answer of the request: the claim items' and the listed-profile item's. */
  async function answersOf(tx: Tx, workspaceId: string, requestId: string) {
    const store = p.answerStoreFor(tx);
    const profile = await store.listedProfileAnswer(workspaceId, requestId);
    return [...(await store.list(workspaceId, requestId)), ...(profile ? [profile] : [])];
  }

  /**
   * Answers that name only this request's items, with only its own clean uploads, split into the claim items' and the
   * listed-profile item's; null otherwise.
   */
  async function checked({ tx, workspaceId, request }: PortalScope, answers: PortalAnswer[]) {
    const split = splitProfileAnswer(request.listedProfile?.expansionId ?? null, answers);
    const kept = split && answersFor(request.items, spreadAnswers(request.items, split.claims));
    if (!split || !kept) return null;
    for (const { fileId } of kept)
      if (fileId !== null && !(await p.cleanPortalFile(tx, workspaceId, request.id, fileId))) return null;
    return { kept, profile: split.profile };
  }

  return {
    withToken,
    async startGitHubProof(key: PortalKey) {
      const issued = await withToken(key, async ({ tx, workspaceId, request }) => {
        if (!request.loginSourceId || (await p.provenLogin(tx, request))) return null;
        const state = p.newState();
        await p.proofStore(tx, workspaceId, request.id).issue(p.hash(state), new Date(p.now().getTime() + 600_000));
        return state;
      });
      return issued?.value ?? null;
    },
    async finishGitHubProof(key: PortalKey, state: string, code: string | null, verifier: string) {
      const hash = p.hash(state);
      // Consume before network I/O. Even a failed exchange cannot be replayed.
      const used = await withToken(key, async ({ tx, workspaceId, request }) =>
        request.loginSourceId && (await p.proofStore(tx, workspaceId, request.id).consume(hash, p.now()))
          ? request.candidateId
          : null,
      );
      if (!used?.value) return 'expired' as const;
      if (!code) return 'cancelled' as const;
      const account = await p.exchange(code, verifier);
      const login = account?.login.toLowerCase() ?? '';
      if (!account || !isGitHubLogin(login) || !Number.isSafeInteger(account.accountId) || account.accountId <= 0)
        return 'failed' as const;
      // A newer sign-in, closure or merge during the exchange invalidates this response.
      const done = await withToken(key, async (scope) => {
        const { tx, workspaceId, request } = scope;
        const { candidateId, loginSourceId } = request;
        const store = p.proofStore(tx, workspaceId, request.id);
        const now = p.now();
        if (!loginSourceId || candidateId !== used.value || !(await store.current(hash, now))) return false;
        await store.record(candidateId, account.accountId, login, now);
        await p.requestStoreFor(tx).setConfirmedLogin(workspaceId, request.id, login);
        await p.publishProof(scope, loginSourceId, login, now);
        return true;
      });
      return done?.value ? ('proven' as const) : ('expired' as const);
    },

    /**
     * Runs `work` in the workspace of a link that opens a page, waiting or already sent (as `openPortal`), with nothing
     * locked or recorded: the page's workspace branding and its logo (AIV-P2-079). Null for any other link.
     */
    async readAsLink<T>(token: string, work: (scope: PortalScope) => Promise<T>): Promise<{ value: T } | null> {
      const open = await scoped(token, false, work);
      if (open && open !== 'answered') return open;
      const sent = await scoped(token, false, work, 'answered');
      return sent === 'answered' ? null : sent;
    },

    /**
     * The page for a live link; the first view of a sent request records it as opened. A request already answered opens
     * with `answered` (and only "Delete what I sent") while its link has not expired.
     */
    async openPortal(key: PortalKey): Promise<PortalView | null> {
      // shortcut: a mail client that fetches links to scan them also records "opened"; tell a person's view apart (a
      // script-run beacon) if the follow-up worker (AIV-P1-040) acts on it wrongly.
      const opened = await scoped(key, false, async ({ tx, workspaceId, request }) => {
        if (request.status === 'sent')
          await recordRequestOutcome(p, tx, workspaceId, request.id, 'opened').catch((error: unknown) => {
            // Another view recorded it first: the compare-and-set changed nothing, so there is nothing to undo.
            if (!(error instanceof EvidenceError && error.code === 'request_status')) throw error;
          });
        const questionAnswers = await p.requestQuestionStoreFor(tx).answers(workspaceId, request.id);
        return viewOf(tx, request, await answersOf(tx, workspaceId, request.id), false, questionAnswers);
      });
      if (opened && opened !== 'answered') return opened.value;
      // Sent already (answered, or since closed): the page as sent, or nothing for any other link.
      const sent = await scoped(
        key,
        false,
        async ({ tx, workspaceId, request }) =>
          viewOf(
            tx,
            request,
            await answersOf(tx, workspaceId, request.id),
            true,
            await p.requestQuestionStoreFor(tx).answers(workspaceId, request.id),
          ),
        'answered',
      );
      return sent === 'answered' ? null : (sent?.value ?? null);
    },

    /**
     * "Delete what I sent" (AIV-P1-042): the candidate's deletion request, through the link of an answered request while
     * it has not expired. Deletes the evidence made from the answers (sources, items and what cites them), the uploaded
     * files (blob and record) and the answers, asks for the candidate to be mapped and assessed again without them, and
     * audits the deletion as the candidate with counts only, never contents, last. Null for any other link; a second
     * request finds nothing left and changes and audits nothing.
     */
    // shortcut: earlier assessment results' cached explanations and suggested questions may still quote the deleted
    // submission until the candidate's data deletion (AIV-P3-014) clears the assessment module's copies.
    async deleteSubmission(token: string): Promise<'deleted' | null> {
      const done = await scoped(
        token,
        true,
        async ({ tx, workspaceId, request }) => {
          const store = p.submissionStoreFor(tx);
          const sources = await store.sourcesOf(workspaceId, request.id);
          const answers = await answersOf(tx, workspaceId, request.id);
          const questions = p.requestQuestionStoreFor(tx);
          const questionAnswers = (await questions.answers(workspaceId, request.id)).length;
          const { otherRequestLines, jobIds } = await store.deleteSources(workspaceId, sources);
          // The question answers' files too (AIV-P2-163): every upload through this link is a `portal` file of it.
          const files = await p.deletePortalFiles(tx, workspaceId, request.id);
          // Nothing left (deleted already): nothing to change, re-assess or audit again.
          if (!sources.length && !files && !answers.length && !questionAnswers && !request.confirmedLogin)
            return 'deleted' as const;
          await p.answerStoreFor(tx).replace(workspaceId, request.id, [], p.now());
          await questions.replaceAnswers(workspaceId, request.id, [], p.now());
          await p.answerStoreFor(tx).setListedProfileAnswer(workspaceId, request.id, null, p.now());
          const unproven = request.loginSourceId ? await p.proofStore(tx, workspaceId, request.id).remove() : [];
          await p.requestStoreFor(tx).setConfirmedLogin(workspaceId, request.id, null);
          const { candidateId, jobId } = request;
          // The listed-profile answer alone was never evidence (AIV-P1-210): nothing to map again.
          if (sources.length || files || request.items.length || request.confirmedLogin)
            // A CV link read again (AIV-P1-500) backs any job: each one that counted it is assessed without it.
            for (const job of new Set([jobId, ...jobIds, ...unproven]))
              await p.publishMappingRequested(tx, { workspaceId, candidateId, jobId: job }, p.now());
          await p.audit(tx, workspaceId, candidateId, {
            action: 'evidence_request.submission_deleted',
            subject: { type: 'evidence_request', id: request.id },
            after: { sources: sources.length, files, answers: answers.length, questionAnswers, otherRequestLines },
          });
          return 'deleted' as const;
        },
        'answered',
      );
      return done === 'answered' ? null : (done?.value ?? null);
    },

    /**
     * Saves the answers against the link ("Save and finish later"), or with `send` sends them: then every item needs
     * a link, a file, a note (AIV-P1-286) or the interview choice (`incomplete` otherwise, and nothing is saved), and the request is
     * recorded as answered, so the link opens nothing after. `invalid` for an item or file that is not this request's,
     * a GitHub proof is accepted only from the callback, never in the answers; the question answers (AIV-P2-163) are
     * checked against their questions (`invalid` otherwise) and every required one is needed to send (`incomplete`);
     * `answered` when it was sent already, a second tab's send among them: nothing is overwritten. `onSent` runs in the
     * same transaction once it is recorded as answered (AIV-P3-013: the account's consent and link), never on a save.
     */
    async saveAnswers(
      key: PortalKey,
      answers: PortalAnswer[],
      send: boolean,
      onSent?: (scope: PortalScope) => Promise<void>,
      /** The answers to the recruiter's questions (AIV-P2-163); required ones are needed to send. */
      questionAnswers: QuestionAnswer[] = [],
    ): Promise<SaveOutcome | null> {
      const saved = await scoped(key, true, async (scope): Promise<SaveOutcome> => {
        const done = await checked(scope, answers);
        if (!done) return 'invalid';
        const questionsStore = p.requestQuestionStoreFor(scope.tx);
        const questions = await questionsStore.list(scope.workspaceId, scope.request.id);
        const given = questionAnswersFor(questions, questionAnswers);
        if (!given) return 'invalid';
        for (const { fileId } of given)
          if (fileId !== null && !(await p.cleanPortalFile(scope.tx, scope.workspaceId, scope.request.id, fileId)))
            return 'invalid';
        const { kept, profile } = done;
        const listed = scope.request.listedProfile;
        const items = [...scope.request.items, ...(listed ? [{ competencyId: listed.expansionId }] : [])];
        if (send && !answeredAll(items, [...kept, ...(profile ? [profile] : [])])) return 'incomplete';
        if (send && !requiredAnswered(questions, given)) return 'incomplete';
        const needsProof = p.canProve && !!scope.request.loginSourceId;
        if (send && needsProof && !(await p.provenLogin(scope.tx, scope.request))) return 'incomplete';
        const store = p.answerStoreFor(scope.tx);
        await store.replace(scope.workspaceId, scope.request.id, kept, p.now());
        await store.setListedProfileAnswer(scope.workspaceId, scope.request.id, profile, p.now());
        await questionsStore.replaceAnswers(scope.workspaceId, scope.request.id, given, p.now());

        if (!send) return 'saved';
        await recordRequestOutcome(p, scope.tx, scope.workspaceId, scope.request.id, 'answered');
        await onSent?.(scope);
        return 'sent';
      });
      return saved === 'answered' ? 'answered' : (saved?.value ?? null);
    },

    /**
     * The candidate's request on this job for their own list (AIV-P3-013), in the workspace's scoped transaction `tx`:
     * waiting for them, or sent. Null for none, a draft, a closed one, one whose link has expired, or a workspace whose
     * requests may not be answered (pending or rejected). Not authorised itself: the caller reached the candidate through the account's own link.
     */
    async requestFor(tx: Tx, workspaceId: string, candidateId: string, jobId: string): Promise<MyRequest | null> {
      const store = p.requestStoreFor(tx);
      const request = await store.getOpen(workspaceId, candidateId, jobId);
      if (!request || !(await p.takesAnswers(tx, workspaceId))) return null;
      if (request.status === 'answered') return { id: request.id, state: 'sent', count: 0, names: [] };
      const expiresAt = await store.linkExpiry(workspaceId, request.id);
      if (!expiresAt || !portalOpen(request.status, expiresAt, p.now())) return null;
      const view = await viewOf(tx, request, []);
      return {
        id: request.id,
        state: 'waiting',
        count: thingsAsked(view),
        names: [...new Set(view.items.flatMap((i) => i.names))],
      };
    },

    /**
     * The page as the candidate will see it, for a person who may read the request (the caller authorised it): no
     * answers and no outcome recorded (AIV-P1-038, "See what Sara will see").
     */
    previewOf: (tx: Tx, request: EvidenceRequestView) => viewOf(tx, request, []),

    /**
     * How many things on the request take a file (AIV-P2-163): its items and its file and work-sample questions. The
     * web app caps a link's uploads at so many per thing, so a link cannot fill storage.
     */
    async fileSlots({ tx, workspaceId, request }: PortalScope): Promise<number> {
      const questions = await p.requestQuestionStoreFor(tx).list(workspaceId, request.id);
      return request.items.length + questions.filter((q) => FILE_TYPES.includes(q.type)).length;
    },
  };
}
