import { describe, expect, it } from 'vitest';
import type { InvoiceData } from '../../domain/email.ts';
import { renderEmail } from './render.ts';

const data: InvoiceData = {
  kind: 'invoice',
  number: 'CR-INV-2026-0142',
  against: null,
  customer: 'Gulf Talent Partners LLC',
  total: { amountMinor: 190_050, currency: 'AED' },
  creditedMinor: 0,
  dueOn: '2027-01-10',
  accountName: 'Credalent Example FZ-LLC',
  iban: 'AE070331234567890123456',
  pdf: 'JVBERi0=',
};
const ctx = {
  locale: 'en',
  timeZone: 'Asia/Dubai',
  origin: 'https://credalent.example',
  synthetic: false,
  sender: { name: 'Credalent', shortName: 'Credalent', email: 'billing@example.com', workspace: 'Credalent' },
} as const;

describe('invoice template', () => {
  it('says the number, the total and the due day, how to pay, and attaches the PDF', async () => {
    const { subject, text, attachments } = await renderEmail('invoice', data, ctx);
    expect(subject).toBe('Credalent invoice CR-INV-2026-0142');
    expect(text.replaceAll('\u00a0', ' ')).toContain('The total is AED 1,900.50 including VAT, due 10 January 2027.');
    expect(text).toContain('IBAN: AE070331234567890123456');
    expect(attachments).toEqual([
      { name: 'CR-INV-2026-0142.pdf', contentType: 'application/pdf', content: 'JVBERi0=' },
    ]);
  });

  it('a reminder says it is overdue; a credit note asks for no payment', async () => {
    const reminder = await renderEmail('invoice', { ...data, kind: 'reminder' }, ctx);
    expect(reminder.subject).toBe('Reminder: Credalent invoice CR-INV-2026-0142 is overdue');
    expect(reminder.text).toContain('Reference: CR-INV-2026-0142');
    expect(reminder.text).not.toContain('credit');
    const part = await renderEmail('invoice', { ...data, kind: 'reminder', creditedMinor: 25_200 }, ctx);
    expect(part.text.replaceAll('\u00a0', ' ')).toContain('a payment of AED 1,900.50, after AED 252.00 was credited,');
    const note = await renderEmail(
      'invoice',
      { ...data, kind: 'credit_note', number: 'CR-CN-2026-0007', against: 'CR-INV-2026-0142' },
      ctx,
    );
    expect(note.text).toContain('off invoice CR-INV-2026-0142');
    expect(note.text).not.toContain('IBAN');
  });
});
