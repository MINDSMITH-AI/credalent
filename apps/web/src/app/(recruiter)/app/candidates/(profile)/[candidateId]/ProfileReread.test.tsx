// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PreviewResult, RereadResult, RereadState } from '@/features/evidence-profile/domain/reread.ts';
import { useRereadController } from '@/features/evidence-profile/hooks/useRereadController.ts';
import { Reread } from '@/features/evidence-profile/components/Reread.tsx';

// AIV-P1-703: the preview, Confirm and what the person is told after it, with the controller; the server is replaced.
// Synthetic cast only.
const actions = vi.hoisted(() => ({
  previewReread: vi.fn<(target: unknown) => Promise<unknown>>(),
  rereadCv: vi.fn<(target: unknown) => Promise<unknown>>(),
}));
vi.mock('@/features/evidence-profile/services/reread.ts', () => actions);
vi.mock('@/features/evidence-profile/services/retryCv.ts', () => ({ retryCv: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const asked = '2026-12-27T09:00:00.000Z';
const target = { candidateId: 'c1', jobId: 'j1' };
const before: RereadState = { target, running: false, askedAt: '2026-12-01T09:00:00.000Z', links: null };
const plan = (links: Extract<PreviewResult, { ok: true }>['links']): PreviewResult => ({ ok: true, links });
beforeEach(() => {
  actions.previewReread.mockResolvedValue(plan({ repositories: 1, profiles: 0, links: 1 }));
  actions.rereadCv.mockResolvedValue({ ok: true, askedAt: asked } satisfies RereadResult);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function Page({ state }: { state: RereadState }) {
  const view = useRereadController([state]);
  return (
    <IntlProvider {...intl}>
      <button type="button" onClick={() => view.onOpen(state.target)}>
        {'open'}
      </button>
      <Reread state={state} name="Fatima Al Hammadi" view={view} />
    </IntlProvider>
  );
}
const open = async (state = before) => {
  const user = userEvent.setup();
  const page = render(<Page state={state} />);
  await user.click(screen.getByRole('button', { name: 'open' }));
  return { user, serverSays: (next: Partial<RereadState>) => page.rerender(<Page state={{ ...state, ...next }} />) };
};
const confirm = () => screen.findByRole('button', { name: 'Re-read' });

describe('Re-read CV and links', () => {
  it('Scenario: the preview says how many links will be queued, and nothing is asked until Confirm', async () => {
    const { user } = await open();
    expect(await screen.findByText('The CV will be read again and 2 links will be queued.')).toBeTruthy();
    expect(screen.getByText('1 repository, 0 GitHub profiles, 1 work link')).toBeTruthy();
    expect(screen.getByText('The earlier score is kept until new evidence is cited.')).toBeTruthy();
    const dialog = screen.getByRole('dialog', { name: 'Re-read Fatima Al Hammadi’s CV and its links' });
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect((await axe.run(dialog, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(actions.rereadCv).not.toHaveBeenCalled();
  });

  it('Scenario: Confirm asks once; the page then says it is reading, and what it queued', async () => {
    const { user, serverSays } = await open();
    await screen.findByText(/2 links/);
    await user.click(await confirm());
    expect(actions.rereadCv).toHaveBeenCalledExactlyOnceWith(target);
    expect(await screen.findByText('Reading the CV again…')).toBeTruthy();
    serverSays({ running: true, askedAt: asked });
    expect(screen.getByText('Reading the CV again…')).toBeTruthy();
    serverSays({ askedAt: asked, links: 2 });
    expect(screen.getByText('CV read again. 2 links queued.')).toBeTruthy();
  });

  it('Scenario: a second confirm, with nothing new, reads "No new links found."', async () => {
    actions.previewReread.mockResolvedValue(plan('nothing_new'));
    actions.rereadCv.mockResolvedValue({ ok: true, askedAt: null });
    const { user } = await open();
    expect(
      await screen.findByText('Credalent has already read this CV and its links. There is nothing new to read.'),
    ).toBeTruthy();
    await user.click(await confirm());
    expect(await screen.findByText('No new links found.')).toBeTruthy();
  });

  it('Scenario: the CV cannot be read now', async () => {
    const { user, serverSays } = await open();
    await screen.findByText(/2 links/);
    await user.click(await confirm());
    await screen.findByText('Reading the CV again…');
    serverSays({ askedAt: asked, links: null });
    expect(screen.getByText('Credalent could not read this CV. Try again later.')).toBeTruthy();
  });

  it('Scenario: a held person’s links are kept, not queued', async () => {
    const { user, serverSays } = await open({ ...before, held: true });
    expect(
      await screen.findByText('The CV will be read again and 2 links will be kept until you assess this person fully.'),
    ).toBeTruthy();
    await user.click(await confirm());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    serverSays({ askedAt: asked, links: 1 });
    expect(screen.getByText('CV read again. 1 link kept until you assess this person fully.')).toBeTruthy();
  });

  it('says a first read is waiting for tomorrow’s AI allowance, never that the CV could not be read', async () => {
    const { user, serverSays } = await open();
    await screen.findByText(/2 links/);
    await user.click(await confirm());
    serverSays({ askedAt: asked, links: null, waiting: true });
    expect(await screen.findByText('Today’s AI allowance is used up. Credalent reads this CV tomorrow.')).toBeTruthy();
  });

  it('says the number shows later for a file only the worker can read, and can still be confirmed', async () => {
    actions.previewReread.mockResolvedValue(plan(null));
    const { user } = await open();
    expect(await screen.findByText(/The number shows once it is read\./)).toBeTruthy();
    await user.click(await confirm());
    expect(actions.rereadCv).toHaveBeenCalledOnce();
  });

  it.each([
    ['refused', async () => ({ ok: false, error: 'refused' }), /This CV cannot be read again now\./],
    ['failed', async () => ({ ok: false, error: 'failed' }), 'Credalent could not read this CV. Try again later.'],
    // The 403 page of a server action reaches the browser as a throw.
    ['thrown', async () => Promise.reject(new Error('403')), 'Credalent could not read this CV. Try again later.'],
  ] as const)('cannot be confirmed when the preview was %s', async (_how, preview, words) => {
    actions.previewReread.mockImplementation(preview);
    const { user } = await open();
    expect(await screen.findByText(words)).toBeTruthy();
    await user.click(await confirm());
    expect(actions.rereadCv).not.toHaveBeenCalled();
  });
});
