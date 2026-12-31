// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { useState } from 'react';
import type { OnJob } from '@credalent/intake';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { pairOf, type Answers, type SheetImportView } from '../domain/sheetImport.ts';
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
      person: null,
      match: null,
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
      person: null,
      match: null,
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
  answers: {},
  onAnswer: () => {},
  changedRows: [],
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
                person: null,
                match: null,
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

describe('Scenario: The import says who left the job', () => {
  it('"Removed" and "withdrew" in place of "Already on this job"', () => {
    const rows: SheetImportView['rows'] = [
      ...view.rows,
      { row: 4, problem: 'on_job' },
      { row: 5, problem: 'removed' },
      { row: 6, problem: 'withdrawn' },
    ];
    render(
      <IntlProvider {...intl}>
        <SheetImport {...props} view={{ ...view, rows }} />
      </IntlProvider>,
    );
    const notes = within(screen.getByRole('region', { name: 'Rows to look at' })).getAllByRole('listitem');
    expect(notes.map((li) => li.textContent)).toEqual([
      'Row 4: Already on this job',
      expect.stringMatching(/^Row 5: Not added: removed from this job\./),
      'Row 6: Not added: withdrew from this job',
    ]);
  });
});

// AIV-P1-789. Row 3 has Rana Malik's email and Rana Khoury's phone.
const MALIK = { id: '0190d4a2-0000-7000-8000-0000000000a1', name: 'Rana Malik', onJob: null };
const KHOURY = { id: '0190d4a2-0000-7000-8000-0000000000a2', name: 'Rana Khoury', onJob: null };
const side = (name: string) => ({
  name,
  emails: [],
  phones: [],
  files: [],
  applications: [],
  evidenceSources: 0,
  score: null,
});

const matched = (joinInto: string | null, onJob: OnJob | null = null): SheetImportView => {
  const [first, second] = view.rows;
  if (first?.problem !== null || second?.problem !== null) throw new Error('two usable rows');
  return {
    ...view,
    rows: [
      first,
      {
        ...second,
        name: 'Rana Malik',
        person: MALIK.id,
        match: { email: MALIK, phone: { ...KHOURY, onJob }, joinInto },
      },
    ],
    joins: joinInto ? { 3: { reasons: [], survivor: side('Rana Malik'), merged: side('Rana Khoury') } } : {},
  };
};

/** The check with the controller's part of the answers. */
function Check({ of, changedRows = [] }: { of: SheetImportView; changedRows?: number[] }) {
  const [answers, setAnswers] = useState<Answers>({});
  return (
    <IntlProvider {...intl}>
      <SheetImport
        {...props}
        view={of}
        confirmed
        answers={answers}
        changedRows={changedRows}
        onAnswer={(row, answer) =>
          setAnswers({ [row]: { answer, of: pairOf({ email: MALIK, phone: KHOURY, joinInto: null }) } })
        }
      />
    </IntlProvider>
  );
}
const addButton = (name: RegExp) => screen.getByRole<HTMLButtonElement>('button', { name });

