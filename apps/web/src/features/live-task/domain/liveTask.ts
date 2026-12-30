import {
  answerInputSchema,
  ASSIST_CAPS,
  originSchema,
  revealInputSchema,
  type AiPolicy,
  type AnswerFormat,
  type LibraryTaskView,
  type LiveTaskView,
  type OwnCodeFile,
  type TaskPage,
  type TaskVariant,
} from '@credalent/interviews';
import { z } from 'zod';

// AIV-P2-055: a live task during the interview. The interviewer's panel on the scorecard reveals it; the candidate
// answers on /t/[token]. Pure.

/** The page saves the answer this often, so nothing typed is lost. */
export const AUTOSAVE_MS = 15_000;
/** The interviewer's panel asks again this often while a task is open. */
export const POLL_MS = 5_000;

/** What the candidate's page posts: the token, what to do and, to save, the answer text, its format and the disclosure. */
// `via` 'page': the token is the candidate's interview link and the task is the one sent to that page (AIV-P2-102).
const via = z.literal('page').optional();
export const taskActionSchema = z.discriminatedUnion('op', [
  z.strictObject({ token: z.string().max(100), op: z.enum(['start', 'ask']), via }),
  answerInputSchema.extend({ token: z.string().max(100), op: z.enum(['save', 'submit']), via }),
]);

/** What the interview page posts to ask for its task (AIV-P2-102): the link's token only. */
export const pollActionSchema = z.strictObject({ token: z.string().max(100) });

/** What the candidate's AI helper posts (AIV-P2-056): the token and the prompt, nothing else. */
export const assistActionSchema = z.strictObject({
  token: z.string().max(100),
  via,
  prompt: z.string().max(ASSIST_CAPS.promptChars),
});
export const PROMPT_MAX = ASSIST_CAPS.promptChars;

/** The AI helper's answer as the page takes it: the page with its trail, or why there is none. */
export type AssistOutcome =
  { status: 'answered' | 'allowance_used' | 'unavailable'; page: TaskPage } | { status: 'limited' | 'failed' };

/** `gone`: the link is not open, whatever the reason. `sent`: the answer was submitted. */
export type TaskResult = { status: 'open'; page: TaskPage } | { status: 'sent' | 'gone' | 'limited' | 'failed' };
/** The interview page's ask: its task, none yet, or a link that is not open. */
export type PollResult = { status: 'open'; page: TaskPage } | { status: 'none' | 'gone' | 'limited' | 'failed' };
export type TaskLoad = { status: 'open'; page: TaskPage } | { status: 'gone' | 'limited' };

export type { AiPolicy, AnswerFormat, LibraryTaskView, LiveTaskView, OwnCodeFile, TaskPage, TaskVariant };

/** The lines of a file, as they are named: "eval/grader.py · lines 40–92". */
export type CodeRange = NonNullable<LiveTaskView['code']>;

/** The candidate page's model: the task, the answer being written, and what happened last. */
export type TaskPageModel = {
  page: TaskPage;
  answer: string;
  format: AnswerFormat;
  disclosure: string;
  /** The time box left, counted down in the browser from the server's figure. */
  remainingMs: number;
  /** `sent` after "Submit answer", `timeUp` when the time box ended, `gone` when the link closed meanwhile. */
  ended: 'sent' | 'timeUp' | 'gone' | null;
  saving: boolean;
  problem: 'limited' | 'failed' | null;
  onAnswer: (answer: string) => void;
  onFormat: (format: AnswerFormat) => void;
  onDisclosure: (disclosure: string) => void;
  onSubmit: () => void;
  onAskForTime: () => void;
  /** The AI helper's prompt being written, and how its last ask ended (AIV-P2-056). */
  prompt: string;
  assistant: 'idle' | 'asking' | 'allowance_used' | 'unavailable';
  onPrompt: (prompt: string) => void;
  onAsk: () => void;
};

