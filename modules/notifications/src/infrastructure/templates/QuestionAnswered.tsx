import type { QuestionAnsweredData } from '../../domain/email.ts';
import { Button, CopyLink, EmailLayout, Heading, Text, type LayoutCopy } from './components.tsx';
import type { TemplateContext } from './render.ts';

// "Your question has an answer" (AIV-P2-194), HTML and plain text. No artboard draws it; it follows the other
// Credalent-own emails. Deviations: a fixed subject, one button and no question or answer text (ADR-028 point 6), and no
// "delete my data" link, because no workspace is involved.

export function questionAnswered(data: QuestionAnsweredData, { t, layout }: TemplateContext) {
  const { dir } = layout;
  const k = 'emails.questionAnswered';
  const copy: LayoutCopy = {
    ...layout,
    title: t(`${k}.subject`),
    preheader: t(`${k}.preheader`),
    sentBy: t(`${k}.sentBy`),
  };
  const heading = t(`${k}.heading`);
  const body = t(`${k}.body`);
  const button = t(`${k}.button`);

  const element = (
    <EmailLayout copy={copy}>
      <Heading dir={dir}>{heading}</Heading>
      <Text dir={dir}>{body}</Text>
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
    `${button}:`,
    data.link,
  ];
  return { subject: copy.title, element, text };
}
