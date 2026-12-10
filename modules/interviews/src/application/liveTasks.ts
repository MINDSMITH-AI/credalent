import type { Tx } from '@credalent/db';
import type { WorkspaceContext } from '@credalent/workspaces';
import { z } from 'zod';
import { consentInForce } from '../domain/consent.ts';
import { InterviewError } from '../domain/interview.ts';
import {
  answerInputSchema,
  attemptAt,
  linkCloses,
  remainingMs,
  revealInputSchema,
  secondsTaken,
  takesAnswers,
  withExtraTime,
  type AnswerFormat,
  type AttemptStatus,
  type LibraryTask,
  type LiveTaskAttempt,
  type RevealInput,
  type TaskSnapshot,
} from '../domain/liveTask.ts';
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
};

export type LiveTaskPorts = Pick<Ports, 'storeFor' | 'authorize' | 'jobResource' | 'newId' | 'now'> & {
  tasksFor(tx: Tx): LiveTaskStore;
  guidesFor(tx: Tx): Pick<GuideStore, 'find'>;
  consentsFor(tx: Tx): Pick<ConsentStore, 'forInterviews'>;
  /** The job's approved rubric version and its competencies' names (the jobs module's unauthorised read). */
  rubric(
    tx: Tx,
    workspaceId: string,
    jobId: string,
  ): Promise<{ id: string; competencies: { id: string; name: string }[] } | null>;
  /** 32 random bytes, URL-safe, and their SHA-256 hex. */
  newToken(): { token: string; hash: string };
};

/** A revealed task as the interviewer's panel shows it. `answer` and `disclosure` only once answered. */
export type LiveTaskView = TaskSnapshot & {
  id: string;
  competencyId: string;
  status: AttemptStatus;
  /** Answered: from opening to the answer; open: from opening to now; else null. */
  seconds: number | null;
  extraMinutes: number;
  /** "The candidate asked for more time", until it is given. */
  timeRequested: boolean;
  answer: string | null;
  answerFormat: AnswerFormat;
  disclosure: string | null;
};

/** A library task offered for this interview: saved on a competency of the same name, from a job the member reaches. */
export type LibraryTaskView = TaskSnapshot & { id: string; competencyId: string };

/** The link as revealed: the token exists only here, for the interviewer to paste once. */
export type RevealedTask = { attemptId: string; token: string };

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

  /** The attempt and its interview, for who holds the interview's scorecard (its interviewer or an admin, on the job). */
  async function heldAttempt(ctx: WorkspaceContext, attemptId: string) {
    const attempt = z.uuid().safeParse(attemptId).success
      ? await tasksFor(ctx.tx).find(ctx.workspaceId, attemptId)
      : null;
    if (!attempt) throw new InterviewError('task_not_found');
    await scorecardHolder(ports, ctx, attempt.interviewId);
    return attempt;
  }

  const viewOf = (stored: LiveTaskAttempt): LiveTaskView => {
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
      timeRequested: attempt.timeRequestedAt !== null && takesAnswers(attempt, at),
      // SAFETY: the interviewer sees the answer only once it is sent (or the task ended), never while it is typed.
      answer: answered ? attempt.answer : null,
      answerFormat: attempt.answerFormat,
      disclosure: answered ? attempt.disclosure : null,
    };
  };

  return {
    /**
     * Reveals a task (AIV-P2-055): the guide's on one of the interview's competencies, or a library task offered for it,
     * with the policy, minutes and title the interviewer chose in the preview. Stores the attempt with the link's hash
     * and returns the token once. Only who holds the scorecard (its interviewer or an admin, on a job they reach), on an
     * interview in progress, one open task at a time, and never when the candidate's answer in force (AIV-P1-200) said no
     * to live tasks. Writes nothing else: no score, stage or status.
     */
    async revealLiveTask(ctx: WorkspaceContext, interviewId: string, raw: RevealInput): Promise<RevealedTask> {
      const input = revealInputSchema.parse(raw);
      const interview = await scorecardHolder(ports, ctx, interviewId);
      if (interview.status !== 'in_progress') throw new InterviewError('task_not_started');
      const consent = consentInForce(await ports.consentsFor(ctx.tx).forInterviews(ctx.workspaceId, [interviewId]));
      // A missing answer is no answer: the pilot holds interviews without the candidate's page (AIV-P1-199).
      if (consent && !consent.challenges) throw new InterviewError('no_task_consent');
      const { source } = input;
      const fromGuide =
        source.kind === 'guide' && interview.competencyIds.includes(source.competencyId)
          ? await guideTask(ctx, interviewId, source.competencyId)
          : null;
      const picked =
        source.kind === 'guide'
          ? fromGuide && { competencyId: source.competencyId, scenario: fromGuide.scenario }
          : (await libraryFor(ctx, interview)).find((t) => t.id === source.taskId);
      if (!picked) throw new InterviewError('task_not_found');
      const store = tasksFor(ctx.tx);
      const at = now();
      if ((await store.lockAttempts(ctx.workspaceId, interviewId)).some((a) => takesAnswers(a, at)))
        throw new InterviewError('task_open');
      const { token, hash } = ports.newToken();
      const attemptId = ports.newId();
      // SAFETY: the scenario is the stored guide's or library's, never the request's: the preview is what is sent.
      await store.insert({
        id: attemptId,
        workspaceId: ctx.workspaceId,
        interviewId,
        jobId: interview.jobId,
        competencyId: picked.competencyId,
        title: input.title,
        scenario: picked.scenario,
        aiPolicy: input.aiPolicy,
        minutes: input.minutes,
        tokenHash: hash,
        status: 'revealed',
        revealedAt: at,
        openedAt: null,
        submittedAt: null,
        closesAt: linkCloses(at),
        extraMinutes: 0,
        timeRequestedAt: null,
        answer: '',
        answerFormat: 'text',
        disclosure: '',
      });
      return { attemptId, token };
    },

    /** The interview's revealed tasks, newest first, as they stand now. Only who holds the scorecard; anyone else is refused. */
    async getLiveTasks(ctx: WorkspaceContext, interviewId: string): Promise<LiveTaskView[]> {
      await scorecardHolder(ports, ctx, interviewId);
      return (await tasksFor(ctx.tx).forInterview(ctx.workspaceId, interviewId)).map(viewOf);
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
  hash(token: string): string;
  /** The workspace of the attempt with this token hash, or null: the one read outside a workspace's scope. */
  findWorkspace(tokenHash: string): Promise<string | null>;
  inWorkspace<T>(workspaceId: string, work: (tx: Tx) => Promise<T>): Promise<T>;
  /** False while the workspace takes no new work (suspended). */
  workspaceActive(tx: Tx, workspaceId: string): Promise<boolean>;
  readJobTitle(scope: Scope, jobId: string): Promise<string | null>;
};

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
};

