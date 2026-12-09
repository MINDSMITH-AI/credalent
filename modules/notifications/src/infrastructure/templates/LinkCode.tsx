import type { LinkCodeData } from '../../domain/email.ts';
import { EmailLayout, Heading, Required, requiredText, Text, type LayoutCopy } from './components.tsx';
import type { TemplateContext } from './render.ts';

// The code that adds an answered evidence request to a Credalent account whose email is not this one (AIV-P1-409), HTML
// and plain text. No artboard draws it; it follows EApplied's Credalent-own layout. Deviations: no button or link (the
// code is typed on the page that asked for it, so a forwarded email opens nothing), and no workspace or job is named, so
// the email tells whoever reads it nothing about the application. The subject carries no code and no link.

export function linkCode(data: LinkCodeData, { t, layout }: TemplateContext) {
  const { dir } = layout;
  const k = 'emails.linkCode';
  const copy: LayoutCopy = {
    ...layout,
    title: t(`${k}.subject`),
    preheader: t(`${k}.preheader`),
    sentBy: t(`${k}.sentBy`),
  };
  const heading = t(`${k}.heading`);
  const intro = t(`${k}.intro`);
  const expiry = t(`${k}.expiry`);
  const ignore = t(`${k}.ignore`);

  const element = (
    <EmailLayout copy={copy}>
      <Heading dir={dir}>{heading}</Heading>
      <Text dir={dir}>{intro}</Text>
      <Heading dir={dir}>
        <Required>{data.code}</Required>
      </Heading>
      <Text dir={dir}>{expiry}</Text>
      <Text dir={dir}>{ignore}</Text>
    </EmailLayout>
  );

  const text = [
    ...(layout.devBand ? [layout.devBand, ''] : []),
    copy.sentBy,
    '',
    heading.toUpperCase(),
    '',
    intro,
    '',
    requiredText(data.code),
    '',
    expiry,
    '',
    ignore,
  ];
  return { subject: copy.title, element, text };
}
