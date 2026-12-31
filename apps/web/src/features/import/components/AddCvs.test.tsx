// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Route } from 'next';
import type { ComponentProps } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AddCvsView } from '../domain/addCvs.ts';
import { AddCvs } from './AddCvs.tsx';

// AIV-P1-267: Add CVs in Simple mode (board S.2) from plain props, with the board’s figures. The figures themselves are
// unit-tested in domain/addCvs.test.ts. Synthetic cast only (docs/00-product/personas.md).
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const upload: AddCvsProps['upload'] = {
  open: false,
  onOpenChange: () => {},
  source: '',
  onSourceChange: () => {},
  accept: '.pdf,.docx',
  onSelectCvs: () => {},
  rows: [],
  over: 0,
  max: 1000,
  onSelectFolder: () => {},
  leftOut: [],
  pickErrors: [],
  opening: false,
  readyCount: 0,
  unsavedCount: 0,
  failedCount: 0,
  check: { files: 0, people: 0, adds: 0, merged: 0, submitted: 0, repeats: new Set() },
  checking: false,
  checkError: null,
  onRemove: () => {},
  onRetry: () => {},
  jobTitle: 'QA Automation Engineer',
  confirmed: false,
  onConfirmedChange: () => {},
  canSubmit: false,
  pending: false,
  result: null,
  failure: null,
  onSubmit: () => {},
  rankingHref: null,
  mode: 'cv',
  onModeChange: () => {},
  sheet: { accept: '.csv,.xlsx', upload: { phase: 'idle' }, error: null, pending: false, onSelectFile: () => {} },
};
type AddCvsProps = ComponentProps<typeof AddCvs>;

const base: AddCvsView = {
  stage: 'empty',
  awaitingRubric: false,
  skills: 11,
  received: 0,
  assessed: 0,
  percentDone: 0,
  notAssessed: 0,
  finished: 0,
  needLook: 0,
  justScored: [],
  done: null,
  batch: null,
};
const reading: AddCvsView = {
  ...base,
  stage: 'reading',
  received: 21,
  assessed: 13,
  percentDone: 62,
  finished: 13,
  justScored: [
    ['Tarek Mansour', 57],
    ['Sneha Kulkarni', 56],
    ['Hala Saleh', 55],
    ['Omar Al Suwaidi', 50],
    ['Kristine Dela Cruz', 50],
  ].map(([name, match]) => ({ id: `a-${name}`, name: String(name), match: Number(match) })),
};
const done: AddCvsView = {
  ...reading,
  stage: 'done',
  assessed: 21,
  percentDone: 100,
  finished: 21,
  done: {
    took: { unit: 'minute', value: 3 },
    buckets: { interview: 3, verifyFirst: 2, maybe: 6, moreEvidence: 10 },
    best: { name: 'Priya Nair', match: 82 },
  },
};
const hrefs = {
  results: '/app/jobs/j1/candidates' as Route,
  sheet: '/app/jobs/j1/import/sheet' as Route,
  inbox: '/app/inbox?view=needsLook' as Route,
  rubric: '/app/jobs/j1/rubric' as Route,
};

const show = (view: AddCvsView, props: Partial<AddCvsProps> = {}) =>
  render(
    <IntlProvider {...intl}>
      <AddCvs view={view} hrefs={hrefs} onFiles={() => {}} onFolder={() => {}} upload={upload} {...props} />
    </IntlProvider>,
  );

const kpi = (label: string) => screen.getByText(label).closest('div') as HTMLElement;

