import type { ReactNode } from 'react';
import type { OperatorInvitationData, OperatorRoleChangedData } from '../../domain/email.ts';
import {
  Button,
  Callout,
  CopyLink,
  EmailLayout,
  Heading,
  Required,
  requiredText,
  Text,
  type LayoutCopy,
} from './components.tsx';
import type { TemplateContext } from './render.ts';

// The operator team's two emails (AIV-P2-202, AIV-P2-203), HTML and plain text: an invitation to the team, and "your
// role changed". No artboard draws them: the invitation follows EInvite (docs/01-design/artboards) and both follow
// WorkspaceDecision.tsx, with the operator as sender and Credalent's own logo. The subjects name no person. Deviations
// from EInvite: no "You can / You cannot" lists (the role's one line says what it does; the console's Roles page has the
// table), a line on two-step sign-in, and the last day when the access has one.

const k = { invitation: 'emails.operatorInvitation', changed: 'emails.operatorRoleChanged' } as const;

function layoutOf({ t, layout, sender }: TemplateContext, key: (typeof k)[keyof typeof k], preheader: string) {
  const copy: LayoutCopy = {
    ...layout,
    title: t(`${key}.subject`),
    preheader,
    sentBy: t('emails.layout.sentByOperator', { sender: sender.name }),
  };
  return copy;
}

const lines = (copy: LayoutCopy, body: string[]) => [
  ...(copy.devBand ? [copy.devBand, ''] : []),
  copy.sentBy,
  '',
  ...body,
];

/** To the invited person, from the operator who invited them: the role, the 7 days, and the link to accept. */
export function operatorInvitation(data: OperatorInvitationData, context: TemplateContext) {
  const { t, layout, sender } = context;
  const { dir } = layout;
  const copy = layoutOf(context, k.invitation, t(`${k.invitation}.preheader`, { expiresAt: data.expiresAt }));
  const heading = t(`${k.invitation}.heading`, { inviter: sender.name });
  const intro = { role: t(`ops.team.roles.${data.role}.name`), does: t(`ops.team.roles.${data.role}.does`) };
  const signIn = t(`${k.invitation}.signIn`);
  const lastDay = data.lastDay && t(`${k.invitation}.lastDay`, { lastDay: data.lastDay });
  const button = t(`${k.invitation}.button`);

  const element = (
    <EmailLayout copy={copy}>
      <Heading dir={dir}>{heading}</Heading>
      <Text dir={dir}>
        {t.rich(`${k.invitation}.intro`, { ...intro, b: (chunks: ReactNode) => <strong>{chunks}</strong> })}
      </Text>
      <Text dir={dir}>{signIn}</Text>
      {lastDay && <Text dir={dir}>{lastDay}</Text>}
      <Callout dir={dir}>
        {t.rich(`${k.invitation}.expires`, {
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

  const text = lines(copy, [
    heading.toUpperCase(),
    '',
    t.markup(`${k.invitation}.intro`, { ...intro, b: (chunks) => chunks }),
    '',
    signIn,
    ...(lastDay ? ['', lastDay] : []),
    '',
    `${layout.noteLabel} ${t.markup(`${k.invitation}.expires`, { expiresAt: data.expiresAt, hl: requiredText })}`,
    '',
    `${button}:`,
    data.link,
  ]);
  return { subject: copy.title, element, text };
}

/** To the person whose role changed, from the operator who changed it: the old and the new role. */
export function operatorRoleChanged(data: OperatorRoleChangedData, context: TemplateContext) {
  const { t, layout, sender } = context;
  const { dir } = layout;
  const copy = layoutOf(context, k.changed, t(`${k.changed}.preheader`));
  const heading = t(`${k.changed}.heading`);
  const body = t(`${k.changed}.body`, {
    operator: sender.name,
    from: t(`ops.team.roles.${data.from}.name`),
    to: t(`ops.team.roles.${data.to}.name`),
  });
  const does = t(`${k.changed}.does`, {
    to: t(`ops.team.roles.${data.to}.name`),
    does: t(`ops.team.roles.${data.to}.does`),
  });
  const button = t(`${k.changed}.button`);

  const element = (
    <EmailLayout copy={copy}>
      <Heading dir={dir}>{heading}</Heading>
      <Text dir={dir}>{body}</Text>
      <Text dir={dir}>{does}</Text>
      <Button dir={dir} accent={layout.accent} brandColor={layout.brandColor} href={data.link}>
        {button}
      </Button>
      <CopyLink dir={dir} label={layout.copyLinkLabel} href={data.link} />
    </EmailLayout>
  );

  const text = lines(copy, [heading.toUpperCase(), '', body, '', does, '', `${button}:`, data.link]);
  return { subject: copy.title, element, text };
}
