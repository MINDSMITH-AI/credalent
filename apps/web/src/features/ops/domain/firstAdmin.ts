// The first admin's invitation of a workspace nobody has joined (AIV-P5-084). Pure: no React, no I/O (ADR-003).
import { z } from 'zod';

const email = z.string().trim().pipe(z.email().max(254));

/** `seen`: the link's end the operator confirmed, so a second press sends nothing. */
export const resendFirstAdminSchema = z.strictObject({
  workspaceId: z.uuid(),
  invitationId: z.uuid(),
  seen: z.iso.datetime(),
});
export const changeFirstAdminSchema = z.strictObject({ workspaceId: z.uuid(), invitationId: z.uuid(), email });

export const isAdminEmail = (value: string) => email.safeParse(value).success;

export type FirstAdmin = { id: string; email: string; expiresAt: Date; expired: boolean };

/** `joined`: someone is a member now. `changed`: the invitation is not the one on screen any more. */
export type FirstAdminError = 'joined' | 'changed' | 'not_active';
export type FirstAdminResult =
  /** `link` is set only where no email is sent: the one time it is shown. */
  { ok: true; link: string | null } | { ok: false; error: FirstAdminError };

export type FirstAdminView = {
  /** Null once someone joined: only what the last press did is left to read. */
  invitation: FirstAdmin | null;
  /** Which card is open. */
  open: 'send' | 'change' | null;
  onOpenChange: (open: 'send' | 'change' | null) => void;
  email: string;
  onEmailChange: (email: string) => void;
  invalid: boolean;
  /** "Change address" shows its preview. */
  previewing: boolean;
  onBack: () => void;
  onConfirmSend: () => Promise<boolean | void>;
  /** Resolves to `false` while there is more to do (the card stays open). */
  onConfirmChange: () => Promise<boolean | void>;
  outcome: FirstAdminResult | null;
  onCopy: (link: string) => void;
};
