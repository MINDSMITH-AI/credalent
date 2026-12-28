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
// of owner that waits for the owner's 3 days, the owner's stop (to the two operators), and more places. No artboard
// draws them: they follow WorkspaceDecision.tsx (heading, paragraphs, a button). The subjects name no person and no
// workspace. Only the owner's "stop it before" is highlighted: it is the one thing a recipient must do.

const k = {
  owner: 'emails.ownerChange',
  stopped: 'emails.ownerChangeStopped',
  places: 'emails.placesGiven',
} as const;

type Letter = { heading: string; paragraphs: string[]; applyAt?: Date; button: string; link: string };

function letter({ t, layout }: TemplateContext, key: (typeof k)[keyof typeof k], content: Letter) {
  const { heading, paragraphs, applyAt, button, link } = content;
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
      {applyAt && (
        <Callout dir={dir}>
          {t.rich(`${k.owner}.stop`, { applyAt, hl: (chunks: ReactNode) => <Required>{chunks}</Required> })}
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
    ...(applyAt ? ['', `${layout.noteLabel} ${t.markup(`${k.owner}.stop`, { applyAt, hl: requiredText })}`] : []),
    '',
    `${button}:`,
    link,
  ];
  return { subject: copy.title, element, text };
}

/** To the owner two operators agreed to replace: who would become the owner, and the day until which they can stop it. */
export function ownerChange({ person, applyAt, link }: OwnerChangeData, context: TemplateContext) {
  const { t, sender } = context;
  return letter(context, k.owner, {
    heading: t(`${k.owner}.heading`, { workspace: sender.workspace }),
    paragraphs: [t(`${k.owner}.body`, { workspace: sender.workspace, person, applyAt }), t(`${k.owner}.keeps`)],
    applyAt,
    button: t(`${k.owner}.button`),
    link,
  });
}

/** To each of the two operators: the owner stopped the change they asked for and agreed to. Names the workspace only. */
export function ownerChangeStopped({ link }: OwnerChangeStoppedData, context: TemplateContext) {
  const { t, sender } = context;
  return letter(context, k.stopped, {
    heading: t(`${k.stopped}.heading`, { workspace: sender.workspace }),
    paragraphs: [t(`${k.stopped}.body`)],
    button: t(`${k.stopped}.button`),
    link,
  });
}

/** To the company's owner: an operator gave the workspace more places. The numbers only, never a price. */
export function placesGiven({ from, to, link }: PlacesGivenData, context: TemplateContext) {
  const { t, sender } = context;
  return letter(context, k.places, {
    heading: t(`${k.places}.heading`, { workspace: sender.workspace, places: to }),
    paragraphs: [t(`${k.places}.body`, { from, to })],
    button: t(`${k.places}.button`),
    link,
  });
}
