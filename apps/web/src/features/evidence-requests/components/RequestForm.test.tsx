// @vitest-environment jsdom
import type { RequestQuestion } from '@credalent/evidence';
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { QuestionEditorView, QuestionFormView, WordingView } from '../domain/questions.ts';
import { ItemWording, QuestionEditor } from './RequestForm.tsx';

// AIV-P2-163: the question editor and the per-item wording edit, with plain props. The controller's save path with real
// fields is useRequestFormController.test.tsx.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const question = (n: number, over: Partial<RequestQuestion> = {}): RequestQuestion => ({
  id: `q${n}`,
  type: 'short_text',
  label: `Question ${n}`,
  help: null,
  required: n === 1,
  options: [],
  competencyId: null,
  task: null,
  minutes: null,
  aiPolicy: null,
  ...over,
});
const register = ((name: string) => ({
  name,
  onChange: vi.fn(),
  onBlur: vi.fn(),
  ref: vi.fn(),
})) as unknown as QuestionFormView['register'];
const form = (over: Partial<QuestionFormView> = {}): QuestionFormView => ({
  register,
  errors: {},
  type: 'short_text',
  options: ['', ''],
  minutes: '30',
  aiPolicy: 'allowed_with_disclosure',
  onAddOption: vi.fn(),
  onRemoveOption: vi.fn(),
  onMinutes: vi.fn(),
  onAiPolicy: vi.fn(),
  onSubmit: vi.fn(),
  onCancel: vi.fn(),
  ...over,
});
const editor = (over: Partial<QuestionEditorView> = {}): QuestionEditorView => ({
  questions: [],
  competencies: [{ id: 'c1', name: 'LLM evaluation' }],
  editing: null,
  adding: false,
  form: form(),
  status: null,
  onAdd: vi.fn(),
  onEdit: vi.fn(),
  onMove: vi.fn(),
  onRemove: vi.fn(),
  ...over,
});
const show = (view: QuestionEditorView) =>
  render(
    <IntlProvider {...intl}>
      <QuestionEditor editor={view} />
    </IntlProvider>,
  );

describe('QuestionEditor', () => {
  it('lists the saved questions with their type and whether required, each with named buttons', () => {
    const view = editor({
      questions: [question(1), question(2, { type: 'work_sample', label: 'Design an eval', minutes: 30 })],
    });
    show(view);
    expect(screen.getByText('1. Question 1')).toBeTruthy();
    expect(screen.getByText('Short answer · Required')).toBeTruthy();
    expect(screen.getByText(/Work sample · Optional · Suggested time: 30 minutes/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Move question 1 up' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Move question 1 down' }));
    expect(view.onMove).toHaveBeenCalledWith('q1', 1);
    fireEvent.click(screen.getByRole('button', { name: 'Remove question 2' }));
    expect(view.onRemove).toHaveBeenCalledWith('q2');
    fireEvent.click(screen.getByRole('button', { name: 'Edit question 1' }));
    expect(view.onEdit).toHaveBeenCalledWith('q1');
  });

  it('offers no 16th question', () => {
    show(editor({ questions: Array.from({ length: 15 }, (_, i) => question(i + 1)) }));
    expect((screen.getByRole('button', { name: 'Add a question' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('a work sample asks for the competency, title, task, suggested time and AI use, under the burden note', () => {
    show(editor({ editing: 'new', adding: true, form: form({ type: 'work_sample' }) }));
    expect(
      screen.getByText(
        'Keep it short and about this job. Never ask for unpaid production work or another employer’s code.',
      ),
    ).toBeTruthy();
    expect(screen.getByLabelText('Competency')).toBeTruthy();
    expect(screen.getByLabelText('Title')).toBeTruthy();
    expect(screen.getByLabelText('Task')).toBeTruthy();
    expect(within(screen.getByRole('radiogroup', { name: 'Suggested time' })).getAllByRole('radio')).toHaveLength(3);
    expect(screen.getByRole('radio', { name: 'AI use: allowed. Tell us what you used it for.' })).toBeTruthy();
    expect(screen.queryByLabelText('Help text (optional)')).toBeNull();
  });

  it('a choice lists its options; a rule broken is said in words, never by its code', () => {
    const f = form({ type: 'single_choice', errors: { options: { type: 'custom', message: 'options_min' } } });
    show(editor({ editing: 'new', adding: true, form: f }));
    expect(screen.getByLabelText('Option 1')).toBeTruthy();
    expect(screen.getByText('Give at least 2 options.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add an option' }));
    expect(f.onAddOption).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Save question' }));
    expect(f.onSubmit).toHaveBeenCalled();
  });

  it("the server's refusal: a request holds at most 15 questions", () => {
    show(editor({ status: 'questions_max' }));
    expect(screen.getByText('A request holds at most 15 questions.')).toBeTruthy();
  });
});

const wording = (over: Partial<WordingView> = {}): WordingView => ({
  editing: null,
  draft: '',
  status: null,
  onEdit: vi.fn(),
  onChange: vi.fn(),
  onSave: vi.fn(),
  onCancel: vi.fn(),
  onAskFor: vi.fn(),
  ...over,
});

describe('ItemWording', () => {
  const item = {
    key: 'c1',
    kind: 'ask' as const,
    name: 'LLM evaluation',
    text: 'An eval someone can run.',
    worded: false,
  };
  const showItem = (w: WordingView, i = item) =>
    render(
      <IntlProvider {...intl}>
        <ItemWording n={1} item={i} wording={w} />
      </IntlProvider>,
    );

  it('shows the ask as the candidate sees it, and "Edit wording" opens the labelled field', () => {
    const w = wording();
    showItem(w);
    expect(screen.getByText('We would like to see work for LLM evaluation: An eval someone can run.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit the wording of item 1' }));
    expect(w.onEdit).toHaveBeenCalledWith('c1', 'An eval someone can run.');
  });

  it('"What to ask for" saves the choice at once; "Any work" clears it (AIV-P1-561)', () => {
    const w = wording();
    showItem(w);
    // The shared Select: its real <select> stands beside the button that carries the label.
    const ask = screen.getByLabelText('What to ask for, item 1').parentElement?.querySelector('select') as HTMLElement;
    fireEvent.change(ask, { target: { value: 'take_home' } });
    expect(w.onAskFor).toHaveBeenLastCalledWith('c1', 'take_home');
    fireEvent.change(ask, { target: { value: '' } });
    expect(w.onAskFor).toHaveBeenLastCalledWith('c1', null);
  });

  it('while editing, saves or cancels; a reworded item says so in words', () => {
    const w = wording({ editing: 'c1', draft: 'A link to your eval set.' });
    showItem(w);
    fireEvent.change(screen.getByLabelText('Wording the candidate sees for item 1'), { target: { value: 'x' } });
    expect(w.onChange).toHaveBeenCalledWith('x');
    fireEvent.click(screen.getByRole('button', { name: 'Save wording' }));
    expect(w.onSave).toHaveBeenCalled();
    cleanup();
    showItem(wording(), { ...item, text: 'A link to your eval set.', worded: true });
    expect(screen.getByText('Reworded by you')).toBeTruthy();
  });
});
