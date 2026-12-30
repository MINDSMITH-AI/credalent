// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { chooseOption, nativeSelect } from '@credalent/ui/testing';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import type { ComponentProps } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CATALOGUE_V1 } from '@/test/catalogue-v1.ts';
import { NewJobForm } from './components/NewJobForm.tsx';
import { withCloseDay } from './domain/closeDay.ts';
import type { DraftResult } from './domain/draft.ts';
import { factsToValues } from './domain/jobFacts.ts';
import { useNewJobController } from './hooks/useNewJobController.ts';
import { useUnsavedJobController } from './hooks/useUnsavedJobController.ts';

// AIV-P1-775: the job card with its real controllers: what the description stated shows, errors go and "Save draft" is
// told truthfully. Synthetic job text only.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock('./services/addJob.ts', () => ({ addJob: vi.fn() }));
vi.mock('./services/readJobDescription.ts', () => ({ readJobDescription: vi.fn() }));

afterEach(() => {
  cleanup();
  sessionStorage.clear();
});
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const description = 'Hybrid. AED 30000 a month. On call. Applications close on 31 Jan 2027.';
const read: DraftResult = {
  status: 'needsJobType',
  details: {
    status: 'read',
    values: withCloseDay(
      {
        workMode: 'hybrid',
        ...Object.fromEntries(
          Object.entries(
            factsToValues({
              salary: { minMinor: 3_000_000, maxMinor: 3_000_000, currency: 'AED', period: 'month' },
              startDate: '31 Jan 2027',
              other: [{ label: 'on_call', value: 'One week in six' }],
            }),
          ).filter(([, value]) => value),
        ),
      },
      description,
    ),
  },
};

const labels = {
  steps: 'Steps',
  stepList: ['Paste', 'Review', 'Open'],
  theJob: 'The job',
  submit: 'Draft competencies',
  jobType: 'Job type',
  paste: {
    choose: 'Choose a PDF or Word file',
    addNotes: 'Add notes',
    workMode: 'Work mode',
    workModeNotStated: 'Not stated',
    workModes: { on_site: 'On-site', hybrid: 'Hybrid', remote: 'Remote' },
  },
  title: 'Job title',
  description: 'Job description',
  optional: '(optional)',
  cancel: 'Cancel',
  saveDraft: 'Save draft',
  draftSaved: 'Draft kept in this browser tab.',
  draftNotKept: 'This browser could not keep your draft.',
  editDetails: 'Edit job details',
  unsaved: 'Unsaved changes',
  redraft: {},
  errors: { title: 'Add a job title.' },
} as unknown as ComponentProps<typeof NewJobForm>['labels'];

function AddJob({ drafted = false, result = read }: { drafted?: boolean; result?: DraftResult }) {
  const job = useNewJobController('', CATALOGUE_V1, 'w1:u1');
  const unsaved = useUnsavedJobController({
    scope: 'w1:u1',
    unsaved: job.dirty,
    values: job.values,
    kept: { rows: [], typed: [], skills: [], industry: null, drafted: null, copiedFrom: null },
    restoreValues: job.restore,
    restoreRows: vi.fn(),
    onReset: vi.fn(),
  });
  return (
    <>
      <button type="button" onClick={() => job.onDraftResult(result)}>
        Read the details
      </button>
      <NewJobForm
        {...job}
        {...unsaved}
        closeDay={job.values.applicationsCloseOn}
        labels={labels}
        errors={drafted ? {} : job.fieldErrors({ title: true })}
        fileMessage={null}
        detailsNotice={null}
        detailsNeeded
        onDraft={vi.fn()}
        replacing={null}
        onConfirmRedraft={vi.fn()}
        onCancelRedraft={vi.fn()}
        onSaving={() => true}
        rubric=""
        skills=""
        drafting={false}
        drafted={drafted}
        draftHelp=""
        draftSection={null}
        jobTypes={[]}
        hiringOwners={[]}
        clients={null}
        seniority={[]}
      />
    </>
  );
}

const bar = () => document.querySelector('[data-page-bar]') as HTMLElement;
const show = (props: Parameters<typeof AddJob>[0] = {}) =>
  render(
    <IntlProvider {...intl}>
      <AddJob {...props} />
    </IntlProvider>,
  );
const field = (name: string | RegExp) => screen.getByLabelText(name) as HTMLInputElement;

