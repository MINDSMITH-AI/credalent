// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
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
  steps: 'Steps',
  stepList: ['1. Describe', '2. Draft', '3. Review', '4. Approve'],
  submit: 'Draft competencies',
  cancel: 'Discard',
  redraft: {},
  errors: {},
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
        drafting={false}
        drafted={false}
        detailsOpen={false}
        onDetailsOpenChange={vi.fn()}
        title=""
        onTitleChange={vi.fn()}
        draftSection={null}
        jobType=""
        onJobTypeChange={vi.fn()}
        onInput={vi.fn()}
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
  it.each(['1. Describe', '2. Draft', '3. Review', '4. Approve'])('Scenario Outline: step %s is named', (name) => {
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
    expect(screen.queryByRole('button', { name: 'Discard' })).toBeNull();
    unmount();
    show({ dirty: true });
    expect(screen.getByRole('button', { name: 'Discard' })).toBeTruthy();
  });
});
