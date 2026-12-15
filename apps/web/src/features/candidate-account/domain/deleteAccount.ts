import { z } from 'zod';

// AIV-P3-014: "Delete my account and data".

/** Where the candidate lands, signed out, once the deletion has started. */
export const ACCOUNT_DELETED = '/candidates/deleted';

/** The email typed to confirm; the server compares it with the account's verified email, never trusting it otherwise. */
export const deleteAccountInput = z.strictObject({ email: z.string().trim().max(320) });

/** Why nothing was deleted; on success the action signs the candidate out and redirects instead. */
export type DeleteAccountResult = 'mismatch' | 'failed';

/** Whether the typed email is the verified one, ignoring case and spaces around it. */
export const sameEmail = (typed: string, verified: string) => typed.trim().toLowerCase() === verified.toLowerCase();

/** The delete dialog's view model (useDeleteAccountController). */
export type DeleteAccountModel = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  email: string;
  onEmail: (email: string) => void;
  pending: boolean;
  error: DeleteAccountResult | null;
  onSubmit: () => void;
};
