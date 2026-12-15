import type { ApplicationReceivedData } from '../../domain/email.ts';
import { Button, CopyLink, EmailLayout, Heading, StatusLine, Text, type LayoutCopy } from './components.tsx';
import type { TemplateContext } from './render.ts';

// The "Email: Application received" artboard (docs/01-design/artboards/EApplied.dc.html), HTML and plain text.
// Deviations, all from the ticket (AIV-P3-009):
// - the subject is "Application sent for {job}", the apply page's own words;
// - no workspace or recruiter is named, in the header, body or footer: the listing shows the employer by its public
//   descriptor only, and nobody has picked the application up yet. So there is no reply-to either;
// - the button opens My applications, not a token link, and a line says the account must use this email address.

const POINTS = ['judged', 'evidence', 'person'] as const;

export function applicationReceived(data: ApplicationReceivedData, { t, layout }: TemplateContext) {
  const { dir } = layout;
  const k = 'emails.applicationReceived';
  const copy: LayoutCopy = {
    ...layout,
    title: t(`${k}.subject`, { jobTitle: data.jobTitle }),
    preheader: t(`${k}.preheader`),
    sentBy: t(`${k}.sentBy`),
  };
  const status = t(`${k}.status`);
  const receivedAt = t(`${k}.receivedAt`, { at: data.receivedAt });
  const heading = t(`${k}.heading`, { jobTitle: data.jobTitle });
  const intro = t(`${k}.intro`, { descriptor: data.descriptor, competencies: data.competencies });
  const points = POINTS.map((point) => t(`${k}.${point}`));
  const account = t(`${k}.account`);
  const button = t(`${k}.button`);

  const element = (
    <EmailLayout copy={copy}>
      <StatusLine dir={dir} status="approved" label={status} detail={receivedAt} />
      <Heading dir={dir}>{heading}</Heading>
      <Text dir={dir}>{intro}</Text>
      <Text dir={dir}>
        <ul style={{ margin: 0, paddingInlineStart: '20px' }}>
          {points.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
      </Text>
      <Text dir={dir}>{account}</Text>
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
    `${status} ${receivedAt}`,
    '',
    heading.toUpperCase(),
    '',
    intro,
    '',
    ...points.map((point) => `- ${point}`),
    '',
    account,
    '',
    `${button}:`,
    data.link,
  ];
  return { subject: copy.title, element, text };
}
