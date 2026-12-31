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
      repeatOf: null,
    },
    {
      row: 3,
      problem: null,
      name: 'Priya Nair',
      email: 'priya.nair@example.com',
      cv: 'none',
      alsoIn: [],
      submitted: null,
      repeatOf: null,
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

describe('Scenario: The import counts people (AIV-P1-782)', () => {
  it('marks the repeated row; the caption and the button say 3 people for 4 rows', () => {
    const [tarek, priya] = view.rows;
    if (tarek?.problem !== null || priya?.problem !== null) throw new Error('two usable rows');
    const omar = { ...priya, row: 4, name: 'Omar Haddad', email: 'omar.haddad@example.com' };
    render(
      <IntlProvider {...intl}>
        <SheetImport {...props} view={{ ...view, rows: [tarek, priya, omar, { ...priya, row: 5, repeatOf: 3 }] }} />
      </IntlProvider>,
    );
    const table = screen.getByRole('table', { name: /^3 people to add/ });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((r) => r.textContent?.includes('Same person as row 3'))).toEqual([false, false, false, true]);
    expect(screen.getByRole('button', { name: 'Add 3 people to this job' })).toBeTruthy();
  });
});

describe('Scenario Outline: Rows that cannot be used are explained by row number, without their values', () => {
  it('lists each row with what is wrong, and still adds a row whose CV link could not be read', () => {
    render(
      <IntlProvider {...intl}>
        <SheetImport
          {...props}
          view={{
            ...view,
            rows: [
              { row: 4, problem: 'missing_email' },
              { row: 7, problem: 'invalid_email' },
              {
                row: 9,
                problem: null,
                name: 'Maria Santos',
                email: 'maria.santos@example.com',
                cv: 'unreadable',
                alsoIn: [],
                submitted: null,
                repeatOf: null,
              },
            ],
          }}
        />
      </IntlProvider>,
    );
    const notes = within(screen.getByRole('region', { name: 'Rows to look at' })).getAllByRole('listitem');
    expect(notes.map((li) => li.textContent)).toEqual([
      'Row 4: Not added: missing email',
      'Row 7: Not added: email not valid',
      'Row 9: CV link could not be read',
    ]);
    expect(screen.getByRole('table', { name: '1 person to add' }).textContent).toContain('Maria Santos');
  });
});

describe('Scenario: Too large or the wrong type', () => {
  it('says which files are accepted', () => {
    render(
      <IntlProvider {...intl}>
        <SheetImport {...props} view={null} upload={{ phase: 'error', message: 'limits.sheet' }} />
      </IntlProvider>,
    );
    expect(screen.getByText('Use a CSV or Excel file up to 2 MB.')).toBeTruthy();
  });
});
