import { z } from 'zod';

// AIV-P3-014: "Withdraw application" on My applications.

/** The application's id, from the browser: only ever compared with the signed-in candidate's own. */
export const withdrawInput = z.uuid();

/** `withdrawn`; `already` (ended or withdrawn before) and `gone` (not theirs) change nothing; `failed` on an error. */
export type WithdrawResult = 'withdrawn' | 'already' | 'gone' | 'failed';

/** The withdraw dialog's view model (useWithdrawController): one dialog open at a time, by application id. */
export type WithdrawModel = {
  openId: string | null;
  pending: boolean;
  failed: boolean;
  onOpenChange: (applicationId: string, open: boolean) => void;
  onConfirm: () => void;
};
