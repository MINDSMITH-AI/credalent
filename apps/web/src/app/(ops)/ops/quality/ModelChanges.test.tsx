// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addModelChangeEntry,
  correctModelChangeEntry,
  previewModelChangeEntry,
} from '@/features/ops/services/modelChanges.ts';
import { ModelChangeClient } from './ModelChangeClient.tsx';

// AIV-P5-073: the model change log on Scoring quality, with its actions mocked. Synthetic.
vi.mock('@/features/ops/services/modelChanges.ts', () => ({
  previewModelChangeEntry: vi.fn(),
  addModelChangeEntry: vi.fn(),
  correctModelChangeEntry: vi.fn(),
}));
beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const show = (node: ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);

const released = ['jobs.detectDomain@3+citations@2+untrusted@1+retry@2'];
const entry = (n: number) => ({
  id: `e${n}`,
  version: `2026.${String(n).padStart(2, '0')}`,
  releasedOn: `2026-${String(n).padStart(2, '0')}-04`,
  sentence: `Change ${n}.`,
  templateVersions: [],
});

/** The card is one part of the page: the page's landmarks are not this test's. */
const violations = async () => (await axe.run(document.body, { rules: { region: { enabled: false } } })).violations;

describe('the model change log (AIV-P5-073)', () => {
  it('says so when there is no entry', () => {
    show(<ModelChangeClient entries={[]} released={released} canWrite={false} />);
    expect(screen.getByText('No model changes recorded yet.')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('lists version and day over the sentence, ten a page, with no buttons for a reader', async () => {
    const entries = Array.from({ length: 11 }, (_, i) => entry(11 - i));
    show(<ModelChangeClient entries={entries} released={released} canWrite={false} />);
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(10);
    expect(items[0]?.textContent).toBe('2026.11 · 4 NovChange 11.');
    expect(screen.queryByRole('button', { name: /Add a change|Correct/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getAllByRole('listitem')[0]?.textContent).toContain('2026.01');
  });

  it('has no axe violation: the list, the form and the preview', async () => {
    const user = userEvent.setup();
    vi.mocked(previewModelChangeEntry).mockResolvedValue({
      change: { version: '2026.12', releasedOn: '2026-12-09', sentence: 'New words.', templateVersions: [] },
    });
    show(<ModelChangeClient entries={[entry(11)]} released={released} canWrite />);
    expect(await violations()).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Add a change' }));
    expect(await violations()).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Preview' }));
    await screen.findByRole('region', { name: '2026.12 · 9 Dec' });
    expect(await violations()).toEqual([]);
  });

  it('adds a change after a preview, by keyboard', async () => {
    const user = userEvent.setup();
    const change = {
      version: '2026.12',
      releasedOn: '2026-12-09',
      sentence: 'Scorecards cite the question.',
      templateVersions: released,
    };
    vi.mocked(previewModelChangeEntry).mockResolvedValue({ change });
    vi.mocked(addModelChangeEntry).mockResolvedValue({});
    show(<ModelChangeClient entries={[]} released={released} canWrite />);
    await user.click(screen.getByRole('button', { name: 'Add a change' }));
    const dialog = screen.getByRole('dialog', { name: 'Add a change' });
    await user.type(within(dialog).getByLabelText('Version'), change.version);
    await user.type(within(dialog).getByLabelText('Release date'), change.releasedOn);
    await user.type(within(dialog).getByLabelText('What changed'), change.sentence);
    within(dialog)
      .getByRole('checkbox', { name: released[0] ?? '' })
      .focus();
    await user.keyboard(' ');
    within(dialog).getByRole('button', { name: 'Preview' }).focus();
    await user.keyboard('{Enter}');
    expect(previewModelChangeEntry).toHaveBeenCalledWith(change);
    expect(await within(dialog).findByRole('region', { name: '2026.12 · 9 Dec' })).toBeTruthy();
    expect(addModelChangeEntry).not.toHaveBeenCalled();
    within(dialog).getByRole('button', { name: 'Add to the log' }).focus();
    await user.keyboard('{Enter}');
    expect(addModelChangeEntry).toHaveBeenCalledWith(change);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText('2026.12 added to the log.')).toBeTruthy();
  });

  it.each([
    ['email', 'What changed', 'Remove the email address. Write for everyone, never about one candidate.'],
    ['version_form', 'Version', 'Use the form 2026.11'],
    ['sentence_required', 'What changed', 'Write what changed'],
  ] as const)('shows a refused %s under its field', async (refused, field, message) => {
    vi.mocked(previewModelChangeEntry).mockResolvedValue({ refused });
    show(<ModelChangeClient entries={[]} released={released} canWrite />);
    await userEvent.click(screen.getByRole('button', { name: 'Add a change' }));
    await userEvent.click(screen.getByRole('button', { name: 'Preview' }));
    const control = screen.getByLabelText(field);
    await waitFor(() => expect(control.getAttribute('aria-invalid')).toBe('true'));
    expect(document.getElementById(control.getAttribute('aria-describedby') ?? '')?.textContent).toBe(message);
  });

  it('says a prompt version was never released, on the list of versions', async () => {
    vi.mocked(previewModelChangeEntry).mockResolvedValue({ refused: 'prompt_unreleased' });
    show(<ModelChangeClient entries={[]} released={released} canWrite />);
    await userEvent.click(screen.getByRole('button', { name: 'Add a change' }));
    await userEvent.click(screen.getByRole('button', { name: 'Preview' }));
    expect(await screen.findByText('This prompt version was never released')).toBeTruthy();
    const group = screen.getByRole('group', { name: 'Prompt versions it covers (optional)' });
    expect(group.getAttribute('aria-describedby')).toBe('model-log-templates');
  });

  // SAFETY: mutation check: Confirm sent the form's values instead of the previewed entry -> this test failed
  it('saves what was previewed, not what was typed while the preview loaded, and cannot close while saving', async () => {
    const user = userEvent.setup();
    const previewed = { version: '2026.12', releasedOn: '2026-12-09', sentence: 'As asked.', templateVersions: [] };
    let answer!: (result: { change: typeof previewed }) => void;
    let saved!: (result: object) => void;
    vi.mocked(previewModelChangeEntry).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    vi.mocked(addModelChangeEntry).mockReturnValue(new Promise((resolve) => (saved = resolve)));
    show(<ModelChangeClient entries={[]} released={released} canWrite />);
    await user.click(screen.getByRole('button', { name: 'Add a change' }));
    await user.type(screen.getByLabelText('What changed'), 'As asked.');
    await user.click(screen.getByRole('button', { name: 'Preview' }));
    await user.type(screen.getByLabelText('What changed'), ' And more.');
    answer({ change: previewed });
    const region = await screen.findByRole('region', { name: '2026.12 · 9 Dec' });
    expect(region.parentElement).toBe(document.activeElement);
    await user.click(screen.getByRole('button', { name: 'Add to the log' }));
    expect(addModelChangeEntry).toHaveBeenCalledWith(previewed);
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeTruthy();
    saved({});
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  // SAFETY: mutation check: removed the `asked !== opening.current` guard -> this test failed
  it('drops a preview that answers after the dialog closed', async () => {
    const user = userEvent.setup();
    let answer!: (result: object) => void;
    vi.mocked(previewModelChangeEntry).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    show(<ModelChangeClient entries={[]} released={released} canWrite />);
    await user.click(screen.getByRole('button', { name: 'Add a change' }));
    await user.click(screen.getByRole('button', { name: 'Preview' }));
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Add a change' }));
    // Inside act, so the late answer is handled and drawn before the assertion.
    await act(async () =>
      answer({ change: { version: '2026.12', releasedOn: '2026-12-09', sentence: 'Old.', templateVersions: [] } }),
    );
    expect(screen.queryByRole('region', { name: /2026\.12/ })).toBeNull();
  });

  it.each([
    [{ refused: 'email', about: 'reason' }, 'Reason', 'What changed'],
    [{ refused: 'reason_required', about: 'reason' }, 'Reason', 'What changed'],
    [{ refused: 'url' }, 'What changed', 'Reason'],
  ] as const)('shows a correction refusal %j under the input it is about', async (result, field, other) => {
    const user = userEvent.setup();
    vi.mocked(correctModelChangeEntry).mockResolvedValue(result);
    show(<ModelChangeClient entries={[entry(11)]} released={released} canWrite />);
    await user.click(screen.getByRole('button', { name: 'Correct 2026.11' }));
    await user.type(screen.getByLabelText('What changed'), ' More.');
    await user.type(screen.getByLabelText('Reason'), 'Wrong number of assessments');
    await user.click(screen.getByRole('button', { name: 'Save correction' }));
    await waitFor(() => expect(screen.getByLabelText(field).getAttribute('aria-invalid')).toBe('true'));
    expect(screen.getByLabelText(other).getAttribute('aria-invalid')).toBeNull();
  });

  it('corrects a sentence with a reason', async () => {
    const user = userEvent.setup();
    vi.mocked(correctModelChangeEntry).mockResolvedValue({});
    show(<ModelChangeClient entries={[entry(11)]} released={released} canWrite />);
    await user.click(screen.getByRole('button', { name: 'Correct 2026.11' }));
    const dialog = screen.getByRole('dialog', { name: 'Correct 2026.11' });
    const confirm = within(dialog).getByRole('button', { name: 'Save correction' });
    await user.clear(within(dialog).getByLabelText('What changed'));
    await user.type(within(dialog).getByLabelText('What changed'), 'New words.');
    expect(confirm.hasAttribute('disabled')).toBe(true);
    await user.type(within(dialog).getByLabelText('Reason'), 'Wrong number of assessments');
    await user.click(confirm);
    expect(correctModelChangeEntry).toHaveBeenCalledWith({
      id: 'e11',
      sentence: 'New words.',
      reason: 'Wrong number of assessments',
    });
    await waitFor(() => expect(screen.getByText('Correction saved.')).toBeTruthy());
  });
});