describe('Scenario: Values that are held are shown', () => {
  // SAFETY: mutation check: the change event not dispatched in onDraftResult -> this test failed (still "Not stated")
  it('shows the work mode, the pay period, the close day and on-call duty in words', async () => {
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Read the details' }));
    expect(screen.getByRole('combobox', { name: /Work mode/ }).textContent).toBe('Hybrid');
    expect(screen.getByRole('combobox', { name: 'Paid per' }).textContent).toBe('Month');
    expect(field(/Applications close/).value).toBe('2027-01-31');
    expect(field('Start date or notice').value).toBe('');
    expect(field(/Other stated facts/).value).toBe('On call: One week in six');
    expect((await axe.run(document.body, { rules: { region: { enabled: false } } })).violations).toEqual([]);
  });
});

describe('Scenario: A close day read from the text is seen before saving', () => {
  const past: DraftResult = {
    status: 'needsJobType',
    details: { status: 'read', values: withCloseDay({}, 'Applications close on 31 Jan 2020.') },
  };

  // SAFETY: mutation check: setDetailsOpen(true) removed from onDraftResult -> this test failed (the card stayed closed)
  it.each([
    ['a coming day', read, '2027-01-31', false],
    ['a day that has passed', past, '2020-01-31', true],
  ])('opens the collapsed card for %s', async (_, result, day, passed) => {
    show({ drafted: true, result });
    expect(field(/Applications close/).closest('[hidden]')).not.toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Read the details' }));
    expect(field(/Applications close/).value).toBe(day);
    expect(field(/Applications close/).closest('[hidden]')).toBeNull();
    expect(screen.queryAllByText(/This day has passed/).length > 0).toBe(passed);
  });

  // SAFETY: mutation check: the day and note removed from the row -> this test failed (nothing shown while folded)
  it.each([
    ['a day that has passed', past, 'Applications close 31 January 2020', true],
    ['a coming day', read, 'Applications close 31 January 2027', false],
  ])(
    'shows %s beside "Edit job details" when a second draft leaves the card folded',
    async (_, result, line, passed) => {
      show({ drafted: true, result });
      const draft = screen.getByRole('button', { name: 'Read the details' });
      await userEvent.click(draft);
      await userEvent.click(screen.getByRole('button', { name: 'Edit job details' }));
      await userEvent.click(draft);
      expect(field(/Applications close/).closest('[hidden]')).not.toBeNull();
      expect(screen.getByText(line).closest('[hidden]')).toBeNull();
      const warned = screen.queryAllByText(/This day has passed/).filter((note) => !note.closest('[hidden]'));
      expect(warned).toHaveLength(passed ? 1 : 0);
    },
  );
});

describe('Scenario Outline: An error goes when the field is fixed (Add a job)', () => {
  it('drops the title error as soon as a title is typed', async () => {
    show();
    expect(screen.getByRole('alert', { hidden: true }).textContent).toBe('Add a job title.');
    await userEvent.type(field('Job title'), 'Backend engineer');
    expect(screen.queryByText('Add a job title.')).toBeNull();
  });
});

describe('Scenario: Save draft is seen and truthful', () => {
  // SAFETY: mutation check: `input` not dispatched by Select -> this test failed (no "Unsaved changes" after the choice)
  it('says so beside the button, holds it in this tab, and says "Unsaved changes" again only after a change', async () => {
    show();
    await userEvent.type(field('Job title'), 'Backend engineer');
    expect(bar().textContent).toContain('Unsaved changes');
    const button = screen.getByRole('button', { name: 'Save draft' });
    await userEvent.click(button);
    expect(button.previousElementSibling?.textContent).toBe('Draft kept in this browser tab.');
    expect(bar().textContent).not.toContain('Unsaved changes');
    expect(sessionStorage.getItem('credalent.jobNew.draft:w1:u1:saved')).toContain('Backend engineer');
    expect(localStorage.length).toBe(0);

    const workMode = screen.getByRole('combobox', { name: /Work mode/ });
    await chooseOption(userEvent, workMode, 'remote');
    expect(nativeSelect(workMode).value).toBe('remote');
    expect(bar().textContent).toContain('Unsaved changes');
    expect(bar().textContent).not.toContain('Draft kept');
  });

  // SAFETY: mutation check: `write` answering true when setItem throws -> this test failed (said "Draft kept")
  it('says the browser could not keep it, and stays unsaved, when storage refuses', async () => {
    const refused = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    show();
    await userEvent.type(field('Job title'), 'Backend engineer');
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(bar().textContent).toContain('This browser could not keep your draft.');
    expect(bar().textContent).toContain('Unsaved changes');
    expect(bar().textContent).not.toContain('Draft kept');
    refused.mockRestore();
  });
});