describe('Scenario: The check marks the row and asks (AIV-P1-789)', () => {
  const NEEDED = 'Row 3 needs a choice above.';

  it('names both people, preselects nothing, and Add waits for the choice, which the keyboard can make', async () => {
    const user = userEvent.setup();
    const { container } = render(<Check of={matched(MALIK.id)} />);
    const [other, row] = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(other?.textContent).not.toContain('Matches two people');
    expect(row?.textContent).toContain('Matches two people');
    const group = screen.getByRole('radiogroup', {
      name: 'Row 3: its email is on Rana Malik’s record and its phone number is on Rana Khoury’s. What should happen?',
    });
    const radios = within(group).getAllByRole<HTMLInputElement>('radio');
    expect(radios.map((r) => [r.labels?.[0]?.textContent, r.checked])).toEqual([
      ['Join them: they are the same person', false],
      ['Keep them apart: this row is Rana Malik', false],
      ['Keep them apart: this row is Rana Khoury', false],
      ['Skip this row', false],
    ]);
    expect(addButton(/^Add 2 people/).disabled).toBe(true);
    expect(screen.getByText(NEEDED)).toBeTruthy();
    expect((await axe.run(container)).violations).toEqual([]);

    radios[0]?.focus();
    await user.keyboard(' ');
    expect(radios[0]?.checked).toBe(true);
    // The existing merge preview: who stays, who is merged in.
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(
      expect.arrayContaining([expect.stringContaining('Rana Malik'), expect.stringContaining('Rana Khoury')]),
    );
    expect(screen.queryByText(NEEDED)).toBeNull();
    expect(addButton(/^Add 2 people/).disabled).toBe(false);
    expect((await axe.run(container)).violations).toEqual([]);
  });

  it('a skipped row is not counted; the other row is still added', async () => {
    const user = userEvent.setup();
    render(<Check of={matched(MALIK.id)} />);
    await user.click(screen.getByRole('radio', { name: 'Skip this row' }));
    expect(addButton(/^Add 1 person/).disabled).toBe(false);
  });

  it('a join that is an admin’s cannot be chosen; the other choices can', () => {
    render(<Check of={matched(null)} />);
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Join them: Ask an admin to do this.' }).disabled).toBe(
      true,
    );
    expect(screen.getAllByRole<HTMLInputElement>('radio').filter((r) => !r.disabled)).toHaveLength(3);
  });

  it('a row that changed since the choice says so and asks again', () => {
    render(<Check of={matched(MALIK.id)} changedRows={[3]} />);
    expect(screen.getByRole('alert').textContent).toBe(
      'Choose again for row 3: its records have changed, or another row says something else about the same two people. Nobody was added and nothing was joined.',
    );
    expect(addButton(/^Add 2 people/).disabled).toBe(true);
  });

  it('a changed row that asks nothing now says so, with no question left to answer', () => {
    render(<Check of={view} changedRows={[3]} />);
    expect(screen.getByRole('alert').textContent).toBe(
      'Row 3 no longer needs a choice, as its records have changed. Nobody was added and nothing was joined. Check the row, then add again.',
    );
    expect(screen.queryByRole('radio')).toBeNull();
    expect(addButton(/^Add 2 people/).disabled).toBe(false);
  });

  it('a join that adds nobody says the row’s fetched CV is not added', () => {
    const of = matched(MALIK.id, 'on_job');
    render(<Check of={{ ...of, rows: of.rows.map((r) => (r.problem === null ? { ...r, cv: 'attached' } : r)) }} />);
    expect(
      screen.getByRole('radio', {
        name: 'Join them: they are the same person, already on this job. This row adds nobody, and its CV is not added.',
      }),
    ).toBeTruthy();
  });

  it('a join whose preview could not be read cannot be chosen', () => {
    render(<Check of={{ ...matched(MALIK.id), joins: {} }} />);
    expect(screen.getByRole<HTMLInputElement>('radio', { name: /^Join them: one of the records/ }).disabled).toBe(true);
  });

  it.each([
    ['on_job', 'already on'],
    ['removed', 'removed from'],
    ['withdrawn', 'withdrawn from'],
  ] as const)(
    'the phone’s holder %s: said beside the name, not theirs to file, and a join adds nobody',
    async (state, words) => {
      const user = userEvent.setup();
      render(<Check of={matched(MALIK.id, state)} />);
      expect(
        screen.getByRole<HTMLInputElement>('radio', {
          name: `Keep them apart: this row is Rana Khoury, ${words} this job`,
        }).disabled,
      ).toBe(true);
      await user.click(
        screen.getByRole('radio', {
          name: `Join them: they are the same person, ${words} this job. This row adds nobody.`,
        }),
      );
      expect(addButton(/^Add 1 person/).disabled).toBe(false);
    },
  );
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
