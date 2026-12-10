import { z } from 'zod';

// The candidate's answers on their interview page (AIV-P1-200): a transcript, live tasks and extra time. Pure.

/** The wording version the candidate answers; the words live in `packages/i18n` under this version. A new wording is a new version. */
export const CONSENT_VERSION = 'interview-consent@1';

/** What the candidate chose; no reason is asked for extra time, so no health information is collected. */
export const consentAnswersSchema = z.strictObject({
  transcription: z.boolean(),
  challenges: z.boolean(),
  extraTime: z.boolean(),
});
export type ConsentAnswers = z.infer<typeof consentAnswersSchema>;

/** One stored answer (`interviews.candidate_consents`, append-only). */
export type ConsentRow = ConsentAnswers & {
  id: string;
  workspaceId: string;
  interviewId: string;
  wordingVersion: string;
  answeredAt: Date;
};

/** The answer in force: the newest row, and when transcription was withdrawn (an agreement taken back), else null. */
export type Consent = ConsentAnswers & { wordingVersion: string; answeredAt: Date; withdrawnAt: Date | null };

/**
 * The newest answer is the one in force; no answer is null, which every reader counts as no (AGENTS.md 1.2), with one
 * named exception: a live task (AIV-P2-055) is refused only on an answer of no, because the pilot holds interviews
 * without the candidate's page and the interviewer asks in the call; nothing about the task is scored.
 */
// SAFETY: a missing answer is null, never a default of yes.
export function consentInForce(rows: readonly ConsentRow[]): Consent | null {
  // Ties (two answers in one instant) break by id, which is a uuidv7 and so in creation order.
  const sorted = rows.toSorted((a, b) => a.answeredAt.getTime() - b.answeredAt.getTime() || a.id.localeCompare(b.id));
  const last = sorted.at(-1);
  if (!last) return null;
  const { transcription, challenges, extraTime, wordingVersion, answeredAt } = last;
  const agreedBefore = sorted.some((row) => row.transcription);
  return {
    transcription,
    challenges,
    extraTime,
    wordingVersion,
    answeredAt,
    withdrawnAt: !transcription && agreedBefore ? answeredAt : null,
  };
}

/** A wording version split at "@" for the audit log, which refuses a value that looks like an email address. */
export const wordingParts = (version: string) => ({
  wording: version.split('@')[0] ?? version,
  revision: version.split('@')[1] ?? '',
});
