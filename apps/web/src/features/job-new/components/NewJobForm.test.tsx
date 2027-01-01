// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { nativeSelect } from '@credalent/ui/testing';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { initialNewJobState } from '../domain/jobNew.ts';
import { NewJobForm } from './NewJobForm.tsx';

afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const state = initialNewJobState('ai-llm-engineering');
const labels = {
  jobType: 'Job type',
  jobTypeCoverage: 'During the pilot, Credalent covers these 10 job types.',
  chooseJobType: 'Choose a job type',
  seniorityTrack: 'Seniority track',
  seniorityNotSet: 'Not set',
  seniorityHint: 'Shapes the proposed levels only.',
  seniorityLevel: 'Seniority',
  chooseLevel: 'Choose a level',
  steps: 'Steps',
  stepList: ['Paste', 'Review', 'Open'],
  paste: { workModes: {} },
  submit: 'Draft competencies',
  cancel: 'Cancel',
  save: 'Save',
  close: 'Close',
  restored: 'We restored what you typed.',
  startAgain: 'Start again',
  saveDraft: 'Save draft',
  unsaved: 'Unsaved changes',
  draftSaved: 'Draft kept in this browser tab.',
  leaveTitle: 'Leave without saving?',
  leaveBody: 'What you typed is not saved.',
  stay: 'Stay',
  leave: 'Leave',
  redraft: {},
  errors: { seniority: 'Choose a level for this track.' },
} as unknown as ComponentProps<typeof NewJobForm>['labels'];

// A form of the right shape; the labels the test does not read are left undefined.
const show = (over: Partial<ComponentProps<typeof NewJobForm>> = {}) =>
  render(
    <IntlProvider {...intl}>
      <NewJobForm
        state={state}
        action={vi.fn()}
        pending={false}
        errors={{}}
        onDraft={vi.fn()}
        replacing={null}
        onConfirmRedraft={vi.fn()}
        onCancelRedraft={vi.fn()}
        onSaving={() => true}
        rubric=""
        skills=""
        seniorityLevel=""
        onSeniorityLevelChange={vi.fn()}
        extract
        detailsNeeded
        detailsNotice={null}
        salaryNotRead={false}
        onFile={vi.fn()}
        fileMessage={null}
        reading={false}
        drafting={false}
        drafted={false}
        detailsOpen={false}
        onDetailsOpenChange={vi.fn()}
        title=""
        onTitleChange={vi.fn()}
        draftSection={null}
        jobType=""
        onJobTypeChange={vi.fn()}
        seniorityTrack=""
        onSeniorityTrackChange={vi.fn()}
        seniority={[]}
        onInput={vi.fn()}
        restored={false}
        onStartAgain={vi.fn()}
        onSaveDraft={vi.fn()}
        draftSaved={false}
        draftNotKept={false}
        closeDay=""
        leaving={false}
        onStay={vi.fn()}
        onLeave={vi.fn()}
        dirty={false}
        draftHelp="Choose Draft competencies. Credalent reads the description."
        onCancel={vi.fn()}
        discardOpen={false}
        onDiscardOpenChange={vi.fn()}
        onDiscard={vi.fn()}
        jobTypes={[]}
        hiringOwners={[]}
        clients={null}
        labels={labels}
        {...over}
      />
    </IntlProvider>,
  );

