import type { ReactNode } from 'react';
import { INTERVIEW_MINUTES, type InterviewTimePickedData, type InterviewTimesData } from '../../domain/email.ts';
import {
  Button,
  Callout,
  CopyLink,
  DetailTable,
  EmailLayout,
  Heading,
  Required,
  requiredText,
  StatusLine,
  Text,
  type LayoutCopy,
} from './components.tsx';
import type { TemplateContext } from './render.ts';

// The candidate picks the interview time (AIV-P1-312), HTML and plain text. No artboard draws either email.

/**
 * To the candidate, when a recruiter confirmed the times to offer: the interview invitation's layout (Message.dc.html)
 * with the "Choose a time" button that draft has. What the candidate must do carries the highlighter (DESIGN.md).
 */
export function interviewTimes(data: InterviewTimesData, { t, zone, layout }: TemplateContext) {
  const { dir } = layout;
  const k = 'emails.interviewTimes';
  const rowKey = 'emails.interviewInvitation';
  const copy: LayoutCopy = {
    ...layout,
    title: t(`${k}.subject`, { jobTitle: data.jobTitle }),
    preheader: t(`${k}.preheader`),
  };
  const heading = t(`${k}.heading`);
  const greeting = data.firstName ? t(`${rowKey}.greeting`, { name: data.firstName }) : t(`${rowKey}.greetingUnnamed`);
  const intro = t(`${k}.intro`, { jobTitle: data.jobTitle, count: data.times.length });
  const rows: [string, string][] = [
    [t(`${rowKey}.round`), data.roundName ?? t(`${rowKey}.roundNumber`, { n: data.round })],
    ...data.times.map((at, i): [string, string] => [
      t(`${k}.time`, { n: i + 1, count: data.times.length }),
      t(`${rowKey}.whenValue`, { at, zone }),
    ]),
    [t(`${rowKey}.length`), t(`${rowKey}.lengthValue`, { minutes: INTERVIEW_MINUTES })],
  ];
  const until = { at: data.expiresAt, zone };
  const reply = t(`${k}.reply`);
  const button = t(`${k}.button`);

  const element = (
    <EmailLayout copy={copy}>
      <Heading dir={dir}>{heading}</Heading>
      <Text dir={dir}>{greeting}</Text>
      <Text dir={dir}>{intro}</Text>
      <DetailTable dir={dir} rows={rows} />
      <Text dir={dir}>
        {t.rich(`${k}.ask`, { ...until, hl: (chunks: ReactNode) => <Required>{chunks}</Required> })}
      </Text>
      <Button dir={dir} accent={layout.accent} brandColor={layout.brandColor} href={data.link}>
        {button}
      </Button>
      <CopyLink dir={dir} label={layout.copyLinkLabel} href={data.link} />
      <Text dir={dir}>{reply}</Text>
    </EmailLayout>
  );

  const text = [
    ...(layout.devBand ? [layout.devBand, ''] : []),
    layout.sentBy,
    '',
    heading.toUpperCase(),
    '',
    greeting,
    '',
    intro,
    '',
    ...rows.map(([label, value]) => `${label}: ${value}`),
    '',
    t.markup(`${k}.ask`, { ...until, hl: requiredText }),
    '',
    `${button}:`,
    data.link,
    '',
    reply,
  ];
  return { subject: copy.title, element, text };
}

/** To the recruiter who offered the times, once the candidate chose one: the job and the time, never the candidate. */
export function interviewTimePicked(data: InterviewTimePickedData, { t, zone, layout }: TemplateContext) {
  const { dir } = layout;
  const k = 'emails.interviewTimePicked';
  const copy: LayoutCopy = {
    ...layout,
    title: t(`${k}.subject`, { jobTitle: data.jobTitle }),
    preheader: t(`${k}.preheader`),
    sentBy: t(`${k}.sentBy`),
  };
  const status = t(`${k}.status`);
  const heading = t(`${k}.heading`, { jobTitle: data.jobTitle });
  const body = t(`${k}.body`, { round: data.round, at: data.scheduledAt, zone });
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
