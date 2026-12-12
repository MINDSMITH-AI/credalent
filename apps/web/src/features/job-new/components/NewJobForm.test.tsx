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
  stepList: ['Job', 'Competencies', 'Approve scoring guide', 'Publish'],
  stepDone: 'done',
  theJob: 'The job',
  agentPrompt: 'Ask Credalent, or let your agent do it',
  agentDraft: 'Draft this job from a description',
  submit: 'Draft competencies',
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
        draftHelp="Choose Draft competencies. Credalent reads the description."
        discardOpen={false}
        onDiscardOpenChange={vi.fn()}
        onDiscard={vi.fn()}
        jobTypes={[]}
        hiringOwners={[]}
        clients={null}
        labels={labels}
        onAsk={null}
        {...over}
      />
    </IntlProvider>,
  );

describe('Feature: Add a job follows its steps (AIV-P1-382, AIV-P1-507)', () => {
  it.each(['Job', 'Competencies', 'Approve scoring guide', 'Publish'])('Scenario Outline: step %s is named', (name) => {
    show();
    expect(screen.getByText(name)).toBeTruthy();
  });

  it('Scenario: Job is the current step until there is a draft, then Competencies', () => {
    const { unmount } = show();
    expect(screen.getByText('Job').closest('li')?.getAttribute('aria-current')).toBe('step');
    unmount();
    show({ drafted: true });
    expect(screen.getByText('Competencies').closest('li')?.getAttribute('aria-current')).toBe('step');
  });

  it('Scenario: the fields come in the artboard order, title first', () => {
    const { container } = show();
    const title = container.querySelector('#job-new-title');
    const type = container.querySelector('#job-new-type');
    expect(title?.compareDocumentPosition(type as Element)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('Scenario: Help above the action: the help comes before the verb button in the page', () => {
    show();
    const help = screen.getByText(/Choose Draft competencies/);
    const button = screen.getByRole('button', { name: 'Draft competencies' });
    expect(help.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(button.getAttribute('aria-describedby')).toBe(help.id);
  });
});
