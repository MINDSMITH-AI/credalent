// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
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
    expect(screen.getByText("You have used this task's AI allowance. You can keep working without it.")).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Ask the AI helper' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: 'Send' })).toHaveProperty('disabled', true);
  });
});

const panel = (error: LiveTaskModel['error']): LiveTaskModel => ({
  canReveal: true,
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
  error,
  link: null,
  saved: false,
  busy: false,
  variant: null,
  drafting: false,
  onReveal: noop,
  onPick: async () => {},
  onUse: noop,
  onChange: noop,
  onCancel: noop,
  onConfirm: async () => true,
  onSaveToLibrary: async () => {},
  onExtend: async () => {},
  onClose: async () => {},
  onVariant: async () => {},
  onOriginal: noop,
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
