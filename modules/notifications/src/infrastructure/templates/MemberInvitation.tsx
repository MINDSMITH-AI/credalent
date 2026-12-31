import type { ReactNode } from 'react';
import type { MemberInvitationData } from '../../domain/email.ts';
import {
  Button,
  Callout,
  CopyLink,
  EmailLayout,
  Heading,
  QuotedNote,
  Required,
  requiredText,
  Text,
  type LayoutCopy,
} from './components.tsx';
import type { TemplateContext } from './render.ts';

// The "Email: workspace invitation" artboard (docs/01-design/artboards/EInvite.dc.html) and its four role variants
// (ERoles.dc.html), HTML and plain text: only the role, its jobs and what it can and cannot see change.
// Deviation from ERoles: the recruiter "cannot" line names the admin-only actions; the artboard predates ADR-014.
// Deviation from EInvite (AIV-P2-209): the inviter's own words, when they wrote any, are quoted under the intro as the
// join page shows them (R-Join); the artboard draws none. Plain text, never highlighted and never in the subject.
// Deviation from EInvite and ERoles (AIV-P1-778): the hiring owner "can" line leaves out "and record the hiring
// decision", which both still draw: `decision.record` is refused to that role.

export function memberInvitation(data: MemberInvitationData, { t, layout, sender }: TemplateContext) {
  const dir = layout.dir;
  const workspace = sender.workspace;
  const copy: LayoutCopy = {
    ...layout,
    title: t('emails.memberInvitation.subject', { workspace }),
    preheader: t('emails.memberInvitation.preheader', { expiresAt: data.expiresAt }),
  };
  // A sender with no name of their own goes by the workspace's: never "X invited you to X" (AIV-P1-786).
  const own = sender.name.trim().toLowerCase() === workspace.trim().toLowerCase() ? 'yes' : 'no';
  const heading = t('emails.memberInvitation.heading', { inviter: sender.name, workspace, own });
  const intro = {
    own,
    inviter: sender.name,
    workspace,
    role: t(`members.roles.${data.role}`),
    scoped: data.scope ? 'yes' : 'no',
    scope: data.scope ?? '',
  };
  const can = t(`emails.memberInvitation.can.${data.role}`, { scope: data.scope ?? '' });
  const cannot = t(`emails.memberInvitation.cannot.${data.role}`);
  const youCan = t('emails.memberInvitation.youCan');
  const youCannot = t('emails.memberInvitation.youCannot');
  const button = t('emails.memberInvitation.button');
  const wordsFrom = t('emails.memberInvitation.wordsFrom', { inviter: sender.name });
  const words = data.words && t('emails.memberInvitation.quoted', { words: data.words });

  const element = (
    <EmailLayout copy={copy}>
      <Heading dir={dir}>{heading}</Heading>
      <Text dir={dir}>
        {t.rich('emails.memberInvitation.intro', { ...intro, b: (chunks: ReactNode) => <strong>{chunks}</strong> })}
      </Text>
      {words && <QuotedNote dir={dir} label={wordsFrom} note={words} />}
      <Text dir={dir}>
        <strong>{youCan}</strong> {can}
      </Text>
      <Text dir={dir}>
        <strong>{youCannot}</strong> {cannot}
      </Text>
      <Callout dir={dir}>
        {t.rich('emails.memberInvitation.expires', {
          expiresAt: data.expiresAt,
          hl: (chunks: ReactNode) => <Required>{chunks}</Required>,
        })}
      </Callout>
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
    t.markup('emails.memberInvitation.intro', { ...intro, b: (chunks) => chunks }),
    '',
    ...(words ? [wordsFrom, words, ''] : []),
    `${youCan} ${can}`,
    '',
    `${youCannot} ${cannot}`,
    '',
    `${layout.noteLabel} ${t.markup('emails.memberInvitation.expires', { expiresAt: data.expiresAt, hl: requiredText })}`,
    '',
    `${button}:`,
    data.link,
  ];

  return { subject: copy.title, element, text };
}
