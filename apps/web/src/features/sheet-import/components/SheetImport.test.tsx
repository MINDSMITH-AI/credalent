// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { SheetImportView } from '../domain/sheetImport.ts';
import { SheetImport, type SheetImportStepProps } from './SheetImport.tsx';

// AIV-P1-214: the sheet's check before adding says what the Add CVs check says, with its words and icons. Synthetic
// cast and @example.com only.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const view: SheetImportView = {
  id: '0190d4a2-0000-7000-8000-0000000000f1',
  jobId: '0190d4a2-0000-7000-8000-0000000000f2',
  status: 'ready',
  problem: null,
  headers: ['Full name', 'E-mail', 'Resume URL'],
  mapping: { name: 0, email: 1, cvLink: 2, phone: null },
  rows: [
    {
      row: 2,
      problem: null,
      name: 'Tarek Mansour',
      email: 'tarek.mansour@example.com',
      cv: 'none',
      alsoIn: ['Staff Backend Engineer'],
      submitted: { client: 'Dune Logistics', at: new Date('2026-11-03T08:00:00.000Z') },
    },
    {
      row: 3,
      problem: null,
      name: 'Priya Nair',
      email: 'priya.nair@example.com',
      cv: 'none',
      alsoIn: [],
      submitted: null,
    },
  ],
};

const props: SheetImportStepProps = {
  jobTitle: 'QA Automation Engineer',
  view,
  upload: {} as SheetImportStepProps['upload'],
  accept: '.csv,.xlsx',
  onSelectFile: () => {},
  mapping: view.mapping,
  onMappingChange: () => {},
  canConfirmMapping: true,
  onConfirmMapping: () => {},
  confirmed: false,
  onConfirmedChange: () => {},
  onAdd: async () => {},
  added: null,
  onStartOver: () => {},
  pending: false,
  error: null,
};

describe('Scenario: A sheet row shows "Also in" and "Submitted to" before adding, without blocking', () => {
  it("flags Tarek Mansour's row, not Priya Nair's, and the caption counts the submission", () => {
    render(
      <IntlProvider {...intl}>
        <SheetImport {...props} />
      </IntlProvider>,
    );
    const table = screen.getByRole('table', {
      name: '2 people to add · 1 was already submitted to this client',
    });
    const [tarek, priya] = within(table).getAllByRole('row').slice(1);
    expect(within(table).getByRole('columnheader', { name: 'Duplicates and submissions' })).toBeTruthy();
    expect(tarek?.textContent).toContain(
      'SpreadsheetAlso in Staff Backend EngineerSubmitted to Dune Logistics on Tue 3 Nov',
    );
    expect(priya?.textContent).toMatch(/^3Priya Nairpriya\.nair@example\.com/);
    expect(priya?.textContent).not.toMatch(/Also in|Submitted to/);
    // A warning, never a block: both are in the add.
    expect(screen.getByRole('button', { name: /Add 2 people/ })).toBeTruthy();
  });
});
