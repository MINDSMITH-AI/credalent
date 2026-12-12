import { LINK_ORIGINS, type LinkOrigin } from '@credalent/intake';
import { z } from 'zod';

// A member adds a work link on a candidate's application (AIV-P1-076), from the profile's "Add a work link"
// (AIV-P1-469). Messages are keys under `evidence.addLink` in packages/i18n.

/** The link as typed: trimmed, https only, at most 2048 characters. The dialog and the server check the same rule. */
export const workLinkSchema = z
  .string()
  .trim()
  .max(2048, 'invalidUrl')
  .pipe(z.url({ protocol: /^https$/, error: 'invalidUrl' }));

/** The server action's input, validated again on the server (AGENTS.md 3.7). The job is the application's, never sent. */
export const addLinkSchema = z.strictObject({
  applicationId: z.uuid(),
  url: workLinkSchema,
  /** "Where did this link come from?": the member's statement, never proof of who wrote the work. */
  origin: z.enum(LINK_ORIGINS),
});
export type AddLinkInput = z.input<typeof addLinkSchema>;

/**
 * `invalidUrl`: not an https link (nothing saved); `exists`: the application already carries it; `notReadable`: an
 * application from before confirmed batches, which the worker never reads; `failed`: anything else. Every error says
 * nothing about the link itself.
 */
export type AddLinkResult = { ok: true } | { ok: false; error: 'invalidUrl' | 'exists' | 'notReadable' | 'failed' };

export type AddWorkLinkError = Extract<AddLinkResult, { ok: false }>['error'];

export type AddWorkLinkView = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  url: string;
  onUrlChange: (url: string) => void;
  origin: LinkOrigin;
  onOriginChange: (origin: LinkOrigin) => void;
  pending: boolean;
  error: AddWorkLinkError | null;
  onConfirm: () => void;
};
