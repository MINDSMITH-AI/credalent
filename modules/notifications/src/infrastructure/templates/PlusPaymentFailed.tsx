import type { PlusPaymentFailedData } from '../../domain/email.ts';
import { Button, CopyLink, EmailLayout, Heading, Text, type LayoutCopy } from './components.tsx';
import type { TemplateContext } from './render.ts';

// "Your Plus payment did not go through" (AIV-P4-005, the EFailed artboard), HTML and plain text. Deviations: no next
// attempt, no day Plus ends and no "still active for now" (when Stripe tries again and the grace are AIV-P5-055, and Plus
// lasts only to the end of the paid month until then); no card ending (Credalent never holds it) and no bank's reason;
// no "Cancel Plus instead" (the button's page is where the payment is sorted out); and no "delete my data" link, because
// no workspace is involved.

export function plusPaymentFailed(data: PlusPaymentFailedData, { t, layout }: TemplateContext) {
  const { dir } = layout;
  const k = 'emails.plusPaymentFailed';
  const copy: LayoutCopy = {
    ...layout,
    title: t(`${k}.subject`),
    preheader: t(`${k}.preheader`),
    sentBy: t(`${k}.sentBy`),
  };
  const heading = t(`${k}.heading`);
  const body = t(`${k}.body`);
  const button = t(`${k}.button`);

  const element = (
    <EmailLayout copy={copy}>
      <Heading dir={dir}>{heading}</Heading>
      <Text dir={dir}>{body}</Text>
      <Button dir={dir} accent={layout.accent} brandColor={layout.brandColor} href={data.link}>
        {button}
      </Button>
      <CopyLink dir={dir} label={layout.copyLinkLabel} href={data.link} />
    </EmailLayout>
  );

  const text = [
    ...(layout.devBand ? [layout.devBand, ''] : []),
    copy.sentBy,
    '',
    heading.toUpperCase(),
    '',
    body,
    '',
    `${button}:`,
    data.link,
  ];
  return { subject: copy.title, element, text };
}
