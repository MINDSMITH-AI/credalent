// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import type { ComponentProps } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { documentFixture, INVOICE, WORKSPACE } from '@/features/ops/domain/invoices.fixture.ts';
import type { InvoiceDocument } from '@/features/ops/domain/invoices.ts';
import { InvoiceClient } from './InvoiceClient.tsx';

// AIV-P5-049, AIV-P5-051, AIV-P5-069: one invoice's page with its controllers. Synthetic customer and figures.
const call = vi.fn();
vi.mock('@/features/ops/services/invoices.ts', () => ({
  saveInvoiceDraft: (input: unknown) => call('save', input),
  sendInvoiceToContact: (input: unknown) => call('send', input),
  undoSend: (input: unknown) => call('undo', input),
  sendReminder: (input: unknown) => call('remind', input),
  markPaid: (input: unknown) => call('paid', input),
  previewCredit: (input: unknown) => call('preview', input),
  issueCredit: (input: unknown) => call('credit', input),
}));

const ref = { workspaceId: WORKSPACE, id: INVOICE };
const requestKey: unknown = expect.any(String);
const draft = (change: Partial<InvoiceDocument> = {}) =>
  documentFixture({ status: 'draft', number: null, issuedOn: null, dueOn: null, ...change });
let intl: Awaited<ReturnType<typeof intlConfig>>;
const page = (invoice: InvoiceDocument, more: Partial<ComponentProps<typeof InvoiceClient>> = {}) => (
  <IntlProvider {...intl}>
    <InvoiceClient
      invoice={invoice}
      first={null}
      undoSeconds={0}
      today="2026-12-11"
      emailsOn
      details={null}
      {...more}
    />
  </IntlProvider>
);
const button = (name: string) => screen.getByRole('button', { name });
const inDialog = () => within(screen.getByRole('dialog'));
const plain = (element: HTMLElement) => (element.textContent ?? '').replace(/\u00a0/g, ' ');
const paper = () => plain(screen.getByRole('article'));
const user = userEvent.setup();

beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
beforeEach(() => {
  call.mockReset();
  call.mockResolvedValue({ ok: true, value: undefined });
});
afterEach(cleanup);

