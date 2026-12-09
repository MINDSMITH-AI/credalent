import type { DeletionCodeData } from '../../domain/email.ts';
import { Callout, EmailLayout, Heading, Required, requiredText, Text, type LayoutCopy } from './components.tsx';
import type { TemplateContext } from './render.ts';

// The code that confirms a "Delete my data" request (AIV-P1-408), HTML and plain text. No artboard draws it; it follows
// the other candidate emails, from the workspace that holds the data. The code is what the candidate must provide, so
// it is the highlighted run. No button and no link: the code is typed on the page that asked for it.

export function deletionCode(data: DeletionCodeData, { t, layout, sender }: TemplateContext) {
  const { dir } = layout;
  const k = 'emails.deletionCode';
  const copy: LayoutCopy = {
    ...layout,
    title: t(`${k}.subject`),
    preheader: t(`${k}.preheader`),
    sentBy: t(`${k}.sentBy`, { workspace: sender.workspace }),
  };
  const heading = t(`${k}.heading`);
  const intro = t(`${k}.intro`);
  const codeLabel = t(`${k}.codeLabel`);
  const expiry = t(`${k}.expiry`);
  const notYou = t(`${k}.notYou`);

  const element = (
    <EmailLayout copy={copy}>
      <Heading dir={dir}>{heading}</Heading>
      <Text dir={dir}>{intro}</Text>
      <Text dir={dir}>
        {codeLabel} <Required>{data.code}</Required>
      </Text>
      <Text dir={dir}>{expiry}</Text>
      <Callout dir={dir}>{notYou}</Callout>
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
    `${codeLabel} ${requiredText(data.code)}`,
    '',
    expiry,
    '',
    notYou,
  ];
  return { subject: copy.title, element, text };
}
