import { z } from 'zod';
import type { JoinView } from './joinInterview.ts';

// AIV-P1-200: the candidate's answers on their interview page. Pure.

/** What the answer posts: the link's token, the wording version that was shown and three booleans. */
export const consentSchema = z.strictObject({
  token: z.string().max(100),
  version: z.string().max(60),
  transcription: z.boolean(),
  challenges: z.boolean(),
  extraTime: z.boolean(),
});

export type ConsentChoice = { transcription: boolean; challenges: boolean; extraTime: boolean };

/** `gone`: the link is not open, whatever the reason. */
export type ConsentResult =
  { status: 'saved'; page: JoinView; taken: boolean } | { status: 'gone' | 'limited' | 'failed' };

export type ConsentModel = {
  /** The wording version to show: the one answered, or the current one. */
  wording: string;
  /** What is chosen now: the answer in force, or "no" to both before any answer. */
  choice: ConsentChoice;
  /** False before the first answer. */
  answered: boolean;
  /** The choice on screen differs from the answer in force: nothing is saved until "Save my answers". */
  unsaved: boolean;
  /** Where "Stop transcription" puts the focus once it is done. */
  noteRef: { current: HTMLOutputElement | null };
  started: boolean;
  /** The answer in force says yes to a transcript. */
  transcribing: boolean;
  pending: boolean;
  result: ConsentResult | null;
  onChange: (patch: Partial<ConsentChoice>) => void;
  onSave: () => void;
  onStop: () => void;
};
