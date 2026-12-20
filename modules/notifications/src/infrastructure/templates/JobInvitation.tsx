import type { ReactNode } from 'react';
import type { JobInvitationData } from '../../domain/email.ts';
import {
  Button,
  CopyLink,
  EmailLayout,
  Heading,
  paragraphs,
  Required,
  requiredText,
  Text,
  type LayoutCopy,
} from './components.tsx';
import type { TemplateContext } from './render.ts';

// An invitation to another job (AIV-P2-023), HTML and plain text. No artboard draws it; it follows the recruiter's own
// message email, with a button to the accept page. The message carries its own greeting, so none is added.

export function jobInvitation(data: JobInvitationData, { t, zone, layout, sender }: TemplateContext) {
  const { dir } = layout;
  const k = 'emails.jobInvitation';
  const copy: LayoutCopy = {
    ...layout,
    title: t(`${k}.subject`, { workspace: sender.workspace, jobTitle: data.jobTitle }),
    preheader: t(`${k}.preheader`),
  };
  const heading = t(`${k}.heading`, { jobTitle: data.jobTitle });
  const body = paragraphs(data.message);
  const until = { at: data.expiresAt, zone };
  const button = t(`${k}.button`);

  const element = (
    <EmailLayout copy={copy}>
      <Heading dir={dir}>{heading}</Heading>
      {body.map((p) => (
        <Text key={p} dir={dir}>
          {p}
        </Text>
      ))}
      <Text dir={dir}>
        {t.rich(`${k}.ask`, { ...until, hl: (chunks: ReactNode) => <Required>{chunks}</Required> })}
      </Text>
      <Button dir={dir} accent={layout.accent} brandColor={layout.brandColor} href={data.link}>
        {button}
      </Button>
      <CopyLink dir={dir} label={layout.copyLinkLabel} href={data.link} />
    </EmailLayout>
  );

  const text = [
    ...(layout.devBand ? [layout.devBand, ''] : []),
    layout.sentBy,
    '',
    heading.toUpperCase(),
    '',
    ...body.flatMap((p) => [p, '']),
    t.markup(`${k}.ask`, { ...until, hl: requiredText }),
    '',
    `${button}:`,
    data.link,
  ];
  return { subject: copy.title, element, text };
}
