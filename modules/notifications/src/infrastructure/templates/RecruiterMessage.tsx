import type { RecruiterMessageData } from '../../domain/email.ts';
import { Button, EmailLayout, Heading, paragraphs, Text, type LayoutCopy } from './components.tsx';
import type { TemplateContext } from './render.ts';

// A recruiter's own message to the candidates they selected (AIV-P2-074), HTML and plain text: the "Email: Message from
// the recruiter" artboard (docs/01-design/artboards/EMessage.dc.html) in the shared email layout. Deviations:
// - the heading is the recruiter's subject without its ": <job>" ending ("Interview dates have moved"), as the ticket
//   says, not a second line the recruiter writes;
// - "Dear Sara," opens the body, as the Message artboard's preview draws it; the artboard's email has no greeting;
// - no highlighted note: the page has one message field, and Credalent cannot tell whether a recruiter's free text asks
//   the candidate for anything, so nothing in it is highlighted (DESIGN.md); a note is part of the message;
// - "Reply to Layla" opens a reply to the recruiter's work address (`mailto:`), which the email's reply-to already
//   carries: no page takes replies, and the link holds no candidate data;
// - the preheader names the sender and the job, never a line of the message, which may hold the person's name.

export function recruiterMessage(data: RecruiterMessageData, { t, layout, sender }: TemplateContext) {
  const { dir } = layout;
  const k = 'emails.recruiterMessage';
  const copy: LayoutCopy = {
    ...layout,
    title: data.subject,
    preheader: t(`${k}.preheader`, { sender: sender.name, jobTitle: data.jobTitle }),
  };
  const ending = `: ${data.jobTitle}`;
  const heading = data.subject.endsWith(ending) ? data.subject.slice(0, -ending.length) : data.subject;
  const greeting = data.firstName ? t(`${k}.greeting`, { name: data.firstName }) : t(`${k}.greetingUnnamed`);
  const intro = t(`${k}.intro`, { sender: sender.name, workspace: sender.workspace, jobTitle: data.jobTitle });
  const body = paragraphs(data.body);
  const reply = sender.email && { label: t(`${k}.reply`, { name: sender.shortName }), href: `mailto:${sender.email}` };

  const element = (
    <EmailLayout copy={copy}>
      <Heading dir={dir}>{heading}</Heading>
      <Text dir={dir}>{greeting}</Text>
      <Text dir={dir}>{intro}</Text>
      {body.map((p) => (
        <Text key={p} dir={dir}>
          {p}
        </Text>
      ))}
      {reply && (
        <Button dir={dir} accent={layout.accent} brandColor={layout.brandColor} href={reply.href}>
          {reply.label}
        </Button>
      )}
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
    ...body.flatMap((p) => [p, '']),
    ...(reply ? [`${reply.label}: ${reply.href}`] : []),
  ];
  return { subject: copy.title, element, text };
}
