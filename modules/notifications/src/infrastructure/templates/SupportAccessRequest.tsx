import type { SupportAccessRequestData } from '../../domain/email.ts';
import { Button, CopyLink, EmailLayout, Heading, QuotedNote, Text, type LayoutCopy } from './components.tsx';
import type { TemplateContext } from './render.ts';

// To a workspace admin, when a Credalent operator asks for support access (AIV-P5-060, ADR-030). No artboard draws it:
// it follows `workspace-rejected` (heading, a paragraph, the quoted reason) with the button to the page that answers.
// The workspace's name and the operator's reason are in the body, never in the subject; no candidate data (AGENTS.md 1.2).

export function supportAccessRequest(data: SupportAccessRequestData, { t, layout, sender }: TemplateContext) {
  const { dir } = layout;
  const k = 'emails.supportAccessRequest';
  const copy: LayoutCopy = {
    ...layout,
    title: t(`${k}.subject`),
    preheader: t(`${k}.preheader`),
    sentBy: t(`${k}.sentBy`),
  };
  const heading = t(`${k}.heading`, { workspace: sender.workspace });
  const body = t(`${k}.body`);
  const reasonLabel = t(`${k}.reasonLabel`);
  const reason = t(`${k}.quoted`, { reason: data.reason });
  const button = t(`${k}.button`);

  const element = (
    <EmailLayout copy={copy}>
      <Heading dir={dir}>{heading}</Heading>
      <Text dir={dir}>{body}</Text>
      <QuotedNote dir={dir} label={reasonLabel} note={reason} />
      <Button dir={dir} accent={layout.accent} brandColor={layout.brandColor} href={data.link}>
        {button}
      </Button>
      <CopyLink dir={dir} label={layout.copyLinkLabel} href={data.link} />
    </EmailLayout>
  );

  const text = [
    ...(layout.devBand ? [layout.devBand, ''] : []),
    copy.sentBy,
    '',
    heading.toUpperCase(),
    '',
    body,
    '',
    reasonLabel,
    reason,
    '',
    `${button}:`,
    data.link,
  ];
  return { subject: copy.title, element, text };
}
