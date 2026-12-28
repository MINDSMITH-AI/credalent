import { defaultLocale, formatExactMoney } from '@credalent/i18n';
import type { InvoiceData } from '../../domain/email.ts';
import { EmailLayout, Heading, Text, type LayoutCopy } from './components.tsx';
import type { TemplateContext } from './render.ts';

// An invoice, a payment reminder or a credit note, with its PDF (AIV-P5-051, AIV-P5-069), HTML and plain text. No artboard
// draws it: the layout is Credalent's own emails'. No button: the PDF is attached and payment is by bank transfer.

export function invoice(data: InvoiceData, { t, layout }: TemplateContext) {
  const { dir } = layout;
  const k = 'emails.invoice';
  const values = {
    number: data.number,
    customer: data.customer,
    against: data.against ?? '',
    total: formatExactMoney(data.total, defaultLocale),
    credited:
      data.creditedMinor > 0
        ? formatExactMoney({ ...data.total, amountMinor: data.creditedMinor }, defaultLocale)
        : 'none',
    // Noon, so the day is the same in every time zone the email is written in.
    due: new Date(`${data.dueOn}T12:00:00Z`),
  };
  const copy: LayoutCopy = {
    ...layout,
    title: t(`${k}.subject.${data.kind}`, values),
    preheader: t(`${k}.preheader.${data.kind}`, values),
    sentBy: t(`${k}.sentBy`),
  };
  const heading = t(`${k}.heading.${data.kind}`);
  const body = t(`${k}.body.${data.kind}`, values);
  // A credit note asks for no payment.
  const pay =
    data.kind === 'credit_note'
      ? []
      : [
          t(`${k}.payHeading`),
          t(`${k}.account`, { name: data.accountName }),
          t(`${k}.iban`, { iban: data.iban }),
          t(`${k}.reference`, { number: data.number }),
        ];

  const element = (
    <EmailLayout copy={copy}>
      <Heading dir={dir}>{heading}</Heading>
      <Text dir={dir}>{body}</Text>
      {pay.map((line) => (
        <Text key={line} dir={dir}>
          {line}
        </Text>
      ))}
    </EmailLayout>
  );
  const text = [
    ...(layout.devBand ? [layout.devBand, ''] : []),
    copy.sentBy,
    '',
    heading.toUpperCase(),
    '',
    body,
    ...(pay.length > 0 ? ['', ...pay] : []),
  ];
  return {
    subject: copy.title,
    element,
    text,
    attachments: [{ name: `${data.number}.pdf`, contentType: 'application/pdf' as const, content: data.pdf }],
  };
}
