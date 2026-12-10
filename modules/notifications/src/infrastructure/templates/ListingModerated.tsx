import type { ListingModeratedData } from '../../domain/email.ts';
import { EmailLayout, Heading, QuotedNote, Text, type LayoutCopy } from './components.tsx';
import type { TemplateContext } from './render.ts';

// The owner's "fix asked" and "listing removed" emails (AIV-P5-026, #530), HTML and plain text. No artboard draws them:
// they follow WorkspaceDecision.tsx (the operator as sender, Credalent's own logo). The subject names no person, workspace
// or job. Deviation from EReturned: no button and no highlight; the owner edits the job in the app they already use, and
// "Owners ... can appeal" has no ticket yet, so the email says to reply.

const k = 'emails.listingModerated';

/** To the job's creator, from the operator who decided: what was decided, their message and the reason. */
export function listingModerated(data: ListingModeratedData, { t, layout, sender }: TemplateContext) {
  const { dir } = layout;
  const key = data.decision === 'removed' ? 'removed' : 'fixAsked';
  const copy: LayoutCopy = {
    ...layout,
    title: t(`${k}.${key}.subject`),
    preheader: t(`${k}.${key}.preheader`),
    sentBy: t('emails.layout.sentByOperator', { sender: sender.name }),
  };
  const heading = t(`${k}.${key}.heading`, { job: data.jobTitle });
  const body = t(`${k}.${key}.body`, { operator: sender.name });
  const messageLabel = t(`${k}.messageLabel`);
  const message = t(`${k}.quoted`, { text: data.message });
  const reasonLabel = t(`${k}.reasonLabel`);
  const reason = t(`${k}.quoted`, { text: data.reason });
  const next = t(`${k}.next`, { name: sender.shortName });

  const element = (
    <EmailLayout copy={copy}>
      <Heading dir={dir}>{heading}</Heading>
      <Text dir={dir}>{body}</Text>
      <QuotedNote dir={dir} label={messageLabel} note={message} />
      <QuotedNote dir={dir} label={reasonLabel} note={reason} />
      <Text dir={dir}>{next}</Text>
    </EmailLayout>
  );

  const text = [
    ...(copy.devBand ? [copy.devBand, ''] : []),
    copy.sentBy,
    '',
    heading.toUpperCase(),
    '',
    body,
    '',
    messageLabel,
    message,
    '',
    reasonLabel,
    reason,
    '',
    next,
  ];
  return { subject: copy.title, element, text };
}
