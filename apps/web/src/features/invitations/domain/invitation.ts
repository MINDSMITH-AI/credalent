import { INVITE_MESSAGE_MAX, type InvitationPageView } from '@credalent/intake';
import { z } from 'zod';

// AIV-P2-023: inviting someone who applied themselves to another job, and their answer at /invited/[token]. Pure.

export const inviteTargetSchema = z.strictObject({ personId: z.uuid(), jobId: z.uuid() });
export const sendInviteSchema = inviteTargetSchema.extend({
  message: z.string().trim().min(1).max(INVITE_MESSAGE_MAX),
  /** The preview's own id: confirming it twice makes one invitation. */
  invitationId: z.uuid(),
  /** What the preview offered ("Send invitation" or "Create link"): refused when that changed since. */
  channel: z.enum(['email', 'link']),
});

/** `already_sent`: this invitation exists, so the screen must not say that nothing was sent. */
export type InviteError = 'not_invitable' | 'removed' | 'withdrawn' | 'closed' | 'changed' | 'already_sent' | 'failed';
export type InvitePreview =
  | {
      ok: true;
      name: string;
      jobTitle: string;
      message: string;
      channel: 'email' | 'link';
      /** An unanswered invitation to this job stops working once this one is sent. */
      replaces: boolean;
      invitationId: string;
      /** The evidence the drafted message names (AIV-P2-157); empty when the fixed message stands. */
      sources: { id: string; text: string; href: string | null }[];
      /** The draft failed, so the fixed message is shown and says so; it can still be edited and sent. */
      draftFailed: boolean;
    }
  | { ok: false; error: InviteError };
/** `link` and `message` are returned once, to copy: only the token's hash is kept. */
export type InviteSent =
  | { ok: true; channel: 'email' }
  | { ok: true; channel: 'link'; link: string; message: string }
  | { ok: false; error: InviteError };

/** The accept page's path: an opaque token only (AGENTS.md 1.2). */
export const invitedPath = (token: string) => `/invited/${token}`;

export const answerSchema = z.strictObject({ token: z.string().max(100), consent: z.boolean() });

export type AcceptView = InvitationPageView | { status: 'limited' };
export type AcceptModel = {
  view: AcceptView;
  consent: boolean;
  onConsent: (ticked: boolean) => void;
  onAccept: () => void;
  onDecline: () => void;
  pending: boolean;
  /** "Yes" was pressed with the box not ticked. */
  missing: boolean;
  failed: boolean;
};

/** The recruiter's "Invite to this role" preview and what its confirm did. */
export type InviteView = {
  /** Null while the preview is read, or when nothing is open. */
  preview: Extract<InvitePreview, { ok: true }> | null;
  open: boolean;
  message: string;
  error: InviteError | null;
  /** After the confirm: sent by email, or the link and message to copy once. */
  sent: Extract<InviteSent, { ok: true }> | null;
  onOpen: (personId: string) => Promise<void>;
  onRetry: () => Promise<void>;
  onMessageChange: (message: string) => void;
  onSend: () => Promise<false | undefined>;
  onCancel: () => void;
  /** Closes the copy view: the link is not shown again. */
  onDone: () => void;
  onCopy: (text: string) => Promise<void>;
  copied: boolean;
};
