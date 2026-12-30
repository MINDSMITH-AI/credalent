// Synthetic invoices for tests (docs/00-product/personas.md).
import type { InvoiceDocument, InvoiceListRow } from './invoices.ts';

export const WORKSPACE = '0190d4a2-0000-4000-8000-00000000b001';
export const INVOICE = '0190d4a2-0000-4000-8000-00000000c001';

export const rowFixture = (change: Partial<InvoiceListRow>): InvoiceListRow => ({
  id: INVOICE,
  workspaceId: WORKSPACE,
  customer: 'Gulf Talent Partners',
  kind: 'invoice',
  status: 'sent',
  number: 'CR-INV-2026-0142',
  periodFrom: '2026-12-01',
  periodTo: '2026-12-31',
  issuedOn: '2026-12-11',
  dueOn: '2027-01-10',
  paidOn: null,
  subtotalMinor: 184_000,
  vatMinor: 9_200,
  totalMinor: 193_200,
  overdueDays: 0,
  credited: 'none',
  creditedMinor: 0,
  vatTreatment: 'standard',
  pdfHeld: false,
  paidReference: null,
  ...change,
});

export const documentFixture = (change: Partial<InvoiceDocument>): InvoiceDocument => {
  const { customer: _customer, ...row } = rowFixture({});
  return {
    ...row,
    termsDays: 30,
    vatRateBp: 500,
    lines: [
      { id: 'l1', kind: 'plan_monthly', name: 'Team', included: null, quantity: 1, unitMinor: 145_000 },
      { id: 'l2', kind: 'extra_members', name: null, included: 10, quantity: 2, unitMinor: 12_000 },
      { id: 'l3', kind: 'overage', name: null, included: null, quantity: 30, unitMinor: 500 },
    ],
    creditedQuantities: {},
    seller: {
      legalName: 'Credalent Example FZ-LLC',
      address: 'Example Tower, Dubai\nUnited Arab Emirates',
      trn: '100234567890003',
      accountName: 'Credalent Example FZ-LLC',
      iban: 'AE070331234567890123456',
      billingEmail: 'billing@example.com',
    },
    buyer: {
      legalName: 'Gulf Talent Partners',
      address: 'Office 1204, Example Tower\nBusiness Bay, Dubai',
      countryKey: 'ae',
      trn: '100234567890003',
      contactName: 'Maya Haddad',
      contactEmail: 'finance@gulftalent.example.com',
    },
    sendTo: {
      legalName: 'Gulf Talent Partners',
      address: 'Office 1204, Example Tower\nBusiness Bay, Dubai',
      countryKey: 'ae',
      trn: '100234567890003',
      contactName: 'Maya Haddad',
      contactEmail: 'finance@gulftalent.example.com',
    },
    credits: null,
    notes: [],
    paidReference: null,
    undoUntil: null,
    version: '2026-12-11T08:00:00.000Z',
    remindedOn: null,
    ...change,
  } as InvoiceDocument;
};
