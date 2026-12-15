/** An email as its recipient gets it (AIV-P1-551): rendered by the notifications module from the same template. */
export type RenderedEmail = { subject: string; html: string; text: string };

/** The preview of the email a confirm would send; `off` where no email leaves (OUTBOUND) or none can be rendered. */
export type EmailPreviewState = { status: 'loading' } | { status: 'ready'; email: RenderedEmail } | { status: 'off' };

const words = (text: string) => new Set(text.toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);

/**
 * The recruiter's note as the invitation email may carry it (AIV-P1-551), or null for the standard introduction: an email
 * cannot be taken back, so a note with any word of the name of anyone on the job stays on the shortlist page, behind
 * the link, and out of the email (AGENTS.md 1.2).
 * shortcut: matches whole name words only, so a nickname or a misspelt name passes; check against a pack-level
 * redaction once one exists for free text.
 */
export function invitationNote(note: string, names: readonly (string | null)[]): string | null {
  const trimmed = note.trim();
  if (!trimmed) return null;
  const inNote = words(trimmed);
  const named = names.some((name) => name && [...words(name)].some((word) => inNote.has(word)));
  return named ? null : trimmed;
}
