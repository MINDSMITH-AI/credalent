import type { Tx } from '@credalent/db';
import type { WorkspaceContext } from '@credalent/workspaces';
import { z } from 'zod';
import { consentInForce } from '../domain/consent.ts';
import { InterviewError } from '../domain/interview.ts';
import {
  agreedExtraMinutes,
  allowanceUsed,
  answered as answeredTurns,
  answerInputSchema,
  assistPromptSchema,
  attemptAt,
  isWarmUp,
  linkCloses,
  nextSequence,
  PAGE_OPEN_MS,
  remainingMs,
  originSchema,
  revealInputSchema,
  sameTask,
  shownCode,
  secondsTaken,
  takesAnswers,
  withExtraTime,
  type AnswerFormat,
  type AssistTurn,
  type AttemptStatus,
  type LibraryTask,
  type LiveTaskAttempt,
  type OwnCode,
  type RevealInput,
  type TaskOrigin,
  type TaskSnapshot,
} from '../domain/liveTask.ts';
import type { Interview } from '../domain/interview.ts';
import type { LinkStore } from './candidateLinks.ts';
import type { ConsentStore } from './consent.ts';
import type { GuideStore } from './guide.ts';
import { scorecardHolder, type Ports } from './interviews.ts';
import type { Scope } from './slot.ts';

// A live task during the interview (AIV-P2-055). The interviewer reveals a task from the guide or the library; the
// candidate answers on a signed link with no account; the interviewer sees the answer and the time and rates it on the
// scorecard. Nothing here scores, ranks or moves anyone (AGENTS.md 1.5). No camera, screen, focus, paste or keystroke is
// recorded: the page sends the answer text only.

/** Attempts and the library over one workspace-scoped transaction. Every method filters by `workspaceId`. */
export type LiveTaskStore = {
  /** Locks the interview's row until commit, then reads its attempts: two reveals queue, and the second sees the first. */
  lockAttempts(workspaceId: string, interviewId: string): Promise<LiveTaskAttempt[]>;
  forInterview(workspaceId: string, interviewId: string): Promise<LiveTaskAttempt[]>;
  /** The tasks sent to the candidate's page (AIV-P2-102) on any interview of this application's round, newest first. */
  sentForRound(workspaceId: string, applicationId: string, round: number): Promise<LiveTaskAttempt[]>;
  insert(attempt: LiveTaskAttempt): Promise<void>;
  find(workspaceId: string, attemptId: string): Promise<LiveTaskAttempt | null>;
  findByHash(workspaceId: string, tokenHash: string): Promise<LiveTaskAttempt | null>;
  /** Writes `patch` while the stored status is still `from`; false when another write moved it first. */
  update(
    workspaceId: string,
    attemptId: string,
    from: AttemptStatus,
    patch: Partial<Omit<LiveTaskAttempt, 'id' | 'workspaceId'>>,
  ): Promise<boolean>;
  library(workspaceId: string): Promise<LibraryTask[]>;
  saveToLibrary(task: LibraryTask): Promise<void>;
  /** The scenarios of every task revealed on the job, for a variant's duplicate check (AIV-P2-056). */
  scenariosOnJob(workspaceId: string, jobId: string): Promise<string[]>;
  /** The AI helper's prompts and replies of these attempts, each attempt's in order (AIV-P2-056). */
  trails(workspaceId: string, attemptIds: readonly string[]): Promise<AssistTurn[]>;
  /** The attempt's trail, holding it until commit, so two prompts at once queue and the second counts the first. */
  lockTrail(workspaceId: string, attemptId: string): Promise<AssistTurn[]>;
  /** Stores a turn: with a null reply, the reservation its model call runs on. */
  addTurn(turn: AssistTurn): Promise<void>;
  /** Writes a reserved turn's reply and tokens; false when the turn is gone. */
  answerTurn(
    workspaceId: string,
    turnId: string,
    answer: { reply: string; inputTokens: number; outputTokens: number },
  ): Promise<boolean>;
  removeTurn(workspaceId: string, turnId: string): Promise<void>;
};

