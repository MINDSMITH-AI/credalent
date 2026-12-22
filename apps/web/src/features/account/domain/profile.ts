// "Your account" profile (AIV-P1-382). Pure: no React, no I/O (ADR-003).
import { DISPLAY_NAME_MAX } from '@credalent/identity';
import { z } from 'zod';

export { DISPLAY_NAME_MAX };

/** What the profile shows: the signed-in member's own name and email, and the workspace's time zone (read only). */
export type Profile = { displayName: string; email: string; timeZone: string };

/**
 * "Save": only a name. Whose it is comes from the session (`ctx.userId`), never the request, so the schema takes no id
 * and is strict: a body that names a user is refused. Same trim and bounds as `IdentityContract.setDisplayName`.
 */
export const displayNameInput = z.object({ displayName: z.string().trim().min(1).max(DISPLAY_NAME_MAX) }).strict();

/** What the form shows and does; the controller hook builds it and the component renders it. */
export type ProfileView = {
  /** The name saved last. */
  saved: string;
  value: string;
  onChange: (value: string) => void;
  /** Leaving an empty name says so at once. */
  onBlur: () => void;
  /** Shown once the field was left empty, or a save was tried with an empty or too long name. */
  invalid: boolean;
  pending: boolean;
  failed: boolean;
  /** True from a successful save until the next edit. */
  done: boolean;
  onSubmit: () => Promise<void>;
};
