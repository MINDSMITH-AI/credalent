// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { LiveTaskModel, TaskPage as TaskPageData, TaskPageModel } from '../domain/liveTask.ts';
import { LiveTaskPanel } from './LiveTaskPanel.tsx';
import { TaskPage } from './TaskPage.tsx';

// AIV-P2-056: the AI helper's allowance and unavailable lines, and the variant card's refusals, from plain props (the
// module proves when each state happens: tests/integration/src/live-task.test.ts). Synthetic values only.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const wrap = (node: ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);
const noop = () => {};

const page: TaskPageData = {
  jobTitle: 'Senior Product Manager, Payments',
  title: 'Fix the decline mix',
  scenario: 'Declines rose 4 points last week on one issuer.',
  options: null,
  code: null,
  aiPolicy: 'allowed_with_disclosure',
  minutes: 10,
  extraMinutes: 0,
  remainingMs: 600_000,
  opened: true,
  timeRequested: false,
  answer: '',
  answerFormat: 'text',
  disclosure: '',
  assistant: [{ prompt: 'Group these decline codes by cause', reply: 'Issuer refusals: 05.' }],
  allowanceUsed: false,
};
const taskModel = (over: Partial<TaskPageModel> = {}): TaskPageModel => ({
  page,
  answer: '',
  format: 'text',
  disclosure: '',
  remainingMs: 600_000,
  ended: null,
  saving: false,
  problem: null,
  onAnswer: noop,
  onFormat: noop,
  onDisclosure: noop,
  onSubmit: noop,
  onAskForTime: noop,
  prompt: 'Which code first?',
  assistant: 'idle',
  onPrompt: noop,
  onAsk: noop,
  ...over,
});

describe('Scenario Outline: The cost cap stops model calls (the page)', () => {
  it.each([
    ['the attempt used its allowance', { page: { ...page, allowanceUsed: true } }],
    ["the workspace's daily budget is spent", { assistant: 'allowance_used' as const }],
  ])('%s: the panel says so and takes no prompt', (_, over) => {
    wrap(<TaskPage model={taskModel(over)} />);
    expect(screen.getByText('You have used this task’s AI allowance. You can keep working without it.')).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Ask the AI helper' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: 'Send' })).toHaveProperty('disabled', true);
  });
});

const panel = (error: LiveTaskModel['error'], over: Partial<LiveTaskModel> = {}): LiveTaskModel => ({
  canReveal: true,
  mode: 'link',
  sendTo: { tasks: 'agreed', longer: false },
  sentNote: false,
  optionsText: '',
  onOptions: noop,
  competencies: [{ competencyId: 'c1', name: 'Debugging', guideTask: null }],
  tasks: [],
  preview: {
    title: 'Fix the decline mix',
    aiPolicy: 'allowed_with_disclosure',
    minutes: 10,
    scenario: 'Declines rose 4 points last week on one issuer.',
    source: { kind: 'guide', competencyId: 'c1' },
  },
  library: null,
  ownCode: null,
  error,
  link: null,
  saved: false,
  busy: false,
  variant: null,
  drafting: false,
  onReveal: noop,
  onPick: async () => {},
  onUse: noop,
  onOwnCode: async () => {},
  onWrite: noop,
  onExplain: noop,
  onChange: noop,
  onCancel: noop,
  onConfirm: async () => true,
  onSaveToLibrary: async () => {},
  onExtend: async () => {},
  onClose: async () => {},
  onVariant: async () => {},
  onOriginal: noop,
  ...over,
});

