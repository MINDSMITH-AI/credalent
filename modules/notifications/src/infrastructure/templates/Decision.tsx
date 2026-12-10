import type { DecisionAdvanceData, DecisionNotAdvancedData } from '../../domain/email.ts';
import { EmailLayout, Heading, paragraphs, StatusLine, Text, type LayoutCopy } from './components.tsx';
import type { TemplateContext } from './render.ts';

// The decision emails a recruiter reviews and sends after recording the decisions (AIV-P2-073), HTML and plain text:
// "Through to the next round" (docs/01-design/artboards/EForward.dc.html) and "Not taken forward" (EClosed.dc.html) in
// the shared email layout. They say the decision and the next step only. Deviations:
// - the intro is the recruiter's own opening paragraph from the preview, after "Dear Sara," (the Message artboard's
//   preview), not the artboards' fixed "Layla Haddad at Gulf Talent Partners has good news …" line;
// - "the hiring team", never "the hiring owner": a job may have no hiring owner;
// - EForward's Round, With and Length table, its "Round 2 is a conversation about your own work …" line and its "See
//   what to prepare" button are left out: nothing about the round is booked yet, and the email names no evidence. Its
//   "Reply to Layla to arrange a time" link reads as a line: the recruiter arranges the interview, and replies already go
//   to them; nothing is asked of the candidate, so nothing is highlighted (DESIGN.md);
// - EClosed's list of competencies that fell short and its "See the full feedback" button are feedback (AIV-P4-019,
//   #183), and its "Jobs that fit your evidence" link has no page: all left out. Its preheader drops "and what it rested
//   on" with them.

function decisionEmail(
  k: 'emails.decisionAdvance' | 'emails.decisionNotAdvanced',
  data: DecisionNotAdvancedData,
  round: string | null,
  { t, layout, sender }: TemplateContext,
) {
  const { dir } = layout;
  const copy: LayoutCopy = { ...layout, title: data.subject, preheader: t(`${k}.preheader`) };
  const status = round ? t('emails.decisionAdvance.status', { round }) : t('emails.decisionNotAdvanced.status');
  const heading = round ? t('emails.decisionAdvance.heading', { round }) : t('emails.decisionNotAdvanced.heading');
  const greeting = data.firstName
    ? t('emails.decisionAdvance.greeting', { name: data.firstName })
    : t('emails.decisionAdvance.greetingUnnamed');
  const next = t(`${k}.next`, { sender: sender.shortName });

  const element = (
    <EmailLayout copy={copy}>
      <StatusLine dir={dir} status={round ? 'approved' : 'info'} label={status} detail={data.jobTitle} />
      <Heading dir={dir}>{heading}</Heading>
      <Text dir={dir}>{greeting}</Text>
      {paragraphs(data.opening).map((p) => (
        <Text key={p} dir={dir}>
          {p}
        </Text>
      ))}
      <Text dir={dir}>{next}</Text>
    </EmailLayout>
  );

  const text = [
    ...(layout.devBand ? [layout.devBand, ''] : []),
    layout.sentBy,
    '',
    `${status} · ${data.jobTitle}`,
    '',
    heading.toUpperCase(),
    '',
    greeting,
    '',
    ...paragraphs(data.opening).flatMap((p) => [p, '']),
    next,
  ];
  return { subject: copy.title, element, text };
}

export const decisionAdvance = (data: DecisionAdvanceData, context: TemplateContext) =>
  decisionEmail('emails.decisionAdvance', data, data.round, context);

export const decisionNotAdvanced = (data: DecisionNotAdvancedData, context: TemplateContext) =>
  decisionEmail('emails.decisionNotAdvanced', data, null, context);