describe('a draft', () => {
  it('shows a line in the preview as it is typed, and saves the typed lines, never a total', async () => {
    render(page(draft()));
    expect(paper()).toContain('Total dueAED 1,932.00');
    await user.click(button('Add a line'));
    await user.type(screen.getByLabelText('Description'), 'Onboarding workshop');
    await user.type(screen.getByLabelText('Unit price (AED, before VAT)'), '500');
    expect(paper()).toContain('SubtotalAED 2,340.00');
    expect(paper()).toContain('Total dueAED 2,457.00');
    await user.click(button('Save'));
    expect(call).toHaveBeenCalledExactlyOnceWith('save', {
      ...ref,
      version: '2026-12-11T08:00:00.000Z',
      lines: [{ name: 'Onboarding workshop', quantity: 1, unitMinor: 50_000 }],
      periodFrom: '2026-12-01',
      periodTo: '2026-12-31',
      termsDays: 30,
    });
    await user.click(button('Remove Onboarding workshop'));
    expect(paper()).toContain('Total dueAED 1,932.00');
  });

  it.each([
    ['30 days', 'Due 10 January 2027'],
    ['14 days', 'Due 25 December 2026'],
    ['On receipt', 'Due 11 December 2026'],
  ])('terms of %s: %s in the preview', async (terms, due) => {
    render(page(draft()));
    await user.click(screen.getByLabelText('Payment terms'));
    await user.click(screen.getByRole('option', { name: terms }));
    expect(paper()).toContain(due);
  });

  it('a line that is not complete is refused at its field and not sent', async () => {
    render(page(draft()));
    await user.click(button('Add a line'));
    await user.click(button('Save'));
    expect(screen.getByLabelText('Description').getAttribute('aria-invalid')).toBe('true');
    expect(call).not.toHaveBeenCalled();
  });

  it('marks only the field of an added line that is wrong, with its own message, and focuses the first', async () => {
    render(page(draft()));
    await user.click(button('Add a line'));
    await user.type(screen.getByLabelText('Description'), 'Onboarding workshop');
    const price = screen.getByLabelText('Unit price (AED, before VAT)');
    await user.type(price, 'abc');
    await user.click(button('Save'));
    expect(screen.getByLabelText('Description').getAttribute('aria-invalid')).not.toBe('true');
    expect(screen.getByLabelText('Quantity').getAttribute('aria-invalid')).not.toBe('true');
    expect(price.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Enter a price such as 500 or 500.50, up to AED 10,000,000.')).toBeTruthy();
    expect(screen.queryByText(/Enter a description|Enter a whole quantity/)).toBeNull();
    expect(document.activeElement).toBe(price);

    await user.clear(screen.getByLabelText('Quantity'));
    await user.click(button('Save'));
    expect(screen.getByText('Enter a whole quantity from 1 to 100,000.')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText('Quantity'));
    expect(call).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: the save's version taken from the newest invoice -> this test failed
  it('a second press never overwrites what someone else saved meanwhile', async () => {
    call.mockResolvedValue({ ok: false, error: 'changed' });
    const { rerender } = render(page(draft()));
    await user.click(button('Add a line'));
    await user.type(screen.getByLabelText('Description'), 'Workshop');
    await user.type(screen.getByLabelText('Unit price (AED, before VAT)'), '500');
    await user.click(button('Save'));
    rerender(page(draft({ version: '2026-12-11T08:05:00.000Z' })));
    await user.click(button('Save'));
    expect(call).toHaveBeenCalledTimes(2);
    expect(call.mock.calls[1]?.[1]).toMatchObject({ version: '2026-12-11T08:00:00.000Z' });
  });

  it('is sent after a preview naming the contact and the due day; a second press sends nothing more', async () => {
    const { promise, resolve } = Promise.withResolvers();
    call.mockReturnValue(promise);
    render(page(draft()));
    await user.click(button('Send to billing contact'));
    expect(plain(screen.getByRole('dialog'))).toContain(
      'AED 1,932.00 goes to Maya Haddad at finance@gulftalent.example.com with the PDF attached, due 10 January 2027.',
    );
    expect(call).not.toHaveBeenCalled();
    // Two presses of their own, before the answer: a double click's second never gets this far (AIV-P1-767).
    const sendButton = inDialog().getByRole('button', { name: 'Send' });
    fireEvent.click(sendButton);
    fireEvent.click(sendButton);
    expect(call).toHaveBeenCalledExactlyOnceWith('send', { ...ref, version: '2026-12-11T08:00:00.000Z', requestKey });
    resolve({ ok: true, value: undefined });
    expect(await screen.findByText(/^Sent with the PDF attached/)).toBeTruthy();
  });

  it('cannot be sent before finance has filled in its details, or with unsaved changes', async () => {
    render(page(draft({ seller: null }), { first: 'send' }));
    expect(inDialog().getByRole('button', { name: 'Send' })).toHaveProperty('disabled', true);
    cleanup();
    render(page(draft()));
    await user.click(button('Add a line'));
    await user.click(button('Send to billing contact'));
    expect(screen.getByText('Save your changes first.')).toBeTruthy();
    expect(inDialog().getByRole('button', { name: 'Send' })).toHaveProperty('disabled', true);
  });

  // The refusal is the server's (tests/integration invoices.test.ts). The button stays on: only a send prices again a
  // draft whose customer has moved back to a country with a rate.
  it('Send says why a reverse-charge draft will be refused, before and after it is', async () => {
    call.mockResolvedValue({ ok: false, error: 'reverse_charge_wording' });
    render(
      page(draft({ vatTreatment: 'reverse_charge', vatRateBp: 0, vatMinor: 0, pdfHeld: true }), { first: 'send' }),
    );
    expect(screen.queryByText('Download PDF')).toBeNull();
    expect(inDialog().getByText(/the tax adviser has not given its wording/)).toBeTruthy();
    await user.click(inDialog().getByRole('button', { name: 'Send' }));
    expect((await screen.findByRole('alert')).textContent).toContain('the tax adviser has not given its wording');
  });

  it('a standard-rate draft whose customer moved to a reverse-charge country offers no download, nor tells of one', async () => {
    render(page(draft({ pdfHeld: true }), { first: 'send', emailsOn: false }));
    expect(screen.queryByText(/Download/)).toBeNull();
    expect(inDialog().getByText(/If the customer’s country has changed, press Send/)).toBeTruthy();
    // Send works out the VAT again.
    expect(inDialog().getByRole('button', { name: 'Send' })).toHaveProperty('disabled', false);
  });

  it('says a refusal in the dialog, and that email is off here', async () => {
    call.mockResolvedValue({ ok: false, error: 'rate_changed' });
    render(page(draft(), { first: 'send', emailsOn: false }));
    expect(screen.getByText(/Email is off here/)).toBeTruthy();
    await user.click(inDialog().getByRole('button', { name: 'Send' }));
    expect((await screen.findByRole('alert')).textContent).toContain('The VAT changed');
  });
});

describe('a sent invoice', () => {
  it('has no form, and offers Undo only while the server says so', async () => {
    const { rerender } = render(
      page(documentFixture({ undoUntil: new Date('2026-12-11T08:00:30Z') }), { undoSeconds: 20 }),
    );
    expect(screen.queryByRole('button', { name: 'Add a line' })).toBeNull();
    // What may be a draft again is not credited.
    expect(screen.queryByRole('button', { name: 'Issue a credit note' })).toBeNull();
    await user.click(button('Undo'));
    expect(call).toHaveBeenCalledWith('undo', ref);
    rerender(page(documentFixture({})));
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Send a payment reminder' })).toBeNull();
  });

  it('offers a reminder once overdue', async () => {
    render(page(documentFixture({ overdueDays: 10 }), { first: 'remind' }));
    await user.click(inDialog().getByRole('button', { name: 'Send reminder' }));
    expect(call).toHaveBeenCalledWith('remind', { ...ref, requestKey, version: '2026-12-11T08:00:00.000Z' });
    expect(await screen.findByText('Reminder sent.')).toBeTruthy();
  });

  it('a reminder asks for what is left, of the contact as it is today, and is not called sent when email is off', async () => {
    const buyer = documentFixture({}).buyer;
    const sendTo = buyer && { ...buyer, contactName: 'Omar Example', contactEmail: 'accounts@example.com' };
    const invoice = documentFixture({ overdueDays: 10, creditedMinor: 25_200, credited: 'part', sendTo });
    render(page(invoice, { first: 'remind', emailsOn: false }));
    expect(plain(screen.getByRole('dialog'))).toContain(
      'Omar Example at accounts@example.com gets a reminder that CR-INV-2026-0142 for AED 1,680.00 is overdue',
    );
    await user.click(inDialog().getByRole('button', { name: 'Send reminder' }));
    expect(await screen.findByText('Recorded as reminded. Email is off here, so send it yourself.')).toBeTruthy();
  });

  it('taken back in full, it asks for no payment and offers no further credit', () => {
    render(page(documentFixture({ creditedMinor: 193_200, credited: 'whole' })));
    expect(screen.queryByRole('button', { name: 'Mark as paid' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Issue a credit note' })).toBeNull();
  });

  it('is marked as paid with its day and the bank’s reference', async () => {
    render(page(documentFixture({})));
    await user.click(button('Mark as paid'));
    expect(inDialog().getByRole('button', { name: 'Mark as paid' })).toHaveProperty('disabled', true);
    await user.type(inDialog().getByLabelText('Bank reference'), 'FT-0001');
    await user.click(inDialog().getByRole('button', { name: 'Mark as paid' }));
    expect(call).toHaveBeenCalledWith('paid', { ...ref, requestKey, paidOn: '2026-12-11', reference: 'FT-0001' });
  });

  it('is credited by the line after the server’s preview, with a reason', async () => {
    call.mockResolvedValue({ ok: true, value: { subtotalMinor: 24_000, vatMinor: 1_200, totalMinor: 25_200 } });
    render(page(documentFixture({})));
    await user.click(button('Issue a credit note'));
    await user.type(inDialog().getByLabelText('Quantity to credit: Extra members'), '2');
    await user.click(inDialog().getByRole('button', { name: 'Preview' }));
    const choice = [{ lineId: 'l2', quantity: 2 }];
    expect(call).toHaveBeenCalledWith('preview', { ...ref, choice });
    expect(plain(await inDialog().findByText(/It is emailed to Maya Haddad/))).toContain(
      'AED 252.00 (AED 240.00 + VAT AED 12.00)',
    );
    const reason = 'Two members left before the period';
    await user.type(inDialog().getByLabelText('Reason'), reason);
    await user.click(inDialog().getByRole('button', { name: 'Issue credit note' }));
    expect(call).toHaveBeenLastCalledWith('credit', {
      ...ref,
      choice,
      requestKey,
      version: '2026-12-11T08:00:00.000Z',
      reason,
      totalMinor: 25_200,
    });
  });

  it('drops the credit’s preview when the choice changes, so what is confirmed is what was shown', async () => {
    call.mockResolvedValue({ ok: true, value: { subtotalMinor: 184_000, vatMinor: 9_200, totalMinor: 193_200 } });
    render(page(documentFixture({})));
    await user.click(button('Issue a credit note'));
    await user.click(inDialog().getByLabelText('Credit everything that is left'));
    await user.click(inDialog().getByRole('button', { name: 'Preview' }));
    expect(await inDialog().findByLabelText('Reason')).toBeTruthy();
    await user.click(inDialog().getByLabelText('Credit everything that is left'));
    expect(inDialog().queryByLabelText('Reason')).toBeNull();
  });
});

it.each([
  [
    'a draft',
    draft({ lines: [{ id: 'm', kind: 'manual', name: 'Workshop', included: null, quantity: 1, unitMinor: 5 }] }),
  ],
  [
    'a sent invoice',
    documentFixture({ notes: [{ id: INVOICE, number: 'CR-CN-2026-0001', totalMinor: 25_200 }], credited: 'part' }),
  ],
])('axe finds nothing on %s', async (_name, invoice) => {
  render(page(invoice));
  const { violations } = await axe.run(document.body, {
    rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
  });
  expect(violations.map((v) => v.id)).toEqual([]);
});