export type LiveTaskPorts = Pick<Ports, 'storeFor' | 'authorize' | 'jobResource' | 'newId' | 'now'> & {
  tasksFor(tx: Tx): LiveTaskStore;
  guidesFor(tx: Tx): Pick<GuideStore, 'find'>;
  consentsFor(tx: Tx): Pick<ConsentStore, 'forInterviews'>;
  linksFor(tx: Tx): Pick<LinkStore, 'seenAt'>;
  /** The job's approved rubric version and its competencies' names (the jobs module's unauthorised read). */
  rubric(
    tx: Tx,
    workspaceId: string,
    jobId: string,
  ): Promise<{ id: string; competencies: { id: string; name: string }[] } | null>;
  /** 32 random bytes, URL-safe, and their SHA-256 hex. */
  newToken(): { token: string; hash: string };
  /** The rules a variant's text breaks (`variantRules` of `@credalent/ai`): too long, or naming a personal trait. */
  variantRules(scenario: string): string[];
  /**
   * `interviews.liveTaskVariant` through `@credalent/ai` (AIV-P2-056): the competency's name and the original scenario
   * only, the candidate's identifiers replaced; the variant and its quote of the original, or null when no variant came
   * back (the model unavailable, its answer rejected). Undefined in an app with no AI configured.
   */
  draftVariant?(
    ctx: WorkspaceContext,
    candidateId: string,
    input: { competency: string; scenario: string },
  ): Promise<{ scenario: string; quote: string } | null>;
  /**
   * The lines of the candidate's own files their evidence for the job cites, from repositories credited to them, each
   * with the question to ask (AIV-P2-103). Undefined in an app that offers none.
   */
  ownCode?(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<OwnCodeFile[]>;
};

/** A file the interviewer may ask the candidate to explain (AIV-P2-103): its lines, its competency and the question. */
export type OwnCodeFile = OwnCode & { finding: number; competencyId: string; question: string };

/** A revealed task as the interviewer's panel shows it. `answer` and `disclosure` only once answered. */
export type LiveTaskView = TaskSnapshot & {
  id: string;
  competencyId: string;
  status: AttemptStatus;
  /** Answered: from opening to the answer; open: from opening to now; else null. */
  seconds: number | null;
  extraMinutes: number;
  /** A multiple-choice warm-up: "Warm-up · not counted", its answer never evidence (AIV-P2-102). */
  warmUp: boolean;
  /** "The candidate asked for more time", until it is given. */
  timeRequested: boolean;
  answer: string | null;
  answerFormat: AnswerFormat;
  disclosure: string | null;
  /** The lines the candidate was asked to explain (AIV-P2-103); null for any other task. */
  code: Pick<OwnCode, 'path' | 'startLine' | 'endLine'> | null;
  /**
   * The AI helper's trail on an AI-allowed task (AIV-P2-056), in order: each prompt and reply and when, in seconds from
   * opening. Shown as it is sent: the candidate is told every prompt is shared. Never read by a rating or score.
   */
  prompts: { prompt: string; reply: string; seconds: number }[];
};

/** A library task offered for this interview: saved on a competency of the same name, from a job the member reaches. */
export type LibraryTaskView = TaskSnapshot & { id: string; competencyId: string };

/** The link as revealed: the token exists only here, for the interviewer to paste once. */
export type RevealedTask = { attemptId: string; token: string };

/** A task sent to the candidate's interview page: no link exists to paste (AIV-P2-102). */
export type SentTask = { attemptId: string };

/**
 * A drafted variant (AIV-P2-056), stored nowhere until "Use this variant": its scenario, its quote of the task it was
 * made from, and the evidence lines that task probes (the guide's own citations, carried over).
 */
export type TaskVariant = { scenario: string; quote: string; evidence: string[] };

const variantInputSchema = z.strictObject({ source: originSchema });
export type VariantInput = z.input<typeof variantInputSchema>;

/** Seconds from opening to `at` (0 before opening). */
const secondsIn = (openedAt: Date | null, at: Date) =>
  openedAt ? Math.max(0, Math.round((at.getTime() - openedAt.getTime()) / 1000)) : 0;

const saveInputSchema = revealInputSchema.extend({
  source: z.strictObject({ kind: z.literal('guide'), competencyId: z.uuid() }),
});
export type SaveToLibraryInput = z.input<typeof saveInputSchema>;

export function liveTaskUseCases(ports: LiveTaskPorts) {
  const { tasksFor, now } = ports;

  /** The interview's competencies by name, on the approved rubric version it was planned on. */
  async function competencyNames(ctx: WorkspaceContext, interview: { jobId: string; rubricVersionId: string }) {
    const rubric = await ports.rubric(ctx.tx, ctx.workspaceId, interview.jobId);
    return rubric?.id === interview.rubricVersionId ? rubric.competencies : [];
  }

  /** The library tasks the member may pick for this interview, each on the interview's competency of the same name. */
  async function libraryFor(
    ctx: WorkspaceContext,
    interview: { jobId: string; rubricVersionId: string; competencyIds: string[] },
  ) {
    const names = (await competencyNames(ctx, interview)).filter((c) => interview.competencyIds.includes(c.id));
    const tasks = await tasksFor(ctx.tx).library(ctx.workspaceId);
    const reachable = new Map<string, boolean>();
    const offered: (LibraryTask & { competencyId: string })[] = [];
    for (const task of tasks) {
      const competency = names.find((c) => c.name === task.competencyName);
      if (!competency) continue;
      // SAFETY: a task saved from a job the member cannot reach (a job-scoped member with no grant on it, ADR-005
      // point 6) is never offered, so one agency client's task never reaches another client's interviewer.
      if (!reachable.has(task.sourceJobId))
        reachable.set(task.sourceJobId, (await ports.jobResource(ctx, task.sourceJobId)) !== null);
      if (reachable.get(task.sourceJobId)) offered.push({ ...task, competencyId: competency.id });
    }
    return offered;
  }

  /** The guide's live task on a competency of the interview, or null. */
  async function guideTask(ctx: WorkspaceContext, interviewId: string, competencyId: string) {
    const guide = await ports.guidesFor(ctx.tx).find(ctx.workspaceId, interviewId);
    return guide?.status === 'ready'
      ? (guide.gaps.find((g) => g.competencyId === competencyId)?.liveTask ?? null)
      : null;
  }

  /**
   * The interview, for who holds its scorecard, while it may get a task: in progress, and not for a candidate whose
   * answer in force (AIV-P1-200) said no to live tasks. A missing answer is no answer: the pilot holds interviews without
   * the candidate's page (AIV-P1-199).
   */
  async function revealable(ctx: WorkspaceContext, interviewId: string) {
    const interview = await scorecardHolder(ports, ctx, interviewId);
    if (interview.status !== 'in_progress') throw new InterviewError('task_not_started');
    const consent = consentInForce(await ports.consentsFor(ctx.tx).forInterviews(ctx.workspaceId, [interviewId]));
    if (consent && !consent.challenges) throw new InterviewError('no_task_consent');
    return { interview, consent };
  }

  /** The original task a reveal or a variant starts from: the guide's on a competency of the interview, or a library one. */
  async function originOf(ctx: WorkspaceContext, interview: Interview, origin: TaskOrigin) {
    if (origin.kind === 'library')
      return (await libraryFor(ctx, interview)).find((t) => t.id === origin.taskId) ?? null;
    const task = interview.competencyIds.includes(origin.competencyId)
      ? await guideTask(ctx, interview.id, origin.competencyId)
      : null;
    return task && { competencyId: origin.competencyId, scenario: task.scenario };
  }

  /** The interview's own-code files (AIV-P2-103), on its competencies, each as the candidate would see it. */
  async function ownCodeFiles(ctx: WorkspaceContext, interview: Interview): Promise<OwnCodeFile[]> {
    // SAFETY: read for the interview's own candidate and job, so a send finds no other person's evidence item.
    const files = (await ports.ownCode?.(ctx, interview.candidateId, interview.jobId)) ?? [];
    return files.flatMap((file) =>
      interview.competencyIds.includes(file.competencyId)
        ? [{ ...shownCode(file), finding: file.finding, competencyId: file.competencyId, question: file.question }]
        : [],
    );
  }

  /** The attempt and its interview, for who holds the interview's scorecard (its interviewer or an admin, on the job). */
  async function heldAttempt(ctx: WorkspaceContext, attemptId: string) {
    const attempt = z.uuid().safeParse(attemptId).success
      ? await tasksFor(ctx.tx).find(ctx.workspaceId, attemptId)
      : null;
    if (!attempt) throw new InterviewError('task_not_found');
    await scorecardHolder(ports, ctx, attempt.interviewId);
    return attempt;
  }

  const viewOf = (stored: LiveTaskAttempt, trail: readonly AssistTurn[]): LiveTaskView => {
    const at = now();
    const attempt = attemptAt(stored, at);
    const answered = attempt.submittedAt !== null;
    return {
      id: attempt.id,
      competencyId: attempt.competencyId,
      title: attempt.title,
      scenario: attempt.scenario,
      aiPolicy: attempt.aiPolicy,
      minutes: attempt.minutes,
      status: attempt.status,
      seconds:
        secondsTaken(attempt) ??
        (attempt.status === 'opened' && attempt.openedAt
          ? Math.floor((at.getTime() - attempt.openedAt.getTime()) / 1000)
          : null),
      extraMinutes: attempt.extraMinutes,
      warmUp: isWarmUp(attempt),
      timeRequested: attempt.timeRequestedAt !== null && takesAnswers(attempt, at),
      // SAFETY: the interviewer sees the answer only once it is sent (or the task ended), never while it is typed.
      answer: answered ? attempt.answer : null,
      answerFormat: attempt.answerFormat,
      disclosure: answered ? attempt.disclosure : null,
      code: attempt.code && {
        path: attempt.code.path,
        startLine: attempt.code.startLine,
        endLine: attempt.code.endLine,
      },
      prompts: answeredTurns(trail)
        .filter((t) => t.attemptId === attempt.id)
        .map((t) => ({ prompt: t.prompt, reply: t.reply, seconds: secondsIn(attempt.openedAt, t.at) })),
    };
  };

  /** Stores a task the interviewer previewed, for a link (`toPage` false) or the candidate's page, and returns its token. */
  async function create(
    ctx: WorkspaceContext,
    interviewId: string,
    raw: RevealInput,
    toPage: boolean,
  ): Promise<RevealedTask> {
    const input = revealInputSchema.parse(raw);
    const { interview, consent } = await revealable(ctx, interviewId);
    const { source } = input;
    // Never a warm-up: the explanation is evidence, and a warm-up's answer is not.
    const own =
      source.kind === 'explain_own_code' && !input.options
        ? (await ownCodeFiles(ctx, interview)).find(
            (f) => f.itemId === source.itemId && f.finding === source.finding && f.question === source.question,
          )
        : undefined;
    const picked =
      source.kind === 'explain_own_code'
        ? own && { competencyId: own.competencyId, scenario: own.question }
        : source.kind === 'own'
          ? interview.competencyIds.includes(source.competencyId) && source
          : await originOf(ctx, interview, source.kind === 'variant' ? source.of : source);
    if (!picked) throw new InterviewError('task_not_found');
    const store = tasksFor(ctx.tx);
    // A variant keeps its original's competency (and the preview's policy and minutes); it is never a task already
    // revealed on the job, nor the original itself (AIV-P2-056).
    // SAFETY: a variant's text comes from the request: it must pass the rules the drafted variant passed.
    if (source.kind === 'variant' && ports.variantRules(source.scenario).length > 0)
      throw new InterviewError('variant_invalid');
    // SAFETY: the interviewer's words pass the same rules: a task found to ask for a personal trait, in its title or options too, is not sent.
    // shortcut: the rule knows phrases ("your age", "how old"), so a trait asked in other words passes, and the interviewer
    // who writes it is the backstop; widen `asksProtectedTrait` if the pilot shows one.
    if (
      source.kind === 'own' &&
      [source.scenario, input.title, ...(input.options ?? [])].some((text) => ports.variantRules(text).length > 0)
    )
      throw new InterviewError('own_task_invalid');
    if (
      source.kind === 'variant' &&
      sameTask(source.scenario, [picked.scenario, ...(await store.scenariosOnJob(ctx.workspaceId, interview.jobId))])
    )
      throw new InterviewError('variant_duplicate');
    const at = now();
    const earlier = await store.lockAttempts(ctx.workspaceId, interviewId);
    if (earlier.some((a) => takesAnswers(a, at))) throw new InterviewError('task_open');
    // SAFETY: a task goes to the page only while the page is open: it asked in the last 30 seconds.
    if (toPage) {
      const seen = await ports.linksFor(ctx.tx).seenAt(ctx.workspaceId, interviewId, at);
      if (!seen || at.getTime() - seen.getTime() > PAGE_OPEN_MS) throw new InterviewError('page_not_open');
    }
    // SAFETY: the page takes a task only from a candidate who said yes to live tasks: no answer is not a yes here.
    // A no was refused in `revealable`, so here it is no answer, said as that (AIV-P1-784).
    if (toPage && !consent?.challenges) throw new InterviewError('task_consent_unanswered');
    // SAFETY: a warm-up is never a competency's only task: a written one was sent on it first.
    if (input.options && !earlier.some((a) => a.competencyId === picked.competencyId && !isWarmUp(a)))
      throw new InterviewError('warm_up_only');
    const { token, hash } = ports.newToken();
    const attemptId = ports.newId();
    // SAFETY: the scenario is the stored guide's or library's, the interviewer's own task checked above (AIV-P1-784), or the own-code list's question for lines of the
    // candidate's stored evidence (AIV-P2-103), never other text of the request's: the preview is what is sent. A
    // variant's text is the request's, checked above against the drafted variant's rules and every task revealed on
    // the job, on its original's competency (no draft is stored between "Make a variant" and "Use this variant").
    await store.insert({
      id: attemptId,
      workspaceId: ctx.workspaceId,
      interviewId,
      jobId: interview.jobId,
      competencyId: picked.competencyId,
      title: input.title,
      scenario: source.kind === 'variant' ? source.scenario : picked.scenario,
      // A warm-up is never helped by the AI helper: nothing about it is rated.
      aiPolicy: input.options ? 'not_allowed' : input.aiPolicy,
      minutes: input.minutes,
      tokenHash: hash,
      status: 'revealed',
      revealedAt: at,
      openedAt: null,
      submittedAt: null,
      closesAt: linkCloses(at),
      // The extra time the candidate agreed to (AIV-P1-200): every task opens with it, and it changes no rating or score.
      extraMinutes: consent?.extraTime ? agreedExtraMinutes(input.minutes) : 0,
      timeRequestedAt: null,
      answer: '',
      answerFormat: 'text',
      disclosure: '',
      sentToPage: toPage,
      options: input.options ?? null,
      code: own ? shownCode(own) : null,
    });
    return { attemptId, token };
  }

  return {
    /**
     * Reveals a task (AIV-P2-055): the guide's on one of the interview's competencies, or a library task offered for it,
     * with the policy, minutes and title the interviewer chose in the preview. Stores the attempt with the link's hash
     * and returns the token once. Only who holds the scorecard (its interviewer or an admin, on a job they reach), on an
     * interview in progress, one open task at a time, and never when the candidate's answer in force (AIV-P1-200) said no
     * to live tasks. Writes nothing else: no score, stage or status.
     */
    async revealLiveTask(ctx: WorkspaceContext, interviewId: string, raw: RevealInput): Promise<RevealedTask> {
      return create(ctx, interviewId, raw, false);
    },

    /**
     * "Send to candidate" (AIV-P2-102): the same task, bound to the candidate's interview page instead of a link (nothing
     * to paste: the page asks for it every 5 seconds). As a reveal, and only while that page is open (it asked in the
     * last 30 seconds: `page_not_open`; Credalent cannot see the call itself, ADR-019). A multiple-choice warm-up
     * (`options`) is never evidence and never a competency's only task (`warm_up_only`). Extra time the candidate agreed
     * to (AIV-P1-200) is added without them asking: 50 %, rounded up to a minute. Writes no score, stage or status.
     */
    async sendLiveTask(ctx: WorkspaceContext, interviewId: string, raw: RevealInput): Promise<SentTask> {
      const { attemptId } = await create(ctx, interviewId, raw, true);
      return { attemptId };
    },

    /** The interview's revealed tasks, newest first, as they stand now. Only who holds the scorecard; anyone else is refused. */
    async getLiveTasks(ctx: WorkspaceContext, interviewId: string): Promise<LiveTaskView[]> {
      await scorecardHolder(ports, ctx, interviewId);
      const store = tasksFor(ctx.tx);
      const attempts = await store.forInterview(ctx.workspaceId, interviewId);
      const trail = await store.trails(
        ctx.workspaceId,
        attempts.map((a) => a.id),
      );
      return attempts.map((a) => viewOf(a, trail));
    },

    /**
     * "Make a variant for this candidate" (AIV-P2-056): the task rewritten on its surface by `interviews.liveTaskVariant`,
     * stored nowhere, on an interview that may get a task (`task_not_started`, `no_task_consent` as a reveal). Its
     * competency, policy and minutes are the original's, set by the preview, never the model's. A
     * variant matching a task already revealed on the job (or the original) is drafted once more, then refused
     * (`variant_duplicate`); no variant at all is `variant_failed`. Who as `revealLiveTask`.
     */
    async draftTaskVariant(ctx: WorkspaceContext, interviewId: string, raw: VariantInput): Promise<TaskVariant> {
      const { source } = variantInputSchema.parse(raw);
      // SAFETY: as a reveal: no model call for an interview not in progress or a candidate who said no to live tasks.
      const { interview } = await revealable(ctx, interviewId);
      const picked = await originOf(ctx, interview, source);
      const competency = (await competencyNames(ctx, interview)).find((c) => c.id === picked?.competencyId)?.name;
      if (!picked || !competency) throw new InterviewError('task_not_found');
      const taken = [picked.scenario, ...(await tasksFor(ctx.tx).scenariosOnJob(ctx.workspaceId, interview.jobId))];
      // The evidence the guide's task cites; a library task cites none on this interview.
      const evidence =
        source.kind === 'guide'
          ? ((await guideTask(ctx, interviewId, picked.competencyId))?.citations.map((c) => c.quote) ?? [])
          : [];
      for (let tries = 0; tries < 2; tries++) {
        const drafted = await ports.draftVariant?.(ctx, interview.candidateId, {
          competency,
          scenario: picked.scenario,
        });
        if (!drafted) throw new InterviewError('variant_failed');
        if (!sameTask(drafted.scenario, taken)) return { ...drafted, evidence };
      }
      throw new InterviewError('variant_duplicate');
    },

    /** The library tasks the member may pick for this interview (`libraryFor`), newest first. Who as `revealLiveTask`. */
    async listTaskLibrary(ctx: WorkspaceContext, interviewId: string): Promise<LibraryTaskView[]> {
      const interview = await scorecardHolder(ports, ctx, interviewId);
      return (await libraryFor(ctx, interview)).map(({ id, competencyId, title, scenario, aiPolicy, minutes }) => ({
        id,
        competencyId,
        title,
        scenario,
        aiPolicy,
        minutes,
      }));
    },

    /** The files of "Explain your own code" for this interview (`ownCodeFiles`). Who as `revealLiveTask`. */
    async listOwnCode(ctx: WorkspaceContext, interviewId: string): Promise<OwnCodeFile[]> {
      return ownCodeFiles(ctx, await scorecardHolder(ports, ctx, interviewId));
    },

    /** Saves the guide's task on a competency of the interview to the workspace library, as the preview shows it. */
    async saveTaskToLibrary(
      ctx: WorkspaceContext,
      interviewId: string,
      raw: SaveToLibraryInput,
    ): Promise<{ taskId: string }> {
      const input = saveInputSchema.parse(raw);
      const interview = await scorecardHolder(ports, ctx, interviewId);
      const { competencyId } = input.source;
      const task = interview.competencyIds.includes(competencyId) && (await guideTask(ctx, interviewId, competencyId));
      const name = (await competencyNames(ctx, interview)).find((c) => c.id === competencyId)?.name;
      if (!task || !name) throw new InterviewError('task_not_found');
      const taskId = ports.newId();
      await tasksFor(ctx.tx).saveToLibrary({
        id: taskId,
        workspaceId: ctx.workspaceId,
        title: input.title,
        scenario: task.scenario,
        aiPolicy: input.aiPolicy,
        minutes: input.minutes,
        competencyName: name,
        sourceJobId: interview.jobId,
        createdBy: ctx.userId,
        createdAt: now(),
      });
      return { taskId };
    },

    /**
     * "Give 10 more minutes", asked for or not: the time box and the link both move 10 minutes on, and a request is
     * answered. Nothing about it reaches a rating or score. `task_closed` once the task no longer takes answers.
     */
    async extendLiveTask(ctx: WorkspaceContext, attemptId: string): Promise<void> {
      const attempt = await heldAttempt(ctx, attemptId);
      if (!takesAnswers(attempt, now())) throw new InterviewError('task_closed');
      const { closesAt, extraMinutes } = withExtraTime(attempt);
      if (
        !(await tasksFor(ctx.tx).update(ctx.workspaceId, attempt.id, attempt.status, {
          closesAt,
          extraMinutes,
          timeRequestedAt: null,
        }))
      )
        throw new InterviewError('task_closed');
    },

    /**
     * "Close task": the link stops working at once. An opened task keeps its last saved answer, sent as of now, as when
     * the time is up. `task_closed` once it no longer takes answers.
     */
    async closeLiveTask(ctx: WorkspaceContext, attemptId: string): Promise<void> {
      const attempt = await heldAttempt(ctx, attemptId);
      const at = now();
      if (!takesAnswers(attempt, at)) throw new InterviewError('task_closed');
      const patch = {
        status: 'closed' as const,
        closesAt: at,
        submittedAt: attempt.openedAt && at,
        timeRequestedAt: null,
      };
      if (!(await tasksFor(ctx.tx).update(ctx.workspaceId, attempt.id, attempt.status, patch)))
        throw new InterviewError('task_closed');
    },
  };
}

/** The system's reads and writes behind a task link: no member, so each is named here and nothing else is reachable. */
export type TaskLinkPorts = Pick<Ports, 'storeFor' | 'now'> & {
  tasksFor(tx: Tx): LiveTaskStore;
  linksFor(tx: Tx): Pick<LinkStore, 'findByHash' | 'markSeen'>;
  hash(token: string): string;
  /** The workspace of the attempt with this token hash, or null: the one read outside a workspace's scope. */
  findWorkspace(tokenHash: string): Promise<string | null>;
  /** The workspace of the candidate link with this token hash, or null (the page's one read outside a scope). */
  findPageWorkspace(tokenHash: string): Promise<string | null>;
  inWorkspace<T>(workspaceId: string, work: (tx: Tx) => Promise<T>): Promise<T>;
  /** False while the workspace takes no new work (suspended). */
  workspaceActive(tx: Tx, workspaceId: string): Promise<boolean>;
  readJobTitle(scope: Scope, jobId: string): Promise<string | null>;
  /** The candidate's identifiers, which the AI client replaces in every text it sends (ADR-006 point 7). */
  identifiersOf?(scope: Scope, candidateId: string): Promise<AssistIdentifiers | undefined>;
  /**
   * The AI helper's one model call (`interviews.liveTaskAssist@1` through `@credalent/ai`, AIV-P2-056), made with no
   * transaction open: the task, this attempt's earlier turns and the new prompt, nothing else, and the identifiers the
   * client replaces. `budget` when the workspace has spent its daily AI budget, `unavailable` when no reply came back.
   * Undefined in an app with no AI configured.
   */
  assist?(
    workspaceId: string,
    request: {
      scenario: string;
      turns: { prompt: string; reply: string }[];
      prompt: string;
      identifiers: AssistIdentifiers;
    },
  ): Promise<{ reply: string; inputTokens: number; outputTokens: number } | 'budget' | 'unavailable'>;
  newId(): string;
};

/**
 * A candidate's names, emails and phones, the shape `@credalent/ai` takes; declared here because nothing of the
 * scorecard's use cases imports the AI platform (loadScorecard.test.ts).
 */
export type AssistIdentifiers = { names: readonly string[]; emails: readonly string[]; phones: readonly string[] };

/** What the candidate's page shows: the job and the task, never a person. The saved answer, so a reload loses nothing. */
export type TaskPage = Omit<TaskSnapshot, 'scenario'> & {
  /** Null until the time box starts: a fetch that runs no script (a link preview, curl) never reads the task off the clock. */
  scenario: string | null;
  jobTitle: string;
  extraMinutes: number;
  /** The time box left; the whole suggested time (and extra) until the page opens it. */
  remainingMs: number;
  opened: boolean;
  timeRequested: boolean;
  answer: string;
  answerFormat: AnswerFormat;
  disclosure: string;
  /** A multiple-choice warm-up's options, once the time box runs (AIV-P2-102); null for a written task. */
  options: string[] | null;
  /** The candidate's own lines to explain, once the time box runs (AIV-P2-103): the path they supplied, no repository. */
  code: Omit<OwnCode, 'itemId'> | null;
  /** The AI helper's prompts and replies so far, on an AI-allowed task once opened (AIV-P2-056); else none. */
  assistant: { prompt: string; reply: string }[];
  /** The attempt's AI allowance is used (`allowanceUsed`): the helper says so and makes no call. */
  allowanceUsed: boolean;
};

/**
 * The AI helper's answer to one prompt (AIV-P2-056). `refused`: the task does not allow AI, its time box has not
 * started, or the prompt is empty or too long; `gone`: the link is not open. Either way nothing was asked of the model.
 */
export type AssistResult =
  | { status: 'answered' | 'allowance_used' | 'unavailable'; page: TaskPage }
  | { status: 'refused' }
  | { status: 'gone' };

const codeOf = ({ path, startLine, endLine, excerpt }: OwnCode) => ({ path, startLine, endLine, excerpt });

/** Whether the AI helper is offered (AIV-P2-056): an AI-allowed task whose time box runs. */
const helped = (attempt: LiveTaskAttempt) => attempt.aiPolicy === 'allowed_with_disclosure' && !!attempt.openedAt;

/**
 * Longer than the helper's longest call (three 30-second attempts, waits of up to 10 seconds between them, the budget
 * reads): an older reservation is stale.
 */
const RESERVATION_MS = 3 * 60_000;

const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

/**
 * The candidate's side of a task, built by `createTaskLinks` (`via` 'task': the task's own link, `/t/<token>`) or
 * `createPageTasks` (`via` 'page': the candidate's interview page, `/i/<token>`, AIV-P2-102, where the token is the
 * interview's link and the task is the one the interviewer sent to it). Null for every link that is not open.
 */
export function taskLinkUseCases(p: TaskLinkPorts, via: 'task' | 'page' = 'task') {
  const { tasksFor, now } = p;

  /**
   * Runs `work` on the link's attempt in its workspace; null for a link that is not open, whatever the reason. With
   * `poll` it is the page's ask: the page is stamped as open now, and a page with no task open gets `poll.none`.
   */
  async function open<T>(
    token: string,
    work: (ctx: Scope, attempt: LiveTaskAttempt, jobTitle: string, interview: Interview) => Promise<T>,
    poll?: { none: T },
  ) {
    if (!tokenSchema.safeParse(token).success) return null;
    const tokenHash = p.hash(token);
    const workspaceId = await (via === 'page' ? p.findPageWorkspace(tokenHash) : p.findWorkspace(tokenHash));
    if (!workspaceId) return null;
    return p.inWorkspace(workspaceId, async (tx) => {
      const ctx = { tx, workspaceId };
      if (!(await p.workspaceActive(tx, workspaceId))) return null;
      let attempt: LiveTaskAttempt | null = null;
      if (via === 'page') {
        const link = await p.linksFor(tx).findByHash(workspaceId, tokenHash);
        // SAFETY: an expired or revoked link opens nothing, whatever else is true of its interview.
        if (!link || link.revokedAt || link.expiresAt <= now()) return null;
        if (poll) await p.linksFor(tx).markSeen(workspaceId, link.id, now());
        // SAFETY: the task is the link's round's own, never one the request names.
        const sent = await tasksFor(tx).sentForRound(workspaceId, link.applicationId, link.round);
        attempt = sent.find((a) => takesAnswers(a, now())) ?? null;
      } else attempt = await tasksFor(tx).findByHash(workspaceId, tokenHash);
      // SAFETY: an expired, closed or answered task opens nothing, whatever else is true of it.
      if (!attempt || !takesAnswers(attempt, now())) return poll ? poll.none : null;
      // A task is open only while its interview is: a submitted scorecard or a cancel ends it.
      const interview = await p.storeFor(tx).find(workspaceId, attempt.interviewId);
      if (interview?.status !== 'in_progress') return poll ? poll.none : null;
      const jobTitle = await p.readJobTitle(ctx, attempt.jobId);
      return jobTitle === null ? null : work(ctx, attempt, jobTitle, interview);
    });
  }

  /** The page with the AI helper's trail, read when the task offers the helper. */
  const pageWithTrail = async ({ tx, workspaceId }: Scope, attempt: LiveTaskAttempt, jobTitle: string) =>
    pageOf(attempt, jobTitle, helped(attempt) ? await tasksFor(tx).trails(workspaceId, [attempt.id]) : []);

  const pageOf = (attempt: LiveTaskAttempt, jobTitle: string, trail: readonly AssistTurn[]): TaskPage => ({
    jobTitle,
    title: attempt.title,
    // SAFETY: the task is shown only once its clock runs, so the time taken cannot start after it was read.
    scenario: attempt.openedAt ? attempt.scenario : null,
    options: attempt.openedAt ? attempt.options : null,
    code: attempt.openedAt && attempt.code ? codeOf(attempt.code) : null,
    aiPolicy: attempt.aiPolicy,
    minutes: attempt.minutes,
    extraMinutes: attempt.extraMinutes,
    remainingMs: remainingMs(attempt, now()),
    opened: attempt.openedAt !== null,
    timeRequested: attempt.timeRequestedAt !== null,
    answer: attempt.answer,
    answerFormat: attempt.answerFormat,
    disclosure: attempt.disclosure,
    assistant: answeredTurns(trail).map(({ prompt, reply }) => ({ prompt, reply })),
    allowanceUsed: helped(attempt) && allowanceUsed(trail, now()),
  });

  return {
    /**
     * The task as it stands. Writes nothing, however often it is opened (a chat app's link preview included), and holds
     * no scenario until `startTask` has started the time box.
     */
    openTask: (token: string): Promise<TaskPage | null> => open(token, pageWithTrail),

    /**
     * The candidate's interview page asks for its task (AIV-P2-102), every 5 seconds: stamps the page as open now, which
     * lets the interviewer send one, and answers the task sent to it, or none. Only `via` 'page'; null for a link that is
     * not open. Changes no score, rank or stage.
     */
    pollTask: (token: string): Promise<{ page: TaskPage | null } | null> =>
      via === 'page'
        ? open<{ page: TaskPage | null }>(
            token,
            async (scope, attempt, jobTitle) => ({ page: await pageWithTrail(scope, attempt, jobTitle) }),
            { none: { page: null } },
          )
        : Promise.resolve(null),

    /**
     * The page's script opened the task: the time box starts now, once. A repeat writes nothing. Not the page's GET,
     * which a chat app's link preview would make, so the time starts only when a person has the task in front of them.
     */
    startTask: (token: string): Promise<TaskPage | null> =>
      open(token, async (scope, attempt, jobTitle) => {
        const { tx, workspaceId } = scope;
        if (attempt.status !== 'revealed') return pageWithTrail(scope, attempt, jobTitle);
        const patch = { status: 'opened' as const, openedAt: now() };
        // Another tab opened it first: its time box stands.
        if (!(await tasksFor(tx).update(workspaceId, attempt.id, 'revealed', patch))) {
          const again = await tasksFor(tx).find(workspaceId, attempt.id);
          return again && pageWithTrail(scope, again, jobTitle);
        }
        return pageOf({ ...attempt, ...patch }, jobTitle, []);
      }),

    /**
     * Saves the answer (every 15 seconds and on "Submit answer"): the text, its format and the AI-use disclosure, nothing
     * else. With `submit` the task is answered and the link closes: `sent`. Null for a link that is not open (time up
     * included: the last saved answer is the one sent) or an input that is not `answerInputSchema`.
     */
    saveAnswer: (token: string, raw: unknown, submit: boolean): Promise<TaskPage | 'sent' | null> =>
      open(token, async (scope, attempt, jobTitle) => {
        const { tx, workspaceId } = scope;
        const input = answerInputSchema.safeParse(raw);
        if (!input.success) return null;
        const at = now();
        const { answer, format: answerFormat, disclosure } = input.data;
        // A warm-up takes one of its options or nothing: no free text (AIV-P2-102).
        if (attempt.options && answer !== '' && !attempt.options.includes(answer)) return null;
        // A disclosure only where AI is allowed: a not-allowed task asks for none.
        const said = attempt.aiPolicy === 'allowed_with_disclosure' ? disclosure : '';
        const patch = {
          answer,
          answerFormat,
          disclosure: said,
          openedAt: attempt.openedAt ?? at,
          ...(submit
            ? { status: 'submitted' as const, submittedAt: at, timeRequestedAt: null }
            : { status: 'opened' as const }),
        };
        if (!(await tasksFor(tx).update(workspaceId, attempt.id, attempt.status, patch))) return null;
        return submit ? 'sent' : pageWithTrail(scope, { ...attempt, ...patch }, jobTitle);
      }),

    /** "Ask for more time": the interviewer's panel says so until they give it. Nothing reads it for a rating or score. */
    askForTime: (token: string): Promise<TaskPage | null> =>
      open(token, async (scope, attempt, jobTitle) => {
        const { tx, workspaceId } = scope;
        if (attempt.timeRequestedAt) return pageWithTrail(scope, attempt, jobTitle);
        const patch = { timeRequestedAt: now() };
        if (!(await tasksFor(tx).update(workspaceId, attempt.id, attempt.status, patch))) return null;
        return pageWithTrail(scope, { ...attempt, ...patch }, jobTitle);
      }),

    /**
     * One prompt to the AI helper (AIV-P2-056), on an AI-allowed task whose time box runs, in three steps so no database
     * transaction is open while the model answers. First, in one short transaction under a lock on the attempt: the
     * link, the policy, the prompt and the allowance are checked and the turn is reserved (counted, no reply yet). Then
     * the model call. Then, in a second transaction, the reply and its tokens are stored if the link is still open; else,
     * or when no reply came, the reservation is dropped, so nothing about a failure is kept. At the attempt's allowance
     * (`allowanceUsed`) or the workspace's spent daily AI budget no model call is made (`allowance_used`); `unavailable`
     * when no reply came. `refused` for a task that does not allow AI, a task not started yet, or an empty or too long
     * prompt, and `gone` for a link that is not open, before anything is read or asked. The reply grades nothing.
     */
    askLiveTaskAssistant: async (token: string, raw: unknown): Promise<AssistResult> => {
      const reserved = await open(token, async (scope, attempt, jobTitle, interview) => {
        const { tx, workspaceId } = scope;
        // SAFETY: a task that does not allow AI gets no helper: refused before any read, budget or model call.
        if (!helped(attempt)) return { status: 'refused' as const };
        const prompt = assistPromptSchema.safeParse(raw);
        if (!prompt.success) return { status: 'refused' as const };
        const store = tasksFor(tx);
        // A reservation older than the longest model call was left by a process that stopped mid-call: dropped here, so
        // it no longer counts. Until the next prompt (or the attempt's deletion) it stays, hidden by `answered`.
        const locked = await store.lockTrail(workspaceId, attempt.id);
        const stale = locked.filter((t) => t.reply === null && now().getTime() - t.at.getTime() > RESERVATION_MS);
        for (const t of stale) await store.removeTurn(workspaceId, t.id);
        const trail = locked.filter((t) => !stale.includes(t));
        const page = pageOf(attempt, jobTitle, trail);
        // SAFETY: at the allowance no model call is made (the cost cap, ASSIST_CAPS). A reserved turn counts as a prompt
        // (count and rate) at 0 tokens until its reply lands: up to 6 calls at once can each pass the token check, a
        // bounded overshoot, as the workspace's daily budget allows.
        if (allowanceUsed(trail, now())) return { status: 'allowance_used' as const, page };
        const identifiers = p.assist && (await p.identifiersOf?.(scope, interview.candidateId));
        if (!identifiers) return { status: 'unavailable' as const, page };
        const turn: AssistTurn = {
          id: p.newId(),
          workspaceId,
          attemptId: attempt.id,
          sequence: nextSequence(trail),
          prompt: prompt.data,
          reply: null,
          inputTokens: 0,
          outputTokens: 0,
          at: now(),
        };
        await store.addTurn(turn);
        // The task and this attempt's own answered turns only: never the rubric, the gap, a score or the candidate.
        const request = {
          scenario: attempt.scenario,
          turns: answeredTurns(trail).map((t) => ({ prompt: t.prompt, reply: t.reply })),
          prompt: prompt.data,
          identifiers,
        };
        return { status: 'reserved' as const, turn, request };
      });
      if (!reserved) return { status: 'gone' };
      if (reserved.status !== 'reserved') return reserved;
      const { turn, request } = reserved;
      const drop = () => p.inWorkspace(turn.workspaceId, (tx) => tasksFor(tx).removeTurn(turn.workspaceId, turn.id));
      let answer: Awaited<ReturnType<NonNullable<TaskLinkPorts['assist']>>>;
      let settled: TaskPage | null;
      try {
        answer = p.assist ? await p.assist(turn.workspaceId, request) : 'unavailable';
        // The page as it stands, the reply stored only while the link is still open (the time box may end meanwhile).
        settled = await open(token, async (scope, attempt, jobTitle) => {
          const store = tasksFor(scope.tx);
          if (typeof answer === 'string') await store.removeTurn(scope.workspaceId, turn.id);
          else if (!(await store.answerTurn(scope.workspaceId, turn.id, answer))) return null;
          return pageWithTrail(scope, attempt, jobTitle);
        });
      } catch (error) {
        // An unexpected failure keeps nothing of the prompt either.
        await drop().catch(() => undefined);
        throw error;
      }
      if (!settled) {
        await drop();
        return { status: 'gone' };
      }
      if (answer === 'budget') return { status: 'allowance_used', page: settled };
      if (answer === 'unavailable') return { status: 'unavailable', page: settled };
      return { status: 'answered', page: settled };
    },
  };
}