describe('Add CVs, ported to R-Intake (AIV-P1-509, from AIV-P1-267)', () => {
  it('Scenario: Bring in candidates offers the ways in, and the assistant strip', async () => {
    const onAsk = vi.fn();
    show(base, { onAsk });
    expect(
      screen.getByText(
        'Add CVs here, or let candidates apply through the job link. All of them end in the same inbox.',
      ),
    ).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Drop CVs' })).toBeTruthy();
    expect(
      screen.getByText('PDF, Word, JPG or PNG, or a zip or folder of PDF and Word files, up to 1,000 at once.'),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Choose files' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Import an export' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Choose a file' }).getAttribute('href')).toBe('/app/jobs/j1/import/sheet');
    expect(screen.getByText('Add CVs from this chat')).toBeTruthy();
    expect(screen.getByText('Get a link to add CVs')).toBeTruthy();
    // AIV-P1-530: every suggestion does something; there is no email the assistant could read.
    expect(screen.queryByRole('button', { name: /last email/ })).toBeNull();
    // No CV yet: no progress card.
    expect(screen.queryByText(/Just scored|Reading|Done\./)).toBeNull();
    expect(screen.queryByRole('list', { name: 'Progress of each CV' })).toBeNull();
  });

  it('Scenario: Board tiles that are not built are not shown', () => {
    for (const view of [base, reading, done]) {
      show(view);
      expect(
        screen.queryByText(/From your ATS|Forward by email|Use the 21 sample CVs|Keep it open|Copy link/),
      ).toBeNull();
      cleanup();
    }
  });

  it('Scenario: Drop CVs: dropped files and chosen files both go to the Add CVs dialog', async () => {
    const onFiles = vi.fn();
    show(base, { onFiles });
    const cv = new File(['%PDF'], 'cv-sample-1.pdf', { type: 'application/pdf' });
    fireEvent.drop(screen.getByText('Drop all the CVs here').closest('div[class*="border-dashed"]') as HTMLElement, {
      dataTransfer: { files: [cv] },
    });
    expect(onFiles).toHaveBeenCalledWith([cv]);
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    expect(input?.accept).toBe('.pdf,.docx');
    expect(input?.multiple).toBe(true);
    const picker = vi.spyOn(input as HTMLInputElement, 'click');
    screen.getByRole('button', { name: 'Choose files' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(picker).toHaveBeenCalled();
  });

  it('Scenario: Progress counts what was read, merged and found, each with its basis', () => {
    show({ ...reading, batch: { people: 19, merged: 2, matched: 0 } });
    expect(screen.getByRole('img', { name: '62% done' })).toBeTruthy();
    const status = screen.getByText('Reading 21 CVs…').closest('output');
    expect(status?.textContent).toBe('Reading 21 CVs…13 done');
    const steps = screen.getByRole('list', { name: 'Progress of each CV' });
    expect(steps.textContent).toContain('Read');
    expect(steps.textContent).toContain('Score against scoring guide');
    expect(steps.querySelector('[aria-current="step"]')?.textContent).toContain('Score against scoring guide');
    expect(kpi('CVs read').textContent).toContain('21');
    expect(kpi('People in the latest save').textContent).toContain('19');
    expect(kpi('People in the latest save').textContent).toContain('2 duplicates merged');
    expect(kpi('Scored so far').textContent).toContain('13');
    // Nothing counts evidence links yet: it says so, never 0 (AGENTS.md 1.7).
    expect(kpi('Evidence links found').textContent).toContain('Not yet available');
    expect(screen.getByRole('link', { name: 'Open the inbox' }).getAttribute('href')).toBe('/app/inbox');
    const scored = screen.getByRole('region', { name: 'Just scored' });
    expect([...scored.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      'Tarek Mansour57 of 100',
      'Sneha Kulkarni56 of 100',
      'Hala Saleh55 of 100',
      'Omar Al Suwaidi50 of 100',
      'Kristine Dela Cruz50 of 100',
    ]);
  });

  it('Scenario: CVs that need a person go to the inbox', () => {
    show({ ...reading, needLook: 2 });
    expect(screen.getByRole('link', { name: '2 need a look' }).getAttribute('href')).toBe('/app/inbox?view=needsLook');
  });

  it('Scenario: The done summary counts the suggestions and decides nothing', () => {
    show(done);
    expect(screen.getByText('Done. 21 CVs in 3 minutes.').closest('output')?.parentElement?.textContent).toContain(
      'Observed',
    );
    expect(screen.getByText('Ready to interview').parentElement?.textContent).toContain('3');
    // The lower buckets stay visible, and everyone stays in the ranking (AGENTS.md 1.5).
    expect(kpi('Needs evidence').textContent).toContain('10');
    expect(kpi('Needs evidence').textContent).toContain('6 maybes. Everyone stays in the ranking.');
    expect(screen.getByText('82 of 100')).toBeTruthy();
    expect(screen.getByText('Priya Nair')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'See the results' }).getAttribute('href')).toBe('/app/jobs/j1/candidates');
    // Nothing on the page contacts, moves or rejects anyone: its one button opens the file dialog.
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Choose files', 'Choose a folder']);
  });

  it('Scenario Outline: the scoring guide is not approved: CVs are taken in and scoring waits for it', () => {
    show({ ...base, stage: 'waiting', awaitingRubric: true, skills: null, received: 4 });
    expect(
      screen.getByText(
        'CVs are taken in and read now. Nobody is scored until the scoring guide is approved and you choose Assess fully.',
      ).parentElement?.textContent,
    ).toContain('4 CVs are in.');
    expect(screen.getByRole('link', { name: 'Open the scoring guide' }).getAttribute('href')).toBe(
      '/app/jobs/j1/rubric',
    );
    expect(
      screen.getByRole('list', { name: 'Progress of each CV' }).querySelector('[aria-current="step"]')?.textContent,
    ).toContain('Score against scoring guide');
    expect(screen.getByRole('button', { name: 'Choose files' })).toBeTruthy();
  });

  // Reviewer finding on #998: after a save the dialog closes onto the page, not its body.
  it('closing the dialog puts focus back on "Choose files", not the page body', async () => {
    const { rerender } = show(reading, { upload: { ...upload, open: true } });
    rerender(
      <IntlProvider {...intl}>
        <AddCvs view={reading} hrefs={hrefs} onFiles={() => {}} onFolder={() => {}} upload={upload} />
      </IntlProvider>,
    );
    // Radix returns focus on a timer after the dialog unmounts.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Choose files' })));
  });

  describe('AIV-P1-284: the newest save is summed up by the duplicate rule of the results page', () => {
    it('Scenario: The summary names possible matches in the workspace, with the way to the results page', () => {
      show({ ...done, batch: { people: 20, merged: 2, matched: 3 } });
      expect(screen.getByText(/^20 people/).textContent).toBe(
        '20 people · 2 merged in this batch · 3 possible duplicates to check',
      );
      expect(screen.getByRole('link', { name: '3 possible duplicates to check' }).getAttribute('href')).toBe(
        hrefs.results,
      );
    });

    it('with no possible match the line has no duplicate clause; merged CVs are counted', () => {
      show({ ...reading, batch: { people: 1, merged: 2, matched: 0 } });
      expect(screen.getByText('1 person · 2 merged in this batch')).toBeTruthy();
      expect(screen.queryByText(/possible duplicate/)).toBeNull();
    });

    it('AIV-P1-474: one match and nothing merged reads "4 people · 1 possible duplicate to check"', () => {
      show({ ...done, batch: { people: 4, merged: 0, matched: 1 } });
      expect(screen.getByText(/^4 people/).textContent).toBe('4 people · 1 possible duplicate to check');
    });

    it('no save yet, or no CV on the job: no line', () => {
      show(reading);
      expect(screen.queryByText(/^\d+ (person|people)/)).toBeNull();
      cleanup();
      show({ ...base, batch: { people: 1, merged: 0, matched: 0 } });
      expect(screen.queryByText(/^1 person/)).toBeNull();
    });
  });
});

describe('Scenario: "Add CVs from this chat" works and changes nothing without confirmation (AIV-P1-530)', () => {
  it('opens the Add CVs dialog, which previews and waits for the confirmation; nothing else is called', async () => {
    const calls: unknown[] = [];
    const onAsk = vi.fn();
    render(
      <IntlProvider {...intl}>
        <AddCvs
          view={base}
          hrefs={{ results: '/r' as Route, sheet: '/s' as Route, inbox: '/i' as Route, rubric: '/g' as Route }}
          onFiles={() => {}}
          onFolder={() => {}}
          onAsk={onAsk}
          upload={{ ...upload, onOpenChange: (open) => calls.push(open), onSubmit: () => calls.push('submit') }}
        />
      </IntlProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Add CVs from this chat' }));
    expect(calls).toEqual([true]);
    expect(onAsk).not.toHaveBeenCalled();
  });
});
