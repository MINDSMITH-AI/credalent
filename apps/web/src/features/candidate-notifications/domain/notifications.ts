// The candidate's notifications page (AIV-P2-193): what a row shows, the email switches and the question box. Pure.
import { z } from 'zod';

export type NotificationItem = {
  id: string;
  subject: 'received' | 'proof_asked' | 'interview' | 'news' | 'answer' | 'message';
  needsYou: boolean;
  isNew: boolean;
  updatedAt: Date;
  /** The job's public title and company descriptor; empty on an answer. */
  jobTitle: string;
  company: string | null;
  /** A proof request: how many things it asks for, the competencies they show, and its id. */
  count: number;
  names: string[];
  requestId: string | null;
  /** An interview's booked time, and whether it moved. */
  time: Date | null;
  moved: boolean;
  /** An answered question and its answers; null where the text was removed. */
  question: string | null;
  answers: (string | null)[];
  /** An operator's wording for this row's title (AIV-P2-192). */
  words?: string | null;
  /** An operator's service news (AIV-P2-190): its own title and text. */
  message?: { title: string; body: string } | null;
};

export type EmailSubject = 'asked' | 'interview' | 'news' | 'card';
export type EmailChoices = Record<EmailSubject, boolean>;
export const EMAIL_SUBJECTS = ['asked', 'interview', 'news', 'card'] as const;
/** Every interview email asks the candidate to pick or keep a time, so it cannot be turned off. */
export const ALWAYS_EMAILED: EmailSubject = 'interview';

export type Tab = 'all' | 'needsYou' | 'goodToKnow';
export const inTab = (tab: Tab, item: Pick<NotificationItem, 'needsYou'>) =>
  tab === 'all' || (tab === 'needsYou') === item.needsYou;

export const idInput = z.uuid();
export const choiceInput = z.strictObject({ subject: z.enum(['asked', 'news', 'card']), email: z.boolean() });
export type ChoiceInput = z.infer<typeof choiceInput>;
export const QUESTION_MAX = 5000;
export const questionInput = z.strictObject({
  requestKey: z.uuid(),
  text: z.string().trim().min(1).max(QUESTION_MAX),
});

export type ActionResult = 'ok' | 'failed';
export type AskResult = { state: 'sent' } | { state: 'limited'; retryAt: Date } | { state: 'failed' };

/** What the page's controllers hand the components. */
export type NotificationsModel = {
  tab: Tab;
  setTab: (tab: Tab) => void;
  pending: boolean;
  failed: boolean;
  /** The row "Undo" brings back; null once there is none. */
  cleared: string | null;
  onClear: (id: string) => void;
  onUndo: () => void;
  onMarkAll: () => void;
  onChoice: (input: ChoiceInput) => void;
};

export type QuestionError = 'empty' | 'tooLong' | 'failed' | 'limited';
export type QuestionModel = {
  /** Null while the box is closed. */
  text: string | null;
  pending: boolean;
  sent: boolean;
  error: QuestionError | null;
  retryAt: Date | null;
  onOpen: () => void;
  onCancel: () => void;
  onChange: (text: string) => void;
  onSend: () => void;
};
