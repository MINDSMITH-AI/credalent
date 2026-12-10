import type { RoleFamilyRequestData } from '../../domain/email.ts';
import { DetailTable, EmailLayout, Heading, QuotedNote, Text, type LayoutCopy } from './components.tsx';
import type { TemplateContext } from './render.ts';

// A website visitor's "Tell us the role you need" (AIV-P5-014), to Credalent's own team inbox, HTML and plain text. No
// artboard draws it; it follows ELayout with Credalent's logo. Replies go to the visitor (the sender's email). The
// subject is fixed: it names no person and none of the visitor's words.

export function roleFamilyRequest(data: RoleFamilyRequestData, { t, layout }: TemplateContext) {
  const { dir } = layout;
  const k = 'emails.roleFamilyRequest';
  const copy: LayoutCopy = {
    ...layout,
    title: t(`${k}.subject`),
    preheader: t(`${k}.preheader`),
    sentBy: t(`${k}.sentBy`),
  };
  const heading = t(`${k}.heading`);
  const intro = t(`${k}.intro`);
  const rows: [string, string][] = [
    [t(`${k}.role`), data.role],
    [t(`${k}.name`), data.name],
    [t(`${k}.email`), data.email],
  ];
  const noteLabel = t(`${k}.note`);

  const element = (
    <EmailLayout copy={copy}>
      <Heading dir={dir}>{heading}</Heading>
      <Text dir={dir}>{intro}</Text>
      <DetailTable dir={dir} rows={rows} />
      {data.note && <QuotedNote dir={dir} label={noteLabel} note={data.note} />}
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
    ...rows.map(([label, value]) => `${label}: ${value}`),
    ...(data.note ? ['', noteLabel, data.note] : []),
  ];
  return { subject: copy.title, element, text };
}