describe('Feature: Add a job is plain (AIV-P1-382)', () => {
  it.each(['Paste', 'Review', 'Open'])('Scenario Outline: step %s is named', (name) => {
    show();
    expect(screen.getByText(name)).toBeTruthy();
  });

  it('Scenario: Help above the action: the help comes before the verb button in the page', () => {
    show();
    const help = screen.getByText(/Choose Draft competencies/);
    const button = screen.getByRole('button', { name: 'Draft competencies' });
    expect(help.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(button.getAttribute('aria-describedby')).toBe(help.id);
  });

  // SAFETY: mutation check: drew the Discard button unconditionally -> the untouched-form case failed (it was there)
  it('Scenario: Discard only after editing: untouched has none, a typed form has it', () => {
    const { unmount } = show();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    unmount();
    show({ dirty: true });
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
  });
});

describe('Feature: Add a job never loses my work (AIV-P1-481)', () => {
  it('Scenario: A refresh restores the draft: the notice offers Start again', () => {
    const onStartAgain = vi.fn();
    show({ restored: true, onStartAgain });
    expect(screen.getByText('We restored what you typed.', { exact: false }).closest('output')).toBeTruthy();
    screen.getByRole('button', { name: 'Start again' }).click();
    expect(onStartAgain).toHaveBeenCalledOnce();
  });

  it('Scenario: Leaving with unsaved work asks first, with the focus on Stay', () => {
    const onStay = vi.fn();
    show({ leaving: true, onStay });
    const dialog = screen.getByRole('dialog', { name: 'Leave without saving?' });
    expect(dialog.textContent).toContain('What you typed is not saved.');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Stay' }));
    screen.getByRole('button', { name: 'Stay' }).click();
    expect(onStay).toHaveBeenCalled();
  });
});

describe('Feature: Save draft (AIV-P1-507)', () => {
  it('is drawn once something was typed, runs the keep, and says where the draft is', () => {
    const onSaveDraft = vi.fn();
    const action = vi.fn();
    show({ dirty: true, onSaveDraft, draftSaved: true, action });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(onSaveDraft).toHaveBeenCalledOnce();
    expect(action).not.toHaveBeenCalled();
    expect(screen.getByText('Draft kept in this browser tab.')).toBeTruthy();
  });

  it('is not drawn before anything is typed', () => {
    show();
    expect(screen.queryByRole('button', { name: 'Save draft' })).toBeNull();
  });
});

const role = (value: string, label: string, family: string | null) => ({
  value,
  label,
  optionLabel: label,
  family,
  evidence: '',
  starters: [],
  deprecated: false,
});
const levels = () =>
  screen
    .getAllByRole('option', { hidden: true })
    .filter((o) => o.closest('select')?.name === 'seniorityLevel' && !(o as HTMLOptionElement).disabled)
    .map((o) => o.textContent);

describe('Feature: Job families, roles and seniority (AIV-P1-556)', () => {
  const seniority = [
    {
      value: 'individual',
      label: 'Individual contributor',
      levels: ['Entry', 'Junior', 'Mid', 'Senior', 'Staff', 'Principal'].map((l) => ({
        value: l.toLowerCase(),
        label: l,
      })),
    },
    {
      value: 'management',
      label: 'Management',
      levels: ['Lead', 'Manager', 'Senior manager', 'Director'].map((l) => ({
        value: l.toLowerCase().replace(' ', '_'),
        label: l,
      })),
    },
  ];
  it('Scenario: A role belongs to a family: the job type list groups each role under its family', () => {
    show({
      jobTypes: [
        role('applied_ai', 'Applied AI engineer', 'AI and LLM engineering'),
        role('loose', 'Loose role', null),
      ],
    });
    const group = screen.getByRole('group', { name: 'AI and LLM engineering', hidden: true });
    expect(group.textContent).toContain('Applied AI engineer');
    expect(
      screen
        .getAllByRole('option', { name: 'Loose role', hidden: true })
        .every((option) => option.closest('optgroup') === null),
    ).toBe(true);
  });

  it.each([
    ['individual', ['Entry', 'Junior', 'Mid', 'Senior', 'Staff', 'Principal']],
    ['management', ['Lead', 'Manager', 'Senior manager', 'Director']],
  ])('Scenario Outline: the %s track offers only its own levels', (track, expected) => {
    show({ seniority, seniorityTrack: track });
    expect(levels()).toEqual(expected);
  });

  it('offers no level until a track is chosen, and says a level is missing', () => {
    const onTrack = vi.fn();
    const { unmount } = show({ seniority, onSeniorityTrackChange: onTrack });
    expect(screen.queryByLabelText('Seniority')).toBeNull();
    fireEvent.change(nativeSelect(screen.getByLabelText(/Seniority track/)), { target: { value: 'management' } });
    expect(onTrack).toHaveBeenCalledWith('management');
    unmount();
    show({ seniority, seniorityTrack: 'management', errors: { seniority: true }, drafted: true });
    expect(screen.getByLabelText('Seniority').getAttribute('aria-invalid')).toBe('true');
    // AIV-P1-689: the first field to fix takes the focus, not the summary at the top.
    // SAFETY: mutation check: removed `ref={focusFirstInvalid}` -> this test failed
    expect(document.activeElement?.getAttribute('aria-invalid')).toBe('true');
  });
});

describe('Feature: Add a job says the pilot covers its job types (AIV-P1-154)', () => {
  it('Scenario: The statement is shown under the Job type select, and the select is described by it', () => {
    show();
    expect(screen.getByText(labels.jobTypeCoverage).id).toBe('job-new-type-coverage');
    expect(screen.getByRole('combobox', { name: 'Job type' }).getAttribute('aria-describedby')).toContain(
      'job-new-type-coverage',
    );
  });
});

describe('AIV-P1-E23: an empty description', () => {
  it('is marked at the box, with the reason read with it', () => {
    show({
      descriptionMissing: true,
      labels: { ...labels, description: 'Job description', errors: { description: 'Paste the job description.' } },
    } as Partial<ComponentProps<typeof NewJobForm>>);
    const box = screen.getByLabelText('Job description');
    expect(box.getAttribute('aria-invalid')).toBe('true');
    const error = document.getElementById(box.getAttribute('aria-describedby')?.split(' ').at(-1) ?? '');
    expect(error?.textContent).toBe('Paste the job description.');
  });
});

describe('Feature: Add a job asks before it throws work away', () => {
  it('"Add your notes" opens the notes and gives them the focus', async () => {
    show({ labels: { ...labels, paste: { ...labels.paste, addNotes: 'Add your notes', notes: 'Your notes' } } });
    await userEvent.click(screen.getByRole('button', { name: 'Add your notes' }));
    expect(document.activeElement).toBe(screen.getByLabelText('Your notes'));
  });

  it('the Discard dialog keeps the page on "Keep editing" and discards only on "Discard job"', async () => {
    const onDiscard = vi.fn();
    const onDiscardOpenChange = vi.fn();
    show({
      dirty: true,
      discardOpen: true,
      onDiscard,
      onDiscardOpenChange,
      labels: { ...labels, discardTitle: 'Discard this job?', discard: 'Discard job', keepEditing: 'Keep editing' },
    });
    const dialog = within(screen.getByRole('dialog', { name: 'Discard this job?' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Keep editing' }));
    expect(onDiscardOpenChange).toHaveBeenCalledWith(false);
    expect(onDiscard).not.toHaveBeenCalled();
    await userEvent.click(dialog.getByRole('button', { name: 'Discard job' }));
    expect(onDiscard).toHaveBeenCalledOnce();
  });

  it('a save with no title says so at the field', () => {
    show({
      drafted: true,
      errors: { title: true },
      labels: { ...labels, errors: { ...labels.errors, title: 'Add a job title.' } },
    });
    expect(screen.getByRole('alert', { hidden: true }).textContent).toBe('Add a job title.');
  });
});

// AIV-P1-761: Add a job's buttons are in the page's bottom bar. "Save draft" stays: it keeps an unfinished job.
describe('the bottom bar', () => {
  it('once competencies are drafted, holds Cancel, Save draft and Save in that order, and says "Unsaved changes"', () => {
    show({ drafted: true, dirty: true });
    const bar = document.querySelector('[data-page-bar]') as HTMLElement;
    expect(
      within(bar)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Cancel', 'Save draft', 'Save']);
    expect(within(bar).getByRole('status').textContent).toBe('Unsaved changes');
    // The submit is outside the form's markup but names it, so it still submits it.
    const save = within(bar).getByRole('button', { name: 'Save' });
    expect(save.getAttribute('type')).toBe('submit');
    expect(document.getElementById(save.getAttribute('form') ?? '')?.tagName).toBe('FORM');
  });

  it('has no bar until something is typed or drafted', () => {
    show({ drafted: false, dirty: false });
    expect(document.querySelector('[data-page-bar]')).toBeNull();
  });
});

// AIV-P1-775 (F4): the status region is there before drafting, so a screen reader hears the words arrive.
describe('Scenario: Drafting says how long it may take', () => {
  const words = 'This usually takes about a minute.';
  const timed = { ...labels, draftingTime: words, drafting: 'Drafting competencies…' };
  it('says it only while drafting, in a status region', () => {
    show({ labels: timed });
    expect(screen.queryByText(words)).toBeNull();
    cleanup();
    show({ labels: timed, drafting: true });
    expect(screen.getByText(words).closest('output')).not.toBeNull();
  });
});

// AIV-P1-775 (F9). SAFETY: mutation check: PastCloseNote not drawn by CloseDayField -> this test failed
describe('Scenario: A past close date is pointed out', () => {
  it('says applications would already be closed as soon as the day is entered, and not for a day to come', () => {
    show({ drafted: true, detailsOpen: true });
    const close = screen.getByLabelText(/Applications close/);
    const warning = /Applications would already be closed/;
    fireEvent.input(close, { target: { value: '2020-01-31' } });
    expect(screen.getByText(warning)).toBeTruthy();
    fireEvent.input(close, { target: { value: '2999-01-31' } });
    expect(screen.queryByText(warning)).toBeNull();
  });
});

// QA 1 Jan 2027, R11: the reason a draft failed stood in the side panel, off the screen.
describe('Scenario: A failed draft is visible where it was asked for (AIV-P1-800)', () => {
  const failure = 'Credalent could not draft competencies. You can try again or add them yourself.';
  // SAFETY: mutation check: dropped `ref={intoView}` -> this test failed
  it('says why beside "Draft competencies", and brings it into view', () => {
    const scrolled = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrolled;
    show({ draftFailure: failure });
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBe(failure);
    expect(alert.closest('form')).toBe(screen.getByRole('button', { name: 'Draft competencies' }).closest('form'));
    expect(scrolled.mock.contexts).toEqual([alert]);
  });

  it('is gone while the next draft runs', () => {
    show({ draftFailure: failure, drafting: true });
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
