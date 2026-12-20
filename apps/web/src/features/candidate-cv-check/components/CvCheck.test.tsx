// @vitest-environment jsdom
import type { CheckId, CvCheckResult, CvJobMatch } from '@credalent/candidate-accounts';
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { chooseOption, nativeSelect } from '@credalent/ui/testing';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CvCheckModel, CvCheckState } from '../domain/cvCheck.ts';
import { CvCheck } from './CvCheck.tsx';

afterEach(cleanup); // Vitest globals are off, so Testing Library cannot register its own cleanup.

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const show = (patch: Partial<CvCheckModel> = {}) =>
  render(
    <IntlProvider {...intl}>
      <CvCheck
        jobs={[]}
        job={null}
        onJob={vi.fn()}
        file={null}
        state={{ phase: 'idle' }}
        onFile={vi.fn()}
        onRun={vi.fn()}
        {...patch}
      />
    </IntlProvider>,
  );
const file = new File(['x'], 'sara-cv.pdf');
const check = (id: CheckId, status: 'pass' | 'warn' | 'fail', params = {}) =>
  ({ id, status, params, category: 'layout', severity: 'medium' }) as const;
const result: CvCheckResult = {
  checks: [check('multi_column', 'fail', { pages: [1] }), check('images', 'pass')],
  rows: [
    { id: 'contact', fix: null },
    { id: 'dates', fix: null },
    { id: 'images', fix: null },
    { id: 'order', fix: { id: 'multi_column', status: 'fail' } },
  ],
  passed: 3,
};