/** "9:05" for the counter: minutes and seconds left, rounded up so it reads 0:00 only at the end. */
export function clock(ms: number) {
  const seconds = Math.ceil(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** Minutes and seconds of a duration: "Answered in 8 min 40 s". */
export const minSec = (seconds: number) => ({ minutes: Math.floor(seconds / 60), seconds: seconds % 60 });

/** What the interviewer may change in the preview before revealing: the title, the AI-use policy and the minutes. */
export const previewSchema = revealInputSchema.pick({ title: true, aiPolicy: true, minutes: true, options: true });
export type Preview = z.infer<typeof previewSchema>;

/** A task the interviewer may reveal: the guide's on a competency, one from the library, or the candidate's own code. */
export type TaskSource =
  | { kind: 'guide'; competencyId: string }
  | { kind: 'library'; taskId: string; competencyId: string }
  | { kind: 'explain_own_code'; itemId: string; finding: number; question: string; competencyId: string }
  /** Written by the interviewer in the preview card (AIV-P1-784). */
  | { kind: 'own'; competencyId: string };

/** What the preview card may change; the scenario and competency only on the interviewer's own task. */
export type PreviewPatch = Partial<Preview> & { scenario?: string; competencyId?: string };

/** A task shown in the preview card: exactly what the candidate will see, bar the time left and the answer box. */
export type Candidate = Preview & { source: TaskSource; scenario: string; code?: TaskPage['code'] };

/** The suggested time to explain a file (AIV-P2-103); the interviewer may change it in the preview. */
export const OWN_CODE_MINUTES = 5;
/** The time a task written here starts with; the interviewer may change it. */
export const OWN_TASK_MINUTES = 10;

/**
 * A multiple-choice warm-up's options, one per line (AIV-P2-102); undefined for a written task. More or fewer than 2 to 6
 * lines are passed through, so the server's schema (and the panel's `previewSchema` check) refuses them.
 */
export const parseOptions = (text: string): string[] | undefined => {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  return lines.length > 0 ? lines : undefined;
};

export const revealSchema = revealInputSchema.extend({ interviewId: z.uuid() });
export const variantSchema = z.strictObject({ interviewId: z.uuid(), source: originSchema });
export const attemptSchema = z.strictObject({ interviewId: z.uuid(), attemptId: z.uuid() });

/** The panel's data for one interview: its competencies' names and guide tasks, and the revealed tasks. */
export type LiveTaskPanelData = {
  interviewId: string;
  /** Who holds the scorecard, while it is open: the reveal controls show. The server checks again. */
  canReveal: boolean;
  /** `send`: the live page (AIV-P2-102), a task goes to the candidate's interview page; `link`: the scorecard, a link to paste. */
  mode: 'link' | 'send';
  /** What the candidate answered about live tasks, and whether their tasks run longer (derived by the scorecard). */
  sendTo: { tasks: 'agreed' | 'declined' | 'unanswered'; longer: boolean };
  /** Only an interview in progress takes a reveal; the server says so to anyone who tries before. */
  competencies: {
    competencyId: string;
    name: string;
    /** Not planned for this round: no task is written on it. */ other?: boolean;
    guideTask: (Preview & { scenario: string }) | null;
  }[];
  tasks: LiveTaskView[];
};

export type PanelError =
  | 'task_not_started'
  | 'task_open'
  | 'no_task_consent'
  | 'task_consent_unanswered'
  | 'task_not_found'
  | 'task_closed'
  | 'page_not_open'
  | 'warm_up_only'
  | 'variant_failed'
  | 'variant_duplicate'
  | 'variant_invalid'
  | 'own_task_invalid'
  | 'failed';

/** The interviewer panel's model (`useLiveTaskController`). */
export type LiveTaskModel = {
  canReveal: boolean;
  mode: LiveTaskPanelData['mode'];
  sendTo: LiveTaskPanelData['sendTo'];
  /** "Sent to the candidate" after a send, until the next action. */
  sentNote: boolean;
  competencies: LiveTaskPanelData['competencies'];
  tasks: LiveTaskView[];
  /** The task in the preview card: exactly what the candidate will see. Nothing is stored while it is open. */
  preview: Candidate | null;
  /** "Pick from library"'s list once asked for; null before. */
  library: LibraryTaskView[] | null;
  /** "Explain your own code"'s files once asked for (AIV-P2-103); null before. */
  ownCode: OwnCodeFile[] | null;
  error: PanelError | null;
  /** The last revealed task's link, shown once to paste into the call's chat, and whether it was copied. */
  link: { url: string; copied: boolean } | null;
  saved: boolean;
  busy: boolean;
  /** The variant drafted for the task in the preview (AIV-P2-056), shown beside it; null before one is asked for. */
  variant: TaskVariant | null;
  drafting: boolean;
  onReveal: (competencyId: string) => void;
  onPick: () => Promise<void>;
  /** "Write a task" (AIV-P1-784): an empty one in the preview card. */
  onWrite: () => void;
  /** The multiple-choice options as typed, one per line (AIV-P2-102). */
  onOptions: (text: string) => void;
  optionsText: string;
  onUse: (task: LibraryTaskView) => void;
  onOwnCode: () => Promise<void>;
  /** `title`: the task's title in the page's language, which the interviewer may change in the preview. */
  onExplain: (file: OwnCodeFile, title: string) => void;
  onChange: (patch: PreviewPatch) => void;
  onCancel: () => void;
  onConfirm: () => Promise<boolean>;
  onSaveToLibrary: () => Promise<void>;
  onExtend: (attemptId: string) => Promise<void>;
  onClose: (attemptId: string) => Promise<void>;
  /** "Make a variant for this candidate" and "Make another". */
  onVariant: () => Promise<void>;
  /** "Use the original": back to the original's preview. */
  onOriginal: () => void;
};
