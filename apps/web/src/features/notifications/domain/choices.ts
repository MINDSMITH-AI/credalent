// "How we tell you" (AIV-P2-182): the member's own choices as the form holds them and the server action takes them.
import type { Choices, ChoiceSubject } from '@credalent/notifications';
import { z } from 'zod';

/** In the artboard's order. "Sign-in and security" is not one of them: it has no switch and the server takes none. */
export const choiceSubjects = [
  'evidence',
  'approvals',
  'interviews',
  'candidates',
  'support',
  'news',
] as const satisfies readonly ChoiceSubject[];

const subjects = z.array(z.enum(choiceSubjects)).max(choiceSubjects.length);
// SAFETY: mutation check: `z.strictObject` made `z.object` -> "refuses another member's id" failed
// SAFETY: mutation check: 'security' accepted as a subject -> "refuses turning security off" failed
export const choicesSchema = z.strictObject({
  appOff: subjects,
  emailOff: subjects,
  quiet: z.boolean(),
  digest: z.boolean(),
}) satisfies z.ZodType<Choices>;

export type Channel = 'appOff' | 'emailOff';

/** The choices with one subject's channel turned on or off. */
export const withChannel = (choices: Choices, channel: Channel, subject: ChoiceSubject, on: boolean): Choices => ({
  ...choices,
  [channel]: on ? choices[channel].filter((s) => s !== subject) : [...new Set([...choices[channel], subject])],
});

export type HowWeTellYouProps = {
  choices: Choices;
  /** The last change was not saved. */
  failed: boolean;
  onChange: (next: Choices) => void;
  onRetry: () => void;
};
