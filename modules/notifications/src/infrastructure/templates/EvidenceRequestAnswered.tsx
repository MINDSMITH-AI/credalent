import type { EvidenceRequestAnsweredData } from '../../domain/email.ts';
import { Button, Callout, CopyLink, EmailLayout, Heading, StatusLine, Text, type LayoutCopy } from './components.tsx';
import type { TemplateContext } from './render.ts';

// To the member who sent an evidence request, when the candidate sent their answers (AIV-P2-163). No artboard draws it:
// it follows `interview-time-picked` (EApproved: a status line, the heading, one paragraph, a note and the button), from
// Credalent. The job only: the candidate's name, answers and files stay on the profile behind sign-in (AGENTS.md 1.2).
// Nothing is required of the recruiter, so nothing is highlighted (DESIGN.md).

export function evidenceRequestAnswered(data: EvidenceRequestAnsweredData, { t, layout }: TemplateContext) {
  const { dir } = layout;
  const k = 'emails.evidenceRequestAnswered';
  const copy: LayoutCopy = {
    ...layout,
    title: t(`${k}.subject`),
    preheader: t(`${k}.preheader`),
    sentBy: t(`${k}.sentBy`),
  };
  const status = t(`${k}.status`);
  const heading = t(`${k}.heading`, { jobTitle: data.jobTitle });
  const body = t(`${k}.body`, { jobTitle: data.jobTitle });
  const callout = t(`${k}.callout`);
  const button = t(`${k}.button`);

  const element = (
    <EmailLayout copy={copy}>
      <StatusLine dir={dir} status="approved" label={status} detail={data.jobTitle} />
      <Heading dir={dir}>{heading}</Heading>
      <Text dir={dir}>{body}</Text>
      <Callout dir={dir}>{callout}</Callout>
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
    `${status} · ${data.jobTitle}`,
    '',
    heading.toUpperCase(),
    '',
    body,
    '',
    `${layout.noteLabel} ${callout}`,
    '',
    `${button}:`,
    data.link,
  ];
  return { subject: copy.title, element, text };
}
