import { z } from 'zod';

// AIV-P1-409: the code a signed-in candidate types when their email was not the one the request went to.

/** The six digits from the email, as typed (spaces around them trimmed). */
export const linkCodeInput = z.strictObject({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/),
});

/** `linked`, or why not: a wrong code (tries left), an expired or spent one, malformed input, or a failure. */
export type LinkCodeResult = 'linked' | 'wrong' | 'expired' | 'invalid' | 'failed';

/** The link code form's view model (useLinkCodeController). */
export type LinkCodeModel = {
  code: string;
  onCode: (code: string) => void;
  /** Null before the first try; `checking` while one is on its way. */
  result: LinkCodeResult | 'checking' | null;
  onSubmit: () => void;
};
