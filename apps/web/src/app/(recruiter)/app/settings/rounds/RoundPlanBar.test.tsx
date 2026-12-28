// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RoundPlanData } from '@/features/round-plan/domain/roundPlan.ts';
import { RoundPlanClient } from './RoundPlanClient.tsx';

// AIV-P1-765: the workspace rounds' bar says when changes are not saved, and why a save did not happen.
const save = vi.hoisted(() => vi.fn());
// The leave guard's router (AIV-P1-712).
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/features/round-plan/services/saveRoundPlan.ts', () => ({ saveRoundPlan: save }));
beforeEach(() => vi.resetAllMocks());
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const show = (node: ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);
const bar = () => document.querySelector<HTMLElement>('[data-page-bar]');
const data: RoundPlanData = {
  jobId: null,
  rounds: [
    { name: 'Screen', format: 'phone', competencyIds: [] },
    { name: 'Technical', format: 'video_call', competencyIds: null },
  ],
  source: 'workspace',
  competencies: null,
  canEdit: true,
  roundsInUse: 0,
};
const inBar = () => within(bar() as HTMLElement);
const left = () => (bar() as HTMLElement).querySelector('output')?.textContent;
const names = () => screen.getAllByRole('textbox').map((i) => (i as HTMLInputElement).value);
const rename = () => userEvent.type(screen.getAllByRole('textbox')[0] as HTMLElement, ' call');
const press = () => userEvent.click(screen.getByRole('button', { name: 'Save' }));

describe('Interview rounds in Settings', () => {
  it('reads "Unsaved changes" after a rename, until Save succeeds', async () => {
    save.mockResolvedValue('saved');
    show(<RoundPlanClient {...data} />);
    expect(left()).toBe('');
    await rename();
    expect(left()).toBe('Unsaved changes');
    await press();
    expect(left()).toBe('');
    expect(await screen.findByText('Rounds saved.')).toBeTruthy();
  });

  it('reads it after a round is added or removed', async () => {
    show(<RoundPlanClient {...data} />);
    await userEvent.click(screen.getByRole('button', { name: 'Add a round' }));
    expect(left()).toBe('Unsaved changes');
    await userEvent.click(screen.getByRole('button', { name: 'Remove Round 3' }));
    expect(left()).toBe('');
    await userEvent.click(screen.getByRole('button', { name: 'Remove Round 2' }));
    expect(left()).toBe('Unsaved changes');
  });

  it.each([
    [
      'a round with interviews was removed',
      () => save.mockResolvedValue('round_in_use'),
      'Keep every round that already has interviews.',
    ],
    [
      'the server cannot be reached',
      () => save.mockRejectedValue(new TypeError('Failed to fetch')),
      'We could not save your changes. Try again.',
    ],
  ])('says in the bar, once, that %s, and keeps what was typed', async (_case, fail, message) => {
    fail();
    show(<RoundPlanClient {...data} />);
    await rename();
    await press();
    expect((await inBar().findByRole('alert')).textContent).toBe(message);
    expect(inBar().getByRole('alert').querySelector('svg')).toBeTruthy();
    expect(screen.getAllByText(message)).toHaveLength(1);
    expect(left()).toBe('');
    expect(names()).toEqual(['Screen call', 'Technical']);
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', false));
  });

  it('a job’s own rounds keep Save and its message in their section', async () => {
    save.mockRejectedValue(new TypeError('Failed to fetch'));
    show(<RoundPlanClient {...data} jobId="0190d4a2-0000-7000-9000-000000000765" />);
    await press();
    expect(bar()).toBeNull();
    expect((await screen.findByText('We could not save your changes. Try again.')).tagName).toBe('OUTPUT');
  });
});
