// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConsoleSearch } from '@/features/ops/components/ConsoleSearch.tsx';
import type { ConsoleResults } from '@/features/ops/domain/consoleSearch.ts';
import { useConsoleSearchController } from '@/features/ops/hooks/useConsoleSearchController.ts';

// AIV-P5-063: the console's search box with its controller; the read is the action's (operator.test.ts).
const search = vi.hoisted(() => vi.fn<(term: string) => Promise<ConsoleResults | null>>());
vi.mock('@/features/ops/services/searchConsole.ts', () => ({ searchConsole: (term: string) => search(term) }));

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const FOUND: ConsoleResults = {
  workspaces: [{ id: 'w1', name: 'Gulf Talent Partners', type: 'agency' }],
  requests: [{ kind: 'privacy', id: 'r1', workspaceName: 'Gulf Talent Partners', ending: '204' }],
};
function Harness() {
  return <ConsoleSearch view={useConsoleSearchController()} />;
}
const show = () =>
  render(
    <IntlProvider {...intl}>
      <Harness />
      <button type="button">Next</button>
    </IntlProvider>,
  );
const box = () => screen.getByRole('searchbox', { name: 'Search workspaces, people and requests' });
const said = () => screen.getByRole('status').textContent;

describe('The console search box', () => {
  it('lists the groups, moves the focus with the arrows and closes on Escape', async () => {
    search.mockResolvedValue(FOUND);
    const { container } = show();
    await userEvent.type(box(), 'gulf');
    const list = await screen.findByRole('listbox', { name: 'Search results' });
    expect(search).toHaveBeenCalledExactlyOnceWith('gulf');
    expect(said()).toBe('2 results');
    const [workspace, request] = within(list).getAllByRole('option');
    expect(workspace?.textContent).toBe('Gulf Talent Partners · Agency');
    expect(workspace?.getAttribute('href')).toBe('/ops/workspaces/w1');
    expect(request?.textContent).toBe('Deletion request · candidate ending …204Gulf Talent Partners');
    expect(request?.getAttribute('href')).toBe('/ops/privacy');
    expect(within(list).getByRole('group', { name: 'Requests' })).toBeTruthy();
    expect((await axe.run(container, { rules: { region: { enabled: false } } })).violations).toEqual([]);

    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(workspace);
    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    expect(document.activeElement).toBe(request);
    await userEvent.keyboard('{ArrowUp}{ArrowUp}');
    expect(document.activeElement).toBe(box());
    await userEvent.keyboard('{ArrowDown}{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(box());
  });

  it('closes when the focus leaves it, and opens again on return', async () => {
    search.mockResolvedValue(FOUND);
    show();
    await userEvent.type(box(), 'gulf');
    await screen.findByRole('listbox');
    act(() => screen.getByRole('button', { name: 'Next' }).focus());
    expect(screen.queryByRole('listbox')).toBeNull();
    act(() => box().focus());
    expect(screen.getByRole('listbox')).toBeTruthy();
  });

  // SAFETY: mutation check: removed the CONTACT guard from classifyTerm -> both cases here failed
  it.each(['candidate.one@example.com', '+971 50 000 0000'])('never sends %s', async (term) => {
    vi.useFakeTimers();
    show();
    fireEvent.change(box(), { target: { value: term } });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(search).not.toHaveBeenCalled();
    expect(said()).toBe(
      'Search by workspace name or the end of an account id. The console never looks people up by name or email.',
    );
  });

  it('says it is searching, that nothing matches, and that it is not available', async () => {
    vi.useFakeTimers();
    search.mockResolvedValueOnce({ workspaces: [], requests: [] }).mockResolvedValueOnce(null);
    show();
    fireEvent.change(box(), { target: { value: 'zzz' } });
    expect(said()).toBe('Searching…');
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(said()).toBe('Nothing matches “zzz”.');
    fireEvent.change(box(), { target: { value: 'zzzz' } });
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(said()).toBe('Search is not available right now. Try again.');
  });
});
