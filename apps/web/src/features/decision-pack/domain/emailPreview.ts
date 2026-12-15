/** An email as its recipient gets it (AIV-P1-551): rendered by the notifications module from the same template. */
export type RenderedEmail = { subject: string; html: string; text: string };

/** The preview of the email a confirm would send; `off` where no email leaves (OUTBOUND) or none can be rendered. */
export type EmailPreviewState = { status: 'loading' } | { status: 'ready'; email: RenderedEmail } | { status: 'off' };