describe('the free CV check (AIV-P3-010)', () => {
  it('says what happens to the CV, and runs only once a file is chosen', async () => {
    show();
    expect(
      screen.getByText('Your CV is used for this check only. It is not shared with any recruiter unless you apply.'),
    ).toBeDefined();
    expect(screen.getByRole('button', { name: 'Run the check' })).toHaveProperty('disabled', true);
    cleanup();
    const onRun = vi.fn();
    show({ file, onRun });
    await userEvent.click(screen.getByRole('button', { name: 'Run the check' }));
    expect(onRun).toHaveBeenCalledOnce();
  });

  it('while running says so and disables the button', () => {
    show({ file, state: { phase: 'running' } });
    expect(screen.getByText('Reading your CV…')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Run the check' })).toHaveProperty('disabled', true);
  });

  it.each([
    ['unreadable', 'We could not read this file. Try a PDF or Word file.'],
    ['limited', 'Too many checks. Wait a minute and try again.'],
    ['tooLarge', 'PDF or Word, up to 10 MB.'],
  ] as const)('on %s says why and shows no result', (error, words) => {
    show({ file, state: { phase: 'error', error } });
    expect(screen.getByRole('alert').textContent).toBe(words);
    expect(screen.queryByRole('heading', { name: 'Can software read it?' })).toBeNull();
  });

  it('shows four rows with a word each, and every check under "Show all checks" by keyboard', async () => {
    show({ file, state: { phase: 'done', result } });
    const panel = within(screen.getByRole('region', { name: 'Can software read it?' }));
    expect(panel.getByText('3 of 4 checks passed.')).toBeDefined();
    expect(within(panel.getAllByRole('list')[0] as HTMLElement).getAllByText('Pass')).toHaveLength(3);
    expect(panel.getByText('The two-column layout may be read out of order. A single column is safer.')).toBeDefined();
    const all = panel.getByRole('button', { name: 'Show all checks' });
    expect(all.getAttribute('aria-expanded')).toBe('false');
    all.focus();
    await userEvent.keyboard('{Enter}');
    expect(all.getAttribute('aria-expanded')).toBe('true');
    const columns = within(panel.getByText('Two columns').closest('li') as HTMLElement);
    expect(columns.getByText('Fail')).toBeDefined();
    expect(columns.getByText('On page 1. Use a single column so software reads each section in order.')).toBeDefined();
  });

  const jobs = [
    { slug: 'senior-ai-engineer-1', title: 'Senior AI Engineer' },
    { slug: 'qa-automation-engineer-2', title: 'QA Automation Engineer' },
  ];
  const match: CvJobMatch = {
    missing: ['kubernetes', 'payments'],
    writing: [
      { rule: 'weak_opener', excerpt: 'Responsible for the payments API' },
      { rule: 'no_outcome', excerpt: 'Improved checkout reliability' },
      { rule: 'repeated_opener', excerpt: 'Built the cache', word: 'Built', count: 3 },
    ],
    aid: 72,
  };

  it('offers each job under "Check against" and says which was chosen', async () => {
    const onJob = vi.fn();
    show({ jobs, job: 'senior-ai-engineer-1', onJob });
    expect(screen.getByText(/Free for one job at a time\./)).toBeDefined();
    const choice = screen.getByRole('combobox', { name: 'Check against' });
    expect(nativeSelect(choice)).toHaveProperty('value', 'senior-ai-engineer-1');
    await chooseOption(userEvent, choice, 'QA Automation Engineer');
    expect(onJob).toHaveBeenCalledWith('qa-automation-engineer-2');
  });

  it('shows the match aid with its basis, the missing words and each writing note with its fix', () => {
    show({ jobs, job: 'senior-ai-engineer-1', file, state: { phase: 'done', result: { ...result, match } } });
    const panel = within(screen.getByRole('region', { name: 'Your CV and Senior AI Engineer' }));
    for (const words of [
      'Match aid: 72 of 100',
      'Observed',
      'Observed from your CV text. A reading aid, not an assessment. Recruiters never see it.',
      'Words the job uses that your CV does not',
      'kubernetes',
      'Add one only if it is true for you.',
      'Starts with what you were near, not what you did',
      'No outcome: add a number if you have one',
      'Three bullets start with “Built”',
      'Responsible for the payments API',
      'Say what changed: a count, a time, a percentage or money.',
    ])
      expect(panel.getByText(words)).toBeDefined();
    expect(document.body.textContent).not.toMatch(/ATS score/i);
  });

  it.each([
    [[], 'No writing notes.'],
    [null, 'We found no lines of work to read. Writing notes need English bullet points under Experience or Projects.'],
  ])('with writing %j and nothing missing says so', (writing, words) => {
    const state: CvCheckState = { phase: 'done', result: { ...result, match: { missing: [], writing, aid: 90 } } };
    show({ jobs, job: 'senior-ai-engineer-1', file, state });
    expect(screen.getByText(words)).toBeDefined();
    expect(screen.getByText('Your CV uses every word we took from this job.')).toBeDefined();
  });

  it('says when the chosen job could not be checked', () => {
    show({ jobs, job: 'senior-ai-engineer-1', file, state: { phase: 'done', result } });
    expect(screen.getByText(/The check against this job is not available/)).toBeDefined();
    expect(screen.getByRole('region', { name: 'Can software read it?' })).toBeDefined();
  });

  it('has words for every status a check can fail with', () => {
    const words = (intl.messages as unknown as { cvCheck: { parse: Record<string, object>; names: object } }).cvCheck;
    // Each pair checks.ts and rows.ts can answer, other than pass.
    const pairs = {
      text_layer: ['fail'],
      garbled_glyphs: ['warn', 'fail'],
      text_coverage: ['warn', 'fail'],
      multi_column: ['fail'],
      tables: ['warn'],
      text_boxes: ['warn', 'fail'],
      header_footer_content: ['warn', 'fail'],
      images: ['warn'],
      page_count: ['warn'],
      contact_info: ['warn', 'fail'],
      section_headings: ['warn', 'fail'],
      dates: ['warn'],
      date_order: ['warn'],
    } satisfies Record<CheckId, string[]>;
    for (const [id, statuses] of Object.entries(pairs))
      expect(Object.keys(words.parse[id] ?? {}).toSorted(), id).toEqual(statuses.toSorted());
    expect(Object.keys(words.names).toSorted()).toEqual(Object.keys(pairs).toSorted());
  });
});
