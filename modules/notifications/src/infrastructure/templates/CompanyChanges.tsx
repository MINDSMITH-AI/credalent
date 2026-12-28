import type { ReactNode } from 'react';
import type { OwnerChangeData, OwnerChangeStoppedData, PlacesGivenData } from '../../domain/email.ts';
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

// What Credalent's operators change for a company (AIV-P2-205, ADR-029 points 6 and 10), HTML and plain text: a change
// of owner (waiting for the owner's 3 days, then made), the owner's stop, to the two operators, and more places. No
// artboard draws them: they follow WorkspaceDecision.tsx (heading, paragraphs, a button). The subjects name no person
// and no workspace. Only the owner's "stop it before" is highlighted: it is the one thing a recipient must do.

type Letter = {
  heading: string;
  paragraphs: string[];
  note?: { key: string; values: { applyAt: Date } };
  button: string;
};

function letter(
  { t, layout }: TemplateContext,
  key: string,
  link: string,
  { heading, paragraphs, note, button }: Letter,
) {
  const { dir } = layout;
  const copy: LayoutCopy = {
    ...layout,
    title: t(`${key}.subject`),
    preheader: t(`${key}.preheader`),
    sentBy: t('emails.companyChange.sentBy'),
  };
  const element = (
    <EmailLayout copy={copy}>
      <Heading dir={dir}>{heading}</Heading>
      {paragraphs.map((paragraph) => (
        <Text key={paragraph} dir={dir}>
          {paragraph}
        </Text>
      ))}
      {note && (
        <Callout dir={dir}>
          {t.rich(note.key, { ...note.values, hl: (chunks: ReactNode) => <Required>{chunks}</Required> })}
        </Callout>
      )}
      <Button dir={dir} accent={layout.accent} brandColor={layout.brandColor} href={link}>
        {button}
      </Button>
      <CopyLink dir={dir} label={layout.copyLinkLabel} href={link} />
    </EmailLayout>
  );
  const text = [
    ...(copy.devBand ? [copy.devBand, ''] : []),
    copy.sentBy,
    '',
    heading.toUpperCase(),
    ...paragraphs.flatMap((paragraph) => ['', paragraph]),
    ...(note ? ['', `${layout.noteLabel} ${t.markup(note.key, { ...note.values, hl: requiredText })}`] : []),
    '',
    `${button}:`,
    link,
  ];
  return { subject: copy.title, element, text };
}

/**
 * To the owner two operators agreed to replace, with the day until which they can stop it (`waiting`); then, once it
 * was made, to the new owner (`owner`) and the old one (`admin`). `person` is the other of the two, by name.
 */
export function ownerChange(data: OwnerChangeData, context: TemplateContext) {
  const { t, sender } = context;
  const k = `emails.ownerChange.${data.kind}`;
  const values = { workspace: sender.workspace, person: data.person ?? '' };
  const paragraphs =
    data.kind === 'waiting'
      ? [t(`${k}.body`, { ...values, applyAt: data.applyAt }), t(`${k}.keeps`)]
      : [t(`${k}.body`, values), ...(data.kind === 'owner' && data.person ? [t(`${k}.previous`, values)] : [])];
  return letter(context, k, data.link, {
    heading: t(`${k}.heading`, values),
    paragraphs,
    ...(data.kind === 'waiting' && { note: { key: `${k}.stop`, values: { applyAt: data.applyAt } } }),
    button: t(`${k}.button`),
  });
}

/** To each of the two operators: the owner stopped the change they asked for and agreed to. Names the workspace only. */
export function ownerChangeStopped(data: OwnerChangeStoppedData, context: TemplateContext) {
  const k = 'emails.ownerChangeStopped';
  const { t, sender } = context;
  return letter(context, k, data.link, {
    heading: t(`${k}.heading`, { workspace: sender.workspace }),
    paragraphs: [t(`${k}.body`)],
    button: t(`${k}.button`),
  });
}

/** To the company's owner: an operator gave the workspace more places. The numbers only, never a price. */
export function placesGiven(data: PlacesGivenData, context: TemplateContext) {
  const k = 'emails.placesGiven';
  const { t, sender } = context;
  return letter(context, k, data.link, {
    heading: t(`${k}.heading`, { workspace: sender.workspace, places: data.to }),
    paragraphs: [t(`${k}.body`, { from: data.from, to: data.to })],
    button: t(`${k}.button`),
  });
}