const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

/** The candidate's side of a task link, built by `createTaskLinks`. Null for every link that is not open. */
export function taskLinkUseCases(p: TaskLinkPorts) {
  const { tasksFor, now } = p;

  /** Runs `work` on the link's attempt in its workspace; null for a link that is not open, whatever the reason. */
  async function open<T>(token: string, work: (ctx: Scope, attempt: LiveTaskAttempt, jobTitle: string) => Promise<T>) {
    if (!tokenSchema.safeParse(token).success) return null;
    const tokenHash = p.hash(token);
    const workspaceId = await p.findWorkspace(tokenHash);
    if (!workspaceId) return null;
    return p.inWorkspace(workspaceId, async (tx) => {
      const ctx = { tx, workspaceId };
      if (!(await p.workspaceActive(tx, workspaceId))) return null;
      const attempt = await tasksFor(tx).findByHash(workspaceId, tokenHash);
      // SAFETY: an expired, closed or answered task opens nothing, whatever else is true of it.
      if (!attempt || !takesAnswers(attempt, now())) return null;
      // A task is open only while its interview is: a submitted scorecard or a cancel ends it.
      const interview = await p.storeFor(tx).find(workspaceId, attempt.interviewId);
      if (interview?.status !== 'in_progress') return null;
      const jobTitle = await p.readJobTitle(ctx, attempt.jobId);
      return jobTitle === null ? null : work(ctx, attempt, jobTitle);
    });
  }

  const pageOf = (attempt: LiveTaskAttempt, jobTitle: string): TaskPage => ({
    jobTitle,
    title: attempt.title,
    // SAFETY: the task is shown only once its clock runs, so the time taken cannot start after it was read.
    scenario: attempt.openedAt ? attempt.scenario : null,
    aiPolicy: attempt.aiPolicy,
    minutes: attempt.minutes,
    extraMinutes: attempt.extraMinutes,
    remainingMs: remainingMs(attempt, now()),
    opened: attempt.openedAt !== null,
    timeRequested: attempt.timeRequestedAt !== null,
    answer: attempt.answer,
    answerFormat: attempt.answerFormat,
    disclosure: attempt.disclosure,
  });

  return {
    /**
     * The task as it stands. Writes nothing, however often it is opened (a chat app's link preview included), and holds
     * no scenario until `startTask` has started the time box.
     */
    openTask: (token: string): Promise<TaskPage | null> => open(token, async (_, a, jobTitle) => pageOf(a, jobTitle)),

    /**
     * The page's script opened the task: the time box starts now, once. A repeat writes nothing. Not the page's GET,
     * which a chat app's link preview would make, so the time starts only when a person has the task in front of them.
     */
    startTask: (token: string): Promise<TaskPage | null> =>
      open(token, async ({ tx, workspaceId }, attempt, jobTitle) => {
        if (attempt.status !== 'revealed') return pageOf(attempt, jobTitle);
        const patch = { status: 'opened' as const, openedAt: now() };
        // Another tab opened it first: its time box stands.
        if (!(await tasksFor(tx).update(workspaceId, attempt.id, 'revealed', patch))) {
          const again = await tasksFor(tx).find(workspaceId, attempt.id);
          return again && pageOf(again, jobTitle);
        }
        return pageOf({ ...attempt, ...patch }, jobTitle);
      }),

    /**
     * Saves the answer (every 15 seconds and on "Submit answer"): the text, its format and the AI-use disclosure, nothing
     * else. With `submit` the task is answered and the link closes: `sent`. Null for a link that is not open (time up
     * included: the last saved answer is the one sent) or an input that is not `answerInputSchema`.
     */
    saveAnswer: (token: string, raw: unknown, submit: boolean): Promise<TaskPage | 'sent' | null> =>
      open(token, async ({ tx, workspaceId }, attempt, jobTitle) => {
        const input = answerInputSchema.safeParse(raw);
        if (!input.success) return null;
        const at = now();
        const { answer, format: answerFormat, disclosure } = input.data;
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
        return submit ? 'sent' : pageOf({ ...attempt, ...patch }, jobTitle);
      }),

    /** "Ask for more time": the interviewer's panel says so until they give it. Nothing reads it for a rating or score. */
    askForTime: (token: string): Promise<TaskPage | null> =>
      open(token, async ({ tx, workspaceId }, attempt, jobTitle) => {
        if (attempt.timeRequestedAt) return pageOf(attempt, jobTitle);
        const patch = { timeRequestedAt: now() };
        if (!(await tasksFor(tx).update(workspaceId, attempt.id, attempt.status, patch))) return null;
        return pageOf({ ...attempt, ...patch }, jobTitle);
      }),
  };
}
