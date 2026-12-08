import { z } from 'zod';

// AIV-P2-090, AIV-P1-408: the candidate's "Ask us to delete your data" page, opened from the signed link in an email.
// Opening a valid link emails a one-time code to the address on file; only that code records the request.

/** The signed token in the link: 69 bytes, base64url. Its version, expiry and signature are checked on the server. */
export const deleteToken = z.string().regex(/^[\w-]{92}$/);

/** The six-digit code from the confirmation email. */
export const deleteCode = z
  .string()
  .trim()
  .regex(/^\d{6}$/);

/** What opening the link did: a code is on its way (or still live), five wrong codes locked it, or none can be sent. */
export type DeleteOpenResult = 'sent' | 'locked' | 'already' | 'unavailable';

/** What entering the code did: `already` when this candidate's request was recorded before; `invalid` for a bad link. */
export type DeleteRequestResult =
  'recorded' | 'already' | 'invalid' | 'wrong' | 'codeExpired' | 'locked' | 'limited' | 'failed';

export type DeleteDataModel = {
  opened: DeleteOpenResult;
  /** Null until a code is entered. */
  result: DeleteRequestResult | null;
  pending: boolean;
  code: string;
  onCode: (code: string) => void;
  onSubmit: () => void;
};
