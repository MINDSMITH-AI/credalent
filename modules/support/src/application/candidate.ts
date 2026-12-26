// What a candidate does with their own questions (AIV-P2-194): ask, and read the answers. Everything runs in that
// account's scoped transaction. The clock, take, assign, reply and solve rules are the console's, unchanged.
import { uuidv7 } from '@credalent/db/uuidv7';
import {
  dueAt,
  parse,
  QUESTIONS_PER_DAY,
  questionSchema,
  SupportError,
  type SupportMessage,
} from '../domain/request.ts';
import type { Store } from './ports.ts';

export type CandidateQuestion = {
  id: string;
  /** Null once removed. */
  text: string | null;
  createdAt: Date;
  /** The team's answers, oldest first; a note is never among them. */
  answers: Pick<SupportMessage, 'id' | 'text' | 'createdAt'>[];
};

export type Questions = {
  /** One account's sends take turns until commit, so two at once cannot both pass the limit. */
  lock(): Promise<void>;
  /** When each question since `since` was asked, oldest first. */
  askedSince(since: Date): Promise<Date[]>;
  list(): Promise<{ id: string; text: string | null; createdAt: Date }[]>;
  erase(): Promise<void>;
};

const DAY = 86_400_000;
/** The list's title: the question's first line, as a member's title is what they typed. */
const titleOf = (text: string) => (text.split('\n', 1)[0] as string).slice(0, 120);

export function candidateUseCases(p: { store: Store; questions: Questions; accountId: string; now: () => Date }) {
  return {
    /** `retryAt` set and nothing stored once the day's questions are used up. */
    async ask(input: unknown): Promise<{ requestId: string } | { retryAt: Date }> {
      const { requestKey, text } = parse(questionSchema, input);
      await p.questions.lock();
      const sent = await p.store.findByKey(p.accountId, requestKey);
      if (sent) return { requestId: sent.id };
      const at = p.now();
      const asked = await p.questions.askedSince(new Date(at.getTime() - DAY));
      // SAFETY: mutation check: this limit removed -> "Too many: the fourth in a day says when to try again and stores nothing" failed
      const oldest = asked.at(-QUESTIONS_PER_DAY);
      if (oldest) return { retryAt: new Date(oldest.getTime() + DAY) };
      const created = await p.store.insert({
        id: uuidv7(at.getTime()),
        askerUserId: p.accountId,
        requestKey,
        subject: 'question',
        title: titleOf(text),
        text,
        // "A person answers, usually the same day": four support hours.
        stuck: 'slow',
        context: {},
        dueAt: dueAt('slow', at),
        createdAt: at,
      });
      if (!created) throw new SupportError('not_found');
      return { requestId: created.id };
    },

    /** The account's questions, newest first, each with the answers to it. */
    async list(): Promise<CandidateQuestion[]> {
      const rows = await p.questions.list();
      const found = [];
      for (const row of rows) {
        const messages = await p.store.messages(row.id, 'member');
        found.push({ ...row, answers: messages.map(({ id, text, createdAt }) => ({ id, text, createdAt })) });
      }
      return found;
    },

    erase: () => p.questions.erase(),
  };
}
export type CandidateQuestions = ReturnType<typeof candidateUseCases>;
