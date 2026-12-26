// AIV-P2-185, AIV-P2-186: what the help pages show, the form's rules and the allow-listed context (ADR-028 point 5). Pure.
import {
  createSchema,
  STATUSES,
  type Context,
  type Rating,
  type Status,
  type Stuck,
  type Subject,
} from '@credalent/support';
import { z } from 'zod';
import { routeTemplate } from '@/features/status-page/domain/routeTemplate.ts';
import { pagePath } from './page.ts';

export { pagePath };

/** The support team's hours are Gulf hours, whatever the workspace's zone (ADR-028 point 10). */
export const SUPPORT_ZONE = 'Asia/Dubai';

/** Common answers, kept in the repository: `help.answers.<id>` in en.json. */
export const ANSWERS = ['email', 'weights', 'backed', 'sheet'] as const;
export type AnswerId = (typeof ANSWERS)[number];

/** The answers whose title or text holds every typed word. */
export function searchAnswers<T extends { title: string; body: string }>(answers: readonly T[], query: string): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return answers.filter((a) => words.every((word) => `${a.title} ${a.body}`.toLowerCase().includes(word)));
}

const first = (ua: string, names: readonly [RegExp, string][]) => names.find(([test]) => test.test(ua))?.[1];

/** "Chrome on Mac" from a user agent; the full string is never sent. */
export function browserName(userAgent: string): string {
  const browser =
    first(userAgent, [
      [/Edg\//, 'Edge'],
      [/Firefox\/|FxiOS\//, 'Firefox'],
      [/Chrome\/|CriOS\//, 'Chrome'],
      [/Safari\//, 'Safari'],
    ]) ?? 'Other browser';
  const system = first(userAgent, [
    [/iPhone|iPad/, 'iOS'],
    [/Android/, 'Android'],
    [/Windows/, 'Windows'],
    [/Mac OS X/, 'Mac'],
    [/Linux/, 'Linux'],
  ]);
  return system ? `${browser} on ${system}` : browser;
}

const JOB_PATH = /^\/app\/jobs\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(\/|$)/;

/** The only context sent with a request, all of it shown to the person first. */
export function buildContext(seen: {
  page: string | null;
  userAgent: string;
  now: Date;
  errorReference: string | null;
}): Context {
  const page = seen.page === null ? null : pagePath(seen.page);
  const jobId = page?.match(JOB_PATH)?.[1];
  return {
    // The route only: a candidate's id in it would outlive their deletion (ADR-028 point 7).
    ...(page && { page: routeTemplate(page) }),
    ...(jobId && { jobId }),
    browser: browserName(seen.userAgent),
    time: seen.now.toISOString(),
    ...(seen.errorReference && /^[\w-]{1,64}$/.test(seen.errorReference) && { errorReference: seen.errorReference }),
  };
}

/** The form's fields, checked with the module's own rules. */
export const requestForm = createSchema.pick({ subject: true, title: true, text: true, stuck: true });
export type RequestForm = z.infer<typeof requestForm>;

export const requestIdSchema = z.uuid();

/** A request's status as its chip says it: a working one the team answered waits for the asker. */
export type Standing = Status | 'waiting';
export const standing = ({ status, waiting }: { status: Status; waiting: boolean }): Standing =>
  status === 'working' && waiting ? 'waiting' : status;

export const stepOf = (status: Status) => STATUSES.indexOf(status);

/** "Rania K" from a display name; null when there is none, or it is an email (ADR-028 point 4). */
export function helperName(displayName: string | null | undefined): string | null {
  const parts = displayName?.includes('@') ? [] : (displayName?.trim().split(/\s+/).filter(Boolean) ?? []);
  const [name, ...rest] = parts;
  const initial = rest.at(-1)?.[0];
  return name ? [name, initial?.toUpperCase()].filter(Boolean).join(' ') : null;
}

export type RequestRow = {
  id: string;
  number: string;
  /** Null once removed. */
  title: string | null;
  standing: Standing;
  updatedAt: Date;
};

export type MessageView = {
  /** Null for the request's own text. */
  id: string | null;
  from: 'you' | 'colleague' | 'team';
  /** The colleague's name, or the team member's first name and last initial; null when unknown. */
  author: string | null;
  text: string | null;
  createdAt: Date;
};

export type RequestDetail = {
  id: string;
  number: string;
  title: string | null;
  status: Status;
  waiting: boolean;
  /** When it closes by itself, while it is fixed. */
  closesAt: Date | null;
  createdAt: Date;
  helper: string | null;
  /** Support minutes to the first answer; null while there is none. */
  firstAnswerMinutes: number | null;
  job: string | null;
  rating: Rating | null;
  subject: Subject;
  stuck: Stuck;
  messages: MessageView[];
};

/** A known problem as a member reads it (AIV-P2-189). */
export type KnownProblem = {
  id: string;
  title: string;
  text: string;
  subject: Subject;
  startedAt: Date;
  following: boolean;
};

/** "Tell me when it is fixed" and "Follow it". */
export type FollowView = {
  following: (problem: KnownProblem) => boolean;
  pending: boolean;
  failed: boolean;
  onFollow: (problemId: string) => void;
};

/** "Ask for help" as its form draws it: the hook's view model (ADR-003). */
export type NewRequestView = {
  title: FieldBinding;
  text: FieldBinding;
  errors: { title: boolean; text: boolean };
  subject: Subject;
  stuck: Stuck;
  onSubject: (value: string) => void;
  onStuck: (value: string) => void;
  /** What will be sent with the request; null until the page is in the browser. */
  context: Context | null;
  pending: boolean;
  failed: boolean;
  onSubmit: () => void;
};

/** React Hook Form's `register()` of one field. */
type FieldBinding = {
  name: string;
  onChange: (event: { target: unknown }) => unknown;
  onBlur: (event: { target: unknown }) => unknown;
  ref: (element: unknown) => void;
};

/** My request's changes, as the page draws them. */
export type RequestController = {
  reply: string;
  onReplyChange: (next: string) => void;
  missing: boolean;
  pending: boolean;
  failed: 'reply' | 'change' | null;
  onSend: () => unknown;
  onSolved: (solved: boolean) => void;
  onClose: () => void;
  onRate: (rating: Rating) => void;
  removing: { messageId: string | null } | null;
  onRemoveOpen: (messageId: string | null) => void;
  onRemoveCancel: () => void;
  onRemove: () => unknown;
};
