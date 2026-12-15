import type { ReactNode } from 'react';
import type { PackReminderData, PackSharedData } from '../../domain/email.ts';
import {
  Button,
  Callout,
  CopyLink,
  EmailLayout,
  Heading,
  paragraphs,
  Required,
  requiredText,
  StatusLine,
  Text,
  type LayoutCopy,
} from './components.tsx';
import type { TemplateContext } from './render.ts';

// The "Email: Shortlist ready for a decision" artboard (docs/01-design/artboards/EPack.dc.html), HTML and plain text, to
// the client a recruiter shared a decision pack with (AIV-P2-013), as the agency's branded invitation (AIV-P1-551).
// Deviations: the artboard's example from the leading candidate's evidence ("412 of 460 commits") is left out, so no
// candidate's evidence leaves in an email; the link's expiry is added, highlighted as what the recipient must act before
// (DESIGN.md); the footer's reason names a shared shortlist, not workspace membership (the client has no account).
// AIV-P1-551, from the owner-approved agency invitation (15 Dec 2026), which no artboard draws yet: the role title is the
// header's heading (in the agency's colour band when it has one) in place of the artboard's body heading; a greeting by
// the recipient's name; the recruiter's own note in place of the standard introduction when they wrote one that names
// nobody on the job (the web app decides; otherwise the standard one), then the count of candidates; a line asking the
// recipient to keep the email and its link to themselves; the recruiter's signature with the agency's name. The button
// reads "Review the shortlist". The subject and every line still carry the job and counts only (AGENTS.md 1.2, 1.9).

export function packShared(data: PackSharedData, { t, layout, sender }: TemplateContext) {
  const { dir } = layout;
  const k = 'emails.packShared';
  const copy: LayoutCopy = {
    ...layout,
    title: t(`${k}.subject`, { jobTitle: data.jobTitle }),
    preheader: t(`${k}.preheader`, { count: data.count }),
    headline: data.jobTitle,
  };
  const status = t(`${k}.status`);
  const detail = t(`${k}.detail`);
  const greeting = data.recipientName ? t(`${k}.greeting`, { name: data.recipientName }) : t(`${k}.greetingNoName`);
  const intro = data.note
    ? [...paragraphs(data.note), t(`${k}.count`, { count: data.count, jobTitle: data.jobTitle })]
    : [
        t(`${k}.intro`, {
          sender: sender.name,
          workspace: sender.workspace,
          count: data.count,
          jobTitle: data.jobTitle,
        }),
      ];
  const body = t(`${k}.body`, { competencies: data.competencies });
  const confidential = t(`${k}.confidential`);
  const callout = t(`${k}.callout`);
  const button = t(`${k}.button`);
  const signature = [t(`${k}.signOff`), sender.name, sender.workspace];

  const element = (
    <EmailLayout copy={copy}>
      <StatusLine dir={dir} status="returned" label={status} detail={detail} />
      <Text dir={dir}>{greeting}</Text>
      {intro.map((line, i) => (
        <Text key={i} dir={dir}>
          {line}
        </Text>
      ))}
      <Text dir={dir}>{body}</Text>
      <Callout dir={dir}>{callout}</Callout>
      <Button dir={dir} accent={layout.accent} brandColor={layout.brandColor} href={data.link}>
        {button}
      </Button>
      <CopyLink dir={dir} label={layout.copyLinkLabel} href={data.link} />
      <Text dir={dir}>
        {t.rich(`${k}.expires`, {
          expiresAt: data.expiresAt,
          hl: (chunks: ReactNode) => <Required>{chunks}</Required>,
        })}{' '}
        {confidential}
      </Text>
      <Text dir={dir}>
        {signature[0]}
        <br />
        <strong>{signature[1]}</strong>
        <br />
        {signature[2]}
      </Text>
    </EmailLayout>
  );

  const text = [
    ...(layout.devBand ? [layout.devBand, ''] : []),
    layout.sentBy,
    '',
    data.jobTitle.toUpperCase(),
    '',
    `${status} · ${detail}`,
    '',
    greeting,
    '',
    ...intro.flatMap((line) => [line, '']),
    body,
    '',
    `${layout.noteLabel} ${callout}`,
    '',
    `${button}:`,
    data.link,
    '',
    `${t.markup(`${k}.expires`, { expiresAt: data.expiresAt, hl: requiredText })} ${confidential}`,
    '',
    ...signature,
  ];
  return { subject: copy.title, element, text };
}

/** An answer-by day as a date to format: noon UTC, so every time zone within ±11 hours reads the same calendar day. */
const calendarDay = (isoDate: string) => new Date(`${isoDate}T12:00:00Z`);

// AIV-P1-268: the one automatic reminder of a shortlist with no answer by its date. No artboard draws it; it follows
// ELayout and EPack (the shortlist email above), with the highlighter on what the client must do: answer by the date.
// It names the job and the workspace, never a candidate (AGENTS.md 1.2).
export function packReminder(data: PackReminderData, { t, layout, sender }: TemplateContext) {
  const { dir } = layout;
  const k = 'emails.packReminder';
  const answerBy = calendarDay(data.answerBy);
  const copy: LayoutCopy = {
    ...layout,
    title: t(`${k}.subject`, { jobTitle: data.jobTitle }),
    preheader: t(`${k}.preheader`, { workspace: sender.workspace }),
  };
  const status = t(`${k}.status`);
  const detail = t('emails.packShared.detail');
  const heading = t(`${k}.heading`);
  const intro = t(`${k}.intro`, { sender: sender.name, workspace: sender.workspace, jobTitle: data.jobTitle });
  const callout = t('emails.packShared.callout');
  const button = t('emails.packShared.button');

  const element = (
    <EmailLayout copy={copy}>
      <StatusLine dir={dir} status="returned" label={status} detail={detail} />
      <Heading dir={dir}>{heading}</Heading>
      <Text dir={dir}>{intro}</Text>
      <Text dir={dir}>
        {t.rich(`${k}.answer`, { answerBy, hl: (chunks: ReactNode) => <Required>{chunks}</Required> })}
      </Text>
      <Callout dir={dir}>{callout}</Callout>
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
    `${status} · ${detail}`,
    '',
    heading.toUpperCase(),
    '',
    intro,
    '',
    t.markup(`${k}.answer`, { answerBy, hl: requiredText }),
    '',
    `${layout.noteLabel} ${callout}`,
    '',
    `${button}:`,
    data.link,
  ];
  return { subject: copy.title, element, text };
}
