// @vitest-environment jsdom
import type { PortalView } from '@credalent/evidence';
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PortalModel, QuestionState } from '../domain/portal.ts';
import { QuestionCard } from './PortalQuestions.tsx';

// AIV-P2-163: the recruiter's questions on the upload page, with real labels and 44 px fields. Synthetic cast only.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

type Question = PortalView['questions'][number];
const question = (over: Partial<Question>): Question => ({
  id: 'q1',
  type: 'short_text',
  label: 'Which Gulf Arabic dialects have you evaluated?',
  help: null,
  required: true,
  options: [],
  competencyId: null,
  task: null,
  minutes: null,
  aiPolicy: null,
  competencyName: null,
  ...over,
});
const state = (over: Partial<QuestionState> = {}): QuestionState => ({
  text: '',
  number: '',
  yes: null,
  choices: [],
  link: '',
  declined: false,
  aiUse: '',
  fileId: null,
  upload: { phase: 'idle' },
  tooLarge: false,
  ...over,
});
const show = (q: Question, s = state(), over: Partial<PortalModel> = {}) => {
  const onQuestion = vi.fn();
  render(
    <IntlProvider {...intl}>
      <QuestionCard
        n={3}
        question={q}
        state={s}
        model={{ preview: false, accept: '.pdf', onQuestion, onQuestionFile: vi.fn(), ...over } as PortalModel}
      />
    </IntlProvider>,
  );
  return onQuestion;
};

describe('QuestionCard', () => {
  it('a short answer: numbered after the items, marked Required, a labelled 44 px field', () => {
    const onQuestion = show(question({}));
    expect(
      screen.getByRole('heading', { name: /3\. Which Gulf Arabic dialects have you evaluated\? Required/ }),
    ).toBeTruthy();
    const field = screen.getByLabelText('Your answer');
    expect(field.className).toContain('min-h-11');
    fireEvent.change(field, { target: { value: 'Gulf' } });
    expect(onQuestion).toHaveBeenCalledWith('q1', { text: 'Gulf' });
  });

  it('a yes or no, and a multiple choice, take radios and checkboxes', () => {
    const onYes = show(question({ type: 'yes_no', label: 'Can you start in January?', required: false }));
    expect(screen.getByText('Optional')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Yes' }));
    expect(onYes).toHaveBeenCalledWith('q1', { yes: true });
    cleanup();
    const onChoice = show(
      question({ type: 'multiple_choice', options: ['Gulf', 'Levantine'] }),
      state({ choices: ['Levantine'] }),
    );
    fireEvent.click(screen.getByRole('checkbox', { name: 'Gulf' }));
    expect(onChoice).toHaveBeenCalledWith('q1', { choices: ['Gulf', 'Levantine'] });
  });

  it('a work sample shows the task, the suggested time and the AI-use policy, and "I cannot do this" costs nothing', () => {
    const onQuestion = show(
      question({
        type: 'work_sample',
        label: 'Design an eval for a merchant assistant',
        competencyId: 'c',
        competencyName: 'LLM evaluation',
        task: 'Write the first ten cases.',
        minutes: 30,
        aiPolicy: 'allowed_with_disclosure',
      }),
    );
    expect(screen.getByText('Work sample for LLM evaluation')).toBeTruthy();
    expect(screen.getByText('Suggested time: 30 minutes')).toBeTruthy();
    expect(screen.getByText('AI use: allowed. Tell us what you used it for.')).toBeTruthy();
    expect(screen.getByLabelText('Which AI did you use, and for what?')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Upload a file' })).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'I cannot do this' }));
    expect(onQuestion).toHaveBeenCalledWith('q1', { declined: true });
    expect(screen.getByText(/costs you nothing/)).toBeTruthy();
  });

  it('declined, the work sample takes no answer; in the recruiter preview nothing can be typed', () => {
    show(
      question({ type: 'work_sample', competencyId: 'c', task: 'T', minutes: 15, aiPolicy: 'not_allowed' }),
      state({ declined: true }),
    );
    expect((screen.getByLabelText(/Your answer/) as HTMLTextAreaElement).disabled).toBe(true);
    expect(screen.queryByLabelText('Which AI did you use, and for what?')).toBeNull();
    cleanup();
    show(question({}), state(), { preview: true });
    expect((screen.getByLabelText('Your answer') as HTMLInputElement).disabled).toBe(true);
  });
});
