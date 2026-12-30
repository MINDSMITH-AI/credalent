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
  support: [],
  more: false,
};
const choose = vi.fn();
function Harness() {
  return (
    <main id="content" tabIndex={-1}>
      <ConsoleSearch view={useConsoleSearchController()} onChoose={choose} />
    </main>
  );
}
const show = () =>
  render(
    <IntlProvider {...intl}>
      <Harness />
      <button type="button">Next</button>
    </IntlProvider>,
  );
const box = () => screen.getByRole('searchbox', { name: 'Search workspaces and requests' });
// The region announces; it is not a `status`, so a page's own status stays the only one (the console's e2e reads it).
const said = () => document.querySelector('[aria-live="polite"]')?.textContent;

describe('The console search box', () => {
  it('links a support request to its page, with its number, title, company and status', async () => {
    const id = '0190d4a2-0000-7000-8000-00000000c004';
    search.mockResolvedValue({
      workspaces: [],
      requests: [],
      support: [
        { id, number: 'CR-1004', title: 'Upload stops', status: 'closed', workspaceName: 'Demo Co', candidate: null },
      ],
      more: false,
    });
    show();
    await userEvent.type(box(), 'CR-1004');
    const option = await screen.findByRole('option', { name: /CR-1004 · Upload stops.*Demo Co · Closed/ });
    expect(option.getAttribute('href')).toBe(`/ops/support/${id}`);
  });

  it('holds an empty live region, and no status, before anything is typed', () => {
    show();
    expect(said()).toBe('');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('lists the groups, moves the focus with the arrows and closes on Escape', async () => {
    search.mockResolvedValue(FOUND);
    const { container } = show();
    const { href } = window.location;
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

    // The term is never put in the address.
    expect(window.location.href).toBe(href);
    expect(box().getAttribute('aria-controls')).toBe(list.id);

    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(workspace);
    expect(workspace?.getAttribute('aria-selected')).toBe('true');
    expect(request?.getAttribute('aria-selected')).toBe('false');
    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    expect(document.activeElement).toBe(request);
    await userEvent.keyboard('{ArrowUp}{ArrowUp}');
    expect(document.activeElement).toBe(box());
    await userEvent.keyboard('{ArrowDown}{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(box());
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('listbox')).toBeTruthy();
  });

  it('closes on a chosen result and gives the page the focus', async () => {
    search.mockResolvedValue(FOUND);
    show();
    await userEvent.type(box(), 'gulf');
    const [result] = within(await screen.findByRole('listbox')).getAllByRole('option');
    await userEvent.click(result as HTMLElement);
    expect(choose).toHaveBeenCalledOnce();
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('main'));
  });

  it('says when there are more than it shows', async () => {
    search.mockResolvedValue({ ...FOUND, more: true });
    show();
    await userEvent.type(box(), 'gulf');
    await screen.findByRole('listbox');
    expect(said()).toBe('2 results. There are more: type more to narrow them.');
  });

  // SAFETY: mutation check: removed the `request !== latest.current` check after the read -> this test failed
  it('never lets an older reply replace a newer one', async () => {
    vi.useFakeTimers();
    let older!: (results: ConsoleResults) => void;
    search.mockReturnValueOnce(new Promise((resolve) => (older = resolve)));
    search.mockResolvedValueOnce({ ...FOUND, requests: [] });
    show();
    fireEvent.change(box(), { target: { value: 'gu' } });
    await act(() => vi.advanceTimersByTimeAsync(300));
    fireEvent.change(box(), { target: { value: 'gulf' } });
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(said()).toBe('1 result');
    await act(async () => older(FOUND));
    expect(said()).toBe('1 result');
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
      'Search by workspace name, a support request’s number or title, or the end of a privacy request’s id. The console never looks people up by name or email.',
    );
  });

  it('says it is searching, that nothing matches, and that it is not available', async () => {
    vi.useFakeTimers();
    search
      .mockResolvedValueOnce({ workspaces: [], requests: [], support: [], more: false })
      .mockResolvedValueOnce(null);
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
