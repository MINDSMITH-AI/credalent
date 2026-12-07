import type { Consent } from '@credalent/interviews';

// AIV-P1-200: the candidate's answers as the live page and the calendar's panel show them. Pure.

/** The answer in force, ISO times for the browser. No answer is null and counts as no. */
export type ConsentView = {
  transcription: boolean;
  challenges: boolean;
  extraTime: boolean;
  wordingVersion: string;
  /** When an agreed transcript was stopped; null if it was not. */
  withdrawnAt: string | null;
};

export const toConsentView = (consent: Consent | null | undefined): ConsentView | null =>
  consent
    ? {
        transcription: consent.transcription,
        challenges: consent.challenges,
        extraTime: consent.extraTime,
        wordingVersion: consent.wordingVersion,
        withdrawnAt: consent.withdrawnAt?.toISOString() ?? null,
      }
    : null;

/** A stop made after the call began says "from 14:20"; a "no" given before it just says notes only. */
export const stoppedDuringCall = (consent: ConsentView | null | undefined, scheduledAt: string | null) =>
  !!consent?.withdrawnAt && !!scheduledAt && consent.withdrawnAt >= scheduledAt ? new Date(consent.withdrawnAt) : null;