describe('Scenario: The model is unavailable', () => {
  it('the AI helper reads that it is unavailable, and the candidate keeps their prompt', () => {
    wrap(<TaskPage model={taskModel({ assistant: 'unavailable' })} />);
    expect(screen.getByText('The AI helper is unavailable right now. You can keep working without it.')).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Ask the AI helper' })).toHaveProperty('value', 'Which code first?');
  });

  it('a not-allowed task shows no AI helper', () => {
    wrap(<TaskPage model={taskModel({ page: { ...page, aiPolicy: 'not_allowed', assistant: [] } })} />);
    expect(screen.queryByRole('region', { name: /AI helper/ })).toBeNull();
  });

  it.each([
    ['variant_failed', 'Could not make a variant. Use the original or try again.'],
    ['variant_duplicate', 'Could not make a different variant. Edit the task or use the original.'],
  ] as const)('the variant card says %s in words, and the original stays to reveal', (error, words) => {
    wrap(<LiveTaskPanel model={panel(error)} />);
    expect(screen.getByRole('alert').textContent).toBe(words);
    expect(screen.getByRole('button', { name: 'Reveal and copy link' })).toBeTruthy();
  });
});

const shown = () =>
  within(screen.getByRole('region', { name: 'What the candidate will see' }))
    .getAllByRole('button')
    .map((button) => button.getAttribute('aria-label') ?? button.textContent);
const inMenu = async () => {
  await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
  return screen.getAllByRole('menuitem').map((item) => item.textContent);
};

describe('Scenario: The task preview’s actions fit its narrow card (AIV-P1-724)', () => {
  it('the primary keeps its words; the others are in the menu', async () => {
    const onVariant = vi.fn();
    wrap(<LiveTaskPanel model={panel(null, { onVariant })} />);
    expect(shown()).toEqual(['Cancel', 'More actions', 'Reveal and copy link']);
    expect(await inMenu()).toEqual(['Save to library', 'Make a variant for this candidate']);
    await userEvent.click(screen.getByRole('menuitem', { name: 'Make a variant for this candidate' }));
    expect(onVariant).toHaveBeenCalledOnce();
    cleanup();
    const variant = { title: 'Fix it', scenario: 'Declines rose.', quote: 'Declines rose', evidence: [] };
    wrap(<LiveTaskPanel model={panel(null, { variant })} />);
    expect(shown()).toEqual(['Cancel', 'More actions', 'Use this variant']);
    expect(await inMenu()).toEqual(['Make another', 'Use the original']);
  });

  it('while a variant is drafted the card says so in place of the menu', () => {
    wrap(<LiveTaskPanel model={panel(null, { busy: true, drafting: true })} />);
    expect(shown()).toEqual(['Cancel', 'Making a variant…', 'Reveal and copy link']);
  });
});

const own = (over: Partial<NonNullable<LiveTaskModel['preview']>> = {}) =>
  ({
    title: 'Cache it',
    scenario: '',
    aiPolicy: 'not_allowed',
    minutes: 10,
    source: { kind: 'own', competencyId: 'c1' },
    ...over,
  }) as LiveTaskModel['preview'];

const confirm = () => screen.getByRole('button', { name: 'Reveal and copy link' }) as HTMLButtonElement;

