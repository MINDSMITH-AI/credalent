import type { ListingModeratedData } from '../../domain/email.ts';
import { Button, CopyLink, EmailLayout, Heading, QuotedNote, Text, type LayoutCopy } from './components.tsx';
import type { TemplateContext } from './render.ts';

// The owner's "fix asked" and "listing removed" emails (AIV-P5-026, #530), HTML and plain text. No artboard draws them:
// they follow WorkspaceDecision.tsx (the operator as sender, Credalent's own logo). The subject names no person, workspace
// or job. Deviation from EReturned: no highlight, because there is nothing the owner must provide. The one button is
// "Appeal this decision" (AIV-P5-062), which opens the app behind the owner's own sign-in; the answer to an appeal has
// none, since a decision is appealed once.

const k = 'emails.listingModerated';

const KEYS = {
  fix_asked: 'fixAsked',
  removed: 'removed',
  appeal_accepted: 'appealAccepted',
  appeal_kept: 'appealKept',
} as const;

/**
 * To the job's creator, from the operator who decided: what was decided, their message and the reason; or to whoever
 * appealed, the answer and its reason.
 */
export function listingModerated(data: ListingModeratedData, { t, layout, sender }: TemplateContext) {
  const { dir } = layout;
  const key = KEYS[data.decision];
  const copy: LayoutCopy = {
    ...layout,
    title: t(`${k}.${key}.subject`),
    preheader: t(`${k}.${key}.preheader`),
    sentBy: t('emails.layout.sentByOperator', { sender: sender.name }),
  };
  const heading = t(`${k}.${key}.heading`, { job: data.jobTitle });
  const body = t(`${k}.${key}.body`, { operator: sender.name });
  const quoted = (text: string) => t(`${k}.quoted`, { text });
  const appeal = 'message' in data ? null : t(`${k}.${data.published ? 'onSite' : 'offSite'}`);
  const notes = [
    ...('message' in data ? [{ label: t(`${k}.messageLabel`), note: quoted(data.message) }] : []),
    { label: t(`${k}.reasonLabel`), note: quoted(data.reason) },
  ];
  const link = 'message' in data ? data.link : undefined;
  const button = t(`${k}.appeal`);
  const next = link ? t(`${k}.nextAppeal`, { name: sender.shortName }) : t(`${k}.next`, { name: sender.shortName });

  const element = (
    <EmailLayout copy={copy}>
      <Heading dir={dir}>{heading}</Heading>
      <Text dir={dir}>{body}</Text>
      {appeal && <Text dir={dir}>{appeal}</Text>}
      {notes.map(({ label, note }) => (
        <QuotedNote key={label} dir={dir} label={label} note={note} />
      ))}
      <Text dir={dir}>{next}</Text>
      {link && (
        <>
          <Button dir={dir} accent={layout.accent} brandColor={layout.brandColor} href={link}>
            {button}
          </Button>
          <CopyLink dir={dir} label={layout.copyLinkLabel} href={link} />
        </>
      )}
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
    ...(appeal ? [appeal, ''] : []),
    ...notes.flatMap(({ label, note }) => [label, note, '']),
    next,
    ...(link ? ['', `${button}:`, link] : []),
  ];
  return { subject: copy.title, element, text };
}
