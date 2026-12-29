import { z } from 'zod';

// AIV-P5-061: "Correct my data" and the identity check's link.

/** Enough to say what is wrong; the admin reads it whole. */
export const DESCRIPTION_MAX = 1000;

// Only a correction: nothing makes an export file (AIV-P5-071, #1391, is closed as not planned).
// Until it is reopened a copy is made by hand when someone asks through the Contact page.
// SAFETY: mutation check: let `kind` also be 'export' -> "an export sent to the action is refused" failed
export const dataRequestInput = z.strictObject({
  kind: z.literal('correct'),
  description: z.string().trim().min(1).max(DESCRIPTION_MAX),
});
export type DataRequestInput = z.input<typeof dataRequestInput>;

/** A link's token: 32 random bytes, base64url. */
export const identityToken = z.string().regex(/^[\w-]{43}$/);

export type DataRequestResult = 'sent' | 'already' | 'nothing_held' | 'unavailable' | 'limited' | 'failed';

export type IdentityState = 'ready' | 'confirmed' | 'used' | 'lapsed' | 'invalid' | 'limited' | 'failed';

export type DataRequestsModel = {
  /** The correction dialog. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  description: string;
  onDescription: (description: string) => void;
  pending: boolean;
  /** What the last request did; null before any. */
  result: DataRequestResult | null;
  onCorrect: () => void;
};

export type ConfirmIdentityModel = { state: IdentityState; pending: boolean; onConfirm: () => void };
