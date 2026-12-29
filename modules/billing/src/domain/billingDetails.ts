// Who an invoice is from and to (AIV-P5-046). Pure. Credalent's own legal and bank details, and a customer's billing
// details: a business contact, never a candidate. None of these values goes into a log, a URL or an audit entry.
import { z } from 'zod';

/** ISO 13616: the first four characters move to the end, letters become 10 to 35, and the number mod 97 is 1. */
const ibanChecks = (iban: string): boolean => {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const digits = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  return [...digits].reduce((rest, digit) => (rest * 10 + Number(digit)) % 97, 0) === 1;
};

/**
 * The characters the PDF's fonts hold (Inter cut to Latin; proven in apps/web invoicePdf.test.ts). Any other would be
 * missing from a tax invoice that can never be changed, so it is refused where it is typed.
 */
export const PRINTABLE =
  /^[\n\r\u0020-\u007e\u00a0-\u00ac\u00ae-\u0148\u014a-\u01c3\u01c5-\u024f\u2010-\u2026\u20ac]*$/;

/** Typed or pasted text as it is printed: no invisible marks (Word and Arabic documents carry them), a tab as a space. */
export const printed = (text: string) =>
  text
    .replace(/\p{Cf}/gu, '')
    .replace(/\t/g, ' ')
    .normalize('NFC')
    .trim();

const line = (max: number) => z.string().transform(printed).pipe(z.string().min(1).max(max).regex(PRINTABLE));
/** A UAE tax registration number: 15 digits, typed with or without spaces. */
const TRN = /^\d{15}$/;
const trn = z
  .string()
  .transform((text) => text.replace(/[\s-]/g, ''))
  .pipe(z.string().regex(TRN));

export const financeSettingsSchema = z.strictObject({
  legalName: line(200),
  address: line(400),
  trn,
  accountName: line(200),
  iban: z
    .string()
    .transform((text) => text.replace(/\s/g, '').toUpperCase())
    .pipe(z.string().refine(ibanChecks)),
  /** Where a customer asks about an invoice. */
  billingEmail: z.email().max(254),
});
export type FinanceSettings = z.infer<typeof financeSettingsSchema>;

export const billingDetailsSchema = z
  .strictObject({
    legalName: line(200),
    address: line(400),
    /** Decides its VAT (AIV-P5-074). That the master has it is checked where it is saved. */
    countryKey: z.string().regex(/^[a-z]{2}$/),
    /** A UAE TRN, or another country's own tax number as it is written there. Null for a customer registered for neither. */
    trn: line(40).nullable(),
    contactName: line(120),
    contactEmail: z.email().max(254),
  })
  .refine((d) => d.countryKey !== 'ae' || !d.trn || trn.safeParse(d.trn).success, {
    path: ['trn'],
    // Said together with what is wrong in the other fields.
    when: ({ value }) => value instanceof Object,
  })
  .transform((d) => (d.countryKey === 'ae' && d.trn ? { ...d, trn: trn.parse(d.trn) } : d));
export type BillingDetails = z.infer<typeof billingDetailsSchema>;

/** The two sides of an invoice as they stood when it was issued. */
export type IssuedAs = { seller: FinanceSettings; buyer: BillingDetails };
