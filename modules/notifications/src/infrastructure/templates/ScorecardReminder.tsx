import type { ScorecardReminderData } from '../../domain/email.ts';
import { Button, Callout, CopyLink, EmailLayout, Heading, StatusLine, Text, type LayoutCopy } from './components.tsx';
import type { TemplateContext } from './render.ts';

// The "Email: Scorecard reminder" artboard (docs/01-design/artboards/EScore.dc.html), HTML and plain text, at the time
// the interviewer asked for (AIV-P1-312). Deviations:
// - Credalent sends it, not a recruiter who "is waiting": the interviewer asked for it, so replies are not read;
// - "is due", not "is due today": the interview may have been held days ago;
// - the competencies are counted, not listed: the scorecard page lists them, and no candidate is named (AGENTS.md 1.2);
// - no workspace logo or "Powered by Credalent": workspace branding of emails is AIV-P2-078.

export function scorecardReminder(data: ScorecardReminderData, { t, layout }: TemplateContext) {
  const { dir } = layout;
  const k = 'emails.scorecardReminder';
  const { jobTitle, round, competencies } = data;
  const copy: LayoutCopy = {
    ...layout,
    title: t(`${k}.subject`, { round, jobTitle }),
    preheader: t(`${k}.preheader`),
    sentBy: t(`${k}.sentBy`),
  };
  const status = t(`${k}.status`);
  const detail = t(`${k}.detail`, { round });
  const heading = t(`${k}.heading`, { round });
  const body = t(`${k}.body`, { at: data.scheduledAt, jobTitle, count: competencies });
  const callout = t(`${k}.callout`);
  const button = t(`${k}.button`);

  const element = (
    <EmailLayout copy={copy}>
      <StatusLine dir={dir} status="returned" label={status} detail={detail} />
      <Heading dir={dir}>{heading}</Heading>
      <Text dir={dir}>{body}</Text>
      <Callout dir={dir}>{callout}</Callout>
      <Button dir={dir} accent={layout.accent} href={data.link}>
        {button}
      </Button>
      <CopyLink dir={dir} label={layout.copyLinkLabel} href={data.link} />
    </EmailLayout>
  );

  const text = [
    ...(layout.devBand ? [layout.devBand, ''] : []),
    copy.sentBy,
    '',
    `${status} · ${detail}`,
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