describe('Scenario: Write a live task (AIV-P1-784)', () => {
  it('is offered beside the library, and an empty library says so', async () => {
    const onWrite = vi.fn();
    wrap(<LiveTaskPanel model={panel(null, { preview: null, library: [], onWrite })} />);
    expect(screen.getByText(/Write one instead\.$/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Write a task' }));
    expect(onWrite).toHaveBeenCalledOnce();
  });

  it('takes the task’s words before it can go out, offers no variant or library, and has no axe violation', async () => {
    const onChange = vi.fn();
    const { container } = wrap(<LiveTaskPanel model={panel(null, { preview: own(), onChange })} />);
    expect(confirm().disabled).toBe(true);
    await userEvent.type(screen.getByLabelText('The task'), 'S');
    expect(onChange).toHaveBeenCalledWith({ scenario: 'S' });
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
    expect((await axe.run(container)).violations).toEqual([]);
    cleanup();
    wrap(<LiveTaskPanel model={panel(null, { preview: own({ scenario: 'Sketch a cache.' }) })} />);
    expect(confirm().disabled).toBe(false);
  });
});

describe('Scenario: Send a live challenge (AIV-P2-102)', () => {
  it('the live page offers "Send to candidate" and nothing to copy; a sent task reads so', () => {
    wrap(<LiveTaskPanel model={panel(null, { mode: 'send', sentNote: false })} />);
    expect(screen.getByRole('heading', { name: 'Live challenges' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send to candidate' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reveal and copy link' })).toBeNull();
    cleanup();
    wrap(<LiveTaskPanel model={panel(null, { mode: 'send', preview: null, sentNote: true })} />);
    expect(screen.getByText(/Sent to the candidate/)).toBeTruthy();
  });

  it.each([
    ['page_not_open', 'Send a task once the candidate has opened their interview page.'],
    ['task_open', 'Close the open task before sending another.'],
    ['no_task_consent', 'The candidate did not agree to live tasks.'],
    [
      'task_consent_unanswered',
      'The candidate has not been asked about live tasks yet, or has not answered. They are asked on their interview page.',
    ],
    ['warm_up_only', 'Send a written task on this competency first. A warm-up is never its only task.'],
  ] as const)('says %s in words', (error, words) => {
    wrap(<LiveTaskPanel model={panel(error, { mode: 'send', preview: null })} />);
    expect(screen.getByRole('alert').textContent).toBe(words);
  });

  it('says the extra time the candidate asked for, and for a candidate who did not agree offers no controls', () => {
    wrap(
      <LiveTaskPanel model={panel(null, { mode: 'send', preview: null, sendTo: { tasks: 'agreed', longer: true } })} />,
    );
    expect(screen.getByText('The candidate asked for extra time: challenges run 50% longer.')).toBeTruthy();
    cleanup();
    wrap(
      <LiveTaskPanel
        model={panel(null, { mode: 'send', preview: null, sendTo: { tasks: 'declined', longer: false } })}
      />,
    );
    expect(screen.getByText('The candidate did not agree to live tasks.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Preview task/ })).toBeNull();
  });

  it('Scenario: Not asked is not refused (AIV-P1-784): no answer says so, never "did not agree"', () => {
    wrap(
      <LiveTaskPanel
        model={panel(null, { mode: 'send', preview: null, sendTo: { tasks: 'unanswered', longer: false } })}
      />,
    );
    expect(
      screen.getByText(/^The candidate has not been asked about live tasks yet, or has not answered\./),
    ).toBeTruthy();
    expect(screen.queryByText(/did not agree/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Preview task/ })).toBeNull();
  });

  it('a warm-up on the panel reads "Warm-up · not counted"', () => {
    const task = {
      id: 't1',
      competencyId: 'c1',
      title: 'Which first?',
      scenario: 'Which check first?',
      aiPolicy: 'not_allowed' as const,
      minutes: 5,
      status: 'submitted' as const,
      seconds: 40,
      extraMinutes: 0,
      warmUp: true,
      timeRequested: false,
      answer: 'Check the issuer mix first',
      answerFormat: 'text' as const,
      disclosure: '',
      code: null,
      prompts: [],
    };
    wrap(<LiveTaskPanel model={panel(null, { mode: 'send', preview: null, tasks: [task] })} />);
    expect(screen.getByText('Warm-up · not counted')).toBeTruthy();
  });

  it('the candidate sees the sum of the extra time, and a warm-up as options with no answer box', () => {
    const options = ['Check the issuer mix first', 'Retrain the model'];
    wrap(
      <TaskPage
        model={taskModel({ page: { ...page, minutes: 10, extraMinutes: 5, options, aiPolicy: 'not_allowed' } })}
      />,
    );
    expect(screen.getByText('Suggested time: 15 minutes (includes extra time)')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Check the issuer mix first' })).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByText('A warm-up question. It is not counted in your assessment.')).toBeTruthy();
  });
});

// AIV-P2-103: the candidate explains their own lines. The server proves which lines it offers and stores
// (tests/integration/src/submit-scorecard.test.ts).
describe('Explain your own code', () => {
  const code = { path: 'eval/grader.py', startLine: 40, endLine: 42, excerpt: 'def grade(a):\n\n    return a.score' };
  const question = 'Why does the grader read the score here?';
  const file = { ...code, itemId: 'item-1', finding: 0, competencyId: 'c1', question };

  it('Scenario: Send a file: lists each cited file with its lines, competency and question, and previews the one chosen', () => {
    const onExplain = vi.fn();
    wrap(<LiveTaskPanel model={panel(null, { mode: 'send', preview: null, ownCode: [file], onExplain })} />);
    const list = within(screen.getByRole('region', { name: 'The candidate’s own files their evidence cites' }));
    expect(list.getByText(question)).toBeTruthy();
    expect(list.getByText('Probes Debugging')).toBeTruthy();
    fireEvent.click(list.getByRole('button', { name: 'Preview task: eval/grader.py · lines 40–42' }));
    expect(onExplain).toHaveBeenCalledExactlyOnceWith(file, 'Explain your own code');
  });

  it('says so when the evidence cites no credited file', () => {
    wrap(<LiveTaskPanel model={panel(null, { mode: 'send', preview: null, ownCode: [] })} />);
    expect(screen.getByText(/cites no lines from a repository credited to the candidate/)).toBeTruthy();
  });

  it('the preview shows the lines and "Send to candidate", with no variant, library or warm-up controls', () => {
    const preview = {
      title: 'Explain your own code',
      aiPolicy: 'not_allowed' as const,
      minutes: 5,
      scenario: question,
      code,
      source: { kind: 'explain_own_code' as const, itemId: 'item-1', finding: 0, question, competencyId: 'c1' },
    };
    wrap(<LiveTaskPanel model={panel(null, { mode: 'send', preview })} />);
    expect(screen.getByRole('region', { name: 'eval/grader.py · lines 40–42' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send to candidate' })).toBeTruthy();
    // The library and the variant are the menu's only items.
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Multiple-choice warm-up (optional)' })).toBeNull();
  });

  it('Scenario: The candidate reads the lines, numbered and read-only, in a named keyboard stop, from the page’s own data', () => {
    const fetched = vi.spyOn(globalThis, 'fetch');
    const { container } = wrap(
      <TaskPage model={taskModel({ page: { ...page, scenario: question, code, aiPolicy: 'not_allowed' } })} />,
    );
    expect(screen.getByText(question)).toBeTruthy();
    const block = screen.getByRole('region', { name: 'eval/grader.py · lines 40–42' });
    expect(block.tabIndex).toBe(0);
    expect(block.textContent).toBe('40def grade(a):\n41\n42    return a.score\n');
    expect(block.querySelector('input, textarea, button, a, [contenteditable]')).toBeNull();
    // SAFETY: the lines come from Credalent's stored evidence: no link or request leaves the page, no repository named.
    expect(container.querySelector('a, img, iframe, script')).toBeNull();
    expect(container.innerHTML).not.toMatch(/github/i);
    expect(fetched).not.toHaveBeenCalled();
    fetched.mockRestore();
    // The answer is optional, and says so.
    expect(screen.getByRole('textbox', { name: 'Your answer' }).getAttribute('aria-describedby')).toBeTruthy();
    expect(screen.getByText(/Optional: you can explain it aloud in the call instead\./)).toBeTruthy();
  });

  it('the sent task names its lines on the interviewer’s panel', () => {
    const task = {
      id: 't1',
      competencyId: 'c1',
      title: 'Explain your own code',
      scenario: question,
      aiPolicy: 'not_allowed' as const,
      minutes: 5,
      status: 'revealed' as const,
      seconds: null,
      extraMinutes: 0,
      warmUp: false,
      timeRequested: false,
      answer: null,
      answerFormat: 'text' as const,
      disclosure: null,
      code: { path: 'eval/grader.py', startLine: 40, endLine: 42 },
      prompts: [],
    };
    wrap(<LiveTaskPanel model={panel(null, { mode: 'send', preview: null, tasks: [task] })} />);
    expect(screen.getByText('eval/grader.py · lines 40–42')).toBeTruthy();
  });
});
