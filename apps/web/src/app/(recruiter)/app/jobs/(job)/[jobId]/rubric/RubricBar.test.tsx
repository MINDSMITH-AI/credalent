// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Rubric } from '@/features/rubric/components/Rubric.tsx';
import type { RubricView } from '@/features/rubric/domain/rubric.ts';
import { useRubricEditController } from '@/features/rubric/hooks/useRubricEditController.ts';

// AIV-P1-765: the scoring guide's bar says when changes are not saved, and why a save did not happen.
const save = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/features/rubric/services/saveRubricDraft.ts', () => ({ saveRubricDraft: save }));
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const show = (node: ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);
const bar = () => document.querySelector<HTMLElement>('[data-page-bar]');
const competency = (name: string, weightPercent: number) => ({
  name,
  evidenceExpected: 'A public repository',
  weightPercent,
  levelNeeded: 3,
  type: 'mandatory' as const,
  origin: 'added_by_recruiter' as const,
});
const edit = {
  base: { versionId: '0190d4a2-0000-7000-8000-000000000765', revision: 1 },
  successStatement: 'Ships a search feature.',
  competencies: [competency('Retrieval design', 60), competency('Cost and reliability', 40)],
};
const rubric: RubricView = {
  shown: null,
  history: [],
  edit,
  review: null,
  approvable: null,
  approvedCompetencies: 0,
  guides: {},
};

function Page() {
  const editor = useRubricEditController('0190d4a2-0000-7000-9000-000000000765', edit);
  return <Rubric state={{ status: 'ready', rubric }} editor={editor} />;
}
const open = async () => {
  show(<Page />);
  await userEvent.click(screen.getByRole('button', { name: 'Edit scoring guide' }));
};
const inBar = () => within(bar() as HTMLElement);
const left = () => (bar() as HTMLElement).querySelector('output')?.textContent;
const type = async (field: HTMLElement, value: string) => {
  await userEvent.clear(field);
  await userEvent.type(field, value);
};
const weight = (name: string) => screen.getByRole('spinbutton', { name: `Weight for ${name}` });

describe('the scoring guide editor’s bar', () => {
  it('reads "Unsaved changes" after weight moves between competencies, until Save succeeds', async () => {
    save.mockResolvedValue({ base: edit.base });
    await open();
    expect(left()).toBe('');
    await type(weight('Retrieval design'), '55');
    await type(weight('Cost and reliability'), '45');
    expect(left()).toBe('Unsaved changes');
    await userEvent.click(inBar().getByRole('button', { name: 'Save' }));
    expect(left()).toBe('');
  });

  it('follows what success means, and a competency added and removed again', async () => {
    await open();
    await userEvent.type(screen.getByLabelText('What success means'), ' Fast.');
    expect(left()).toBe('Unsaved changes');
    await type(screen.getByLabelText('What success means'), edit.successStatement);
    expect(left()).toBe('');
    await userEvent.click(screen.getByRole('button', { name: 'Add competency' }));
    expect(left()).toBe('Unsaved changes');
    await userEvent.click(screen.getByRole('button', { name: 'Remove the new competency' }));
    expect(left()).toBe('');
  });

  it.each([
    [
      'the server cannot be reached',
      () => save.mockRejectedValue(new TypeError('Failed to fetch')),
      'We could not save your changes. Try again.',
    ],
    [
      'someone else changed it first',
      () => save.mockResolvedValue({ error: 'stale' }),
      'This scoring guide changed since you opened it. Reload to see the latest.',
    ],
  ])('says in the bar, once, that %s, and keeps the edits', async (_case, fail, message) => {
    fail();
    await open();
    await userEvent.type(screen.getByLabelText('What success means'), ' Fast.');
    await userEvent.click(inBar().getByRole('button', { name: 'Save' }));
    expect((await inBar().findByRole('alert')).textContent).toBe(message);
    expect(inBar().getByRole('alert').querySelector('svg')).toBeTruthy();
    expect(screen.getAllByText(message)).toHaveLength(1);
    expect(left()).toBe('');
    expect(screen.getByDisplayValue(`${edit.successStatement} Fast.`)).toBeTruthy();
    await vi.waitFor(() => expect(inBar().getByRole('button', { name: 'Save' })).toHaveProperty('disabled', false));
  });

  it('after a failed save, another change brings "Unsaved changes" back', async () => {
    save.mockRejectedValue(new TypeError('Failed to fetch'));
    await open();
    await userEvent.type(screen.getByLabelText('What success means'), ' Fast.');
    await userEvent.click(inBar().getByRole('button', { name: 'Save' }));
    await inBar().findByRole('alert');
    await userEvent.type(screen.getByLabelText('What success means'), ' Safe.');
    expect(inBar().queryByRole('alert')).toBeNull();
    expect(left()).toBe('Unsaved changes');
  });
});
