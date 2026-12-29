// What an invoice or credit note prints, as words (AIV-P5-049, AIV-P5-050): the page's A4 preview and the PDF both draw
// this, so what finance checks is what the customer gets. Pure.
import type { InvoiceDocument, InvoiceLine } from '@credalent/billing';
import type { getTranslations } from '@credalent/i18n';
import { aed, atNoon } from './invoices.ts';

type T = Awaited<ReturnType<typeof getTranslations>>;
export type InvoicePaper = {
  title: string;
  /** Written across the page of a draft; null on an issued one. */
  watermark: string | null;
  numberLabel: string;
  number: string;
  /** "Due 10 January 2027", "Paid 12 January 2027", or the invoice a credit note is against. */
  state: string | null;
  blocks: { heading: string; lines: string[] }[];
  columns: [description: string, quantity: string, unit: string, vat: string, amount: string];
  rows: { title: string; detail: string | null; quantity: string; unit: string; vat: string; amount: string }[];
  totals: { label: string; value: string }[];
  /** Where the reverse-charge wording will go; null on every other invoice. */
  placeholder: { label: string; text: string } | null;
  pay: { heading: string; lines: string[] } | null;
  contact: string | null;
  footer: string;
};

/** Another country's tax number is not a TRN. */
export const taxNumberKey = ({ countryKey }: { countryKey: string }) =>
  countryKey === 'ae' ? 'ops.invoices.paper.trn' : 'ops.invoices.paper.taxNumber';

/** An IBAN and a TRN in the groups people read them in. */
const inFours = (text: string) => text.replace(/(.{4})(?=.)/g, '$1 ');
export const trnText = (trn: string, countryKey = 'ae') =>
  countryKey === 'ae' ? trn.replace(/^(\d{3})(\d{4})(\d{4})(\d{4})$/, '$1 $2 $3 $4') : trn;

export type PaperInput = Pick<
  InvoiceDocument,
  | 'kind'
  | 'status'
  | 'number'
  | 'periodFrom'
  | 'periodTo'
  | 'issuedOn'
  | 'dueOn'
  | 'paidOn'
  | 'termsDays'
  | 'vatTreatment'
  | 'vatRateBp'
  | 'subtotalMinor'
  | 'vatMinor'
  | 'totalMinor'
  | 'seller'
  | 'buyer'
  | 'credits'
> & { lines: readonly InvoiceLine[] };

export function invoicePaper(invoice: PaperInput, t: T): InvoicePaper {
  const k = 'ops.invoices.paper';
  const reverseCharge = invoice.vatTreatment === 'reverse_charge';
  const rate = t(`${k}.rate`, { rate: invoice.vatRateBp / 10_000 });
  const period = t(`${k}.period`, { from: atNoon(invoice.periodFrom), to: atNoon(invoice.periodTo) });
  const { seller, buyer } = invoice;
  const note = invoice.kind === 'credit_note';
  const missing = t(`${k}.setByFinance`);

  // Usage is billed after its month: the calendar month before the one that starts.
  const [year = 0, month = 0] = invoice.periodFrom.split('-').map(Number);
  const usageMonth = new Date(Date.UTC(year, month - 2, 15));
  const words = (line: InvoiceLine): { title: string; detail: string | null } => {
    const name = line.name ?? '';
    switch (line.kind) {
      case 'plan_monthly':
      case 'plan_yearly':
        return { title: t(`${k}.line.${line.kind}`, { name }), detail: period };
      case 'extra_members':
        return {
          title: t(`${k}.line.extra_members`),
          detail:
            line.included === null
              ? null
              : t(`${k}.line.extra_members_detail`, { count: line.quantity, included: line.included }),
        };
      case 'addon':
        return { title: t(`${k}.line.addon`, { name }), detail: period };
      case 'overage':
        return { title: t(`${k}.line.overage`), detail: t(`${k}.line.overage_detail`, { month: usageMonth }) };
      default:
        return { title: name, detail: null };
    }
  };

  return {
    title: t(note ? `${k}.creditNote` : `${k}.taxInvoice`),
    watermark: invoice.status === 'draft' ? t(`${k}.draft`) : null,
    numberLabel: t(note ? `${k}.noteNumber` : `${k}.invoiceNumber`),
    number: invoice.number ?? t(`${k}.numberAtSend`),
    state: note
      ? t(`${k}.against`, { number: invoice.credits?.number ?? '' })
      : invoice.paidOn
        ? t(`${k}.paid`, { date: atNoon(invoice.paidOn) })
        : invoice.dueOn
          ? t(`${k}.due`, { date: atNoon(invoice.dueOn) })
          : null,
    blocks: [
      {
        heading: t(`${k}.from`),
        lines: [
          seller?.legalName ?? t(`${k}.legalName`, { value: missing }),
          ...(seller ? seller.address.split('\n') : []),
          t(`${k}.trn`, { value: seller ? trnText(seller.trn) : missing }),
        ],
      },
      {
        heading: t(`${k}.billTo`),
        lines: buyer
          ? [
              buyer.legalName,
              ...buyer.address.split('\n'),
              ...(buyer.trn ? [t(taxNumberKey(buyer), { value: trnText(buyer.trn, buyer.countryKey) })] : []),
            ]
          : [t(`${k}.noDetails`)],
      },
      {
        heading: t(`${k}.dates`),
        lines: [
          ...(invoice.issuedOn ? [t(`${k}.issued`, { date: atNoon(invoice.issuedOn) })] : [t(`${k}.issuedAtSend`)]),
          t(`${k}.supply`, { period }),
          ...(note ? [] : [t(`${k}.terms`, { days: invoice.termsDays })]),
          t(`${k}.currency`),
        ],
      },
    ],
    columns: [
      t(`${k}.columns.description`),
      t(`${k}.columns.quantity`),
      t(`${k}.columns.unit`),
      t(`${k}.columns.vat`),
      t(`${k}.columns.amount`),
    ],
    rows: invoice.lines.map((line) => ({
      ...words(line),
      quantity: String(line.quantity),
      unit: aed(line.unitMinor),
      vat: reverseCharge ? t(`${k}.vatNone`) : rate,
      amount: aed(line.quantity * line.unitMinor),
    })),
    totals: [
      { label: t(`${k}.subtotal`), value: aed(invoice.subtotalMinor) },
      { label: reverseCharge ? t(`${k}.vatReverseCharge`) : t(`${k}.vat`, { rate }), value: aed(invoice.vatMinor) },
      { label: t(note ? `${k}.totalCredited` : `${k}.totalDue`), value: aed(invoice.totalMinor) },
    ],
    // Until the tax adviser gives the wording (AIV-P5-036): the server refuses to send this (billing `send`).
    placeholder: reverseCharge
      ? { label: t('ops.countries.placeholder.label'), text: t('ops.countries.placeholder.text') }
      : null,
    pay: note
      ? null
      : {
          heading: t(`${k}.pay`),
          lines: [
            t(`${k}.accountName`, { value: seller?.accountName ?? missing }),
            t(`${k}.iban`, { value: seller ? inFours(seller.iban) : missing }),
            t(`${k}.reference`, { number: invoice.number ?? t(`${k}.numberAtSend`) }),
          ],
        },
    contact: buyer ? t(`${k}.contact`, { name: buyer.contactName, email: buyer.contactEmail }) : null,
    footer: seller ? t(`${k}.footer`, { email: seller.billingEmail }) : t(`${k}.footerNoEmail`),
  };
}
