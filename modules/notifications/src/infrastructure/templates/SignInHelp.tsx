import type { SignInHelpData } from '../../domain/email.ts';
import { Button, Callout, CopyLink, EmailLayout, Heading, Text, type LayoutCopy } from './components.tsx';
import type { TemplateContext } from './render.ts';

// "How to sign in" to a workspace member an operator helps (AIV-P2-204), HTML and plain text. No artboard draws it: it
// follows WorkspaceDecision.tsx, with the operator as sender and Credalent's own logo. The subject names no one. The one
// link is the sign-in page's own address (the data's schema refuses anything more), so the email signs nobody in.

const k = 'emails.signInHelp';

export function signInHelp(data: SignInHelpData, { t, layout, sender }: TemplateContext) {
  const { dir } = layout;
  const copy: LayoutCopy = {
    ...layout,
    title: t(`${k}.subject`),
    preheader: t(`${k}.preheader`),
    sentBy: t('emails.layout.sentByOperator', { sender: sender.name }),
  };
  const heading = t(`${k}.heading`);
  const body = t(`${k}.body`, { operator: sender.name });
  const steps = [t(`${k}.signIn`), t(`${k}.password`)];
  const safe = t(`${k}.safe`);
  const button = t(`${k}.button`);

  const element = (
    <EmailLayout copy={copy}>
      <Heading dir={dir}>{heading}</Heading>
      <Text dir={dir}>{body}</Text>
      {steps.map((step) => (
        <Text key={step} dir={dir}>
          {step}
        </Text>
      ))}
      <Callout dir={dir}>{safe}</Callout>
      <Button dir={dir} accent={layout.accent} brandColor={layout.brandColor} href={data.link}>
        {button}
      </Button>
      <CopyLink dir={dir} label={layout.copyLinkLabel} href={data.link} />
    </EmailLayout>
  );

  const text = [
    ...(copy.devBand ? [copy.devBand, ''] : []),
    copy.sentBy,
    '',
    heading.toUpperCase(),
    '',
    body,
    '',
    ...steps.flatMap((step) => [step, '']),
    `${layout.noteLabel} ${safe}`,
    '',
    `${button}:`,
    data.link,
  ];
  return { subject: copy.title, element, text };
}
