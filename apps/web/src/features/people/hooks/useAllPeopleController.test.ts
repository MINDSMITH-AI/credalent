// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AllPeoplePage } from '../domain/allPeople.ts';
import { useAllPeopleController } from './useAllPeopleController.ts';

// AIV-P2-139: the search pause, a stale reply and a failed read. The action is faked; synthetic ids only.
const page = (total: number): AllPeoplePage => ({ total, rows: [] });

/** Lets the search pause (250 ms) pass for real. */
const pause = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 320)));

describe('useAllPeopleController', () => {
  it('loads the first page, then searches once typing pauses, from page one', async () => {
    const searchPeople = vi.fn(async (_input: { query: string; page: number; archived: boolean }) => page(148));
    const services = { searchPeople };
    const { result } = renderHook(() => useAllPeopleController(services));
    await waitFor(() => expect(result.current).toMatchObject({ status: 'ready', pages: 15 }));
    expect(searchPeople).toHaveBeenLastCalledWith({ query: '', page: 0, archived: false, only: 'all' });

    act(() => result.current.onPage(2));
    await waitFor(() =>
      expect(searchPeople).toHaveBeenLastCalledWith({ query: '', page: 2, archived: false, only: 'all' }),
    );

    act(() => result.current.onQueryChange('ha'));
    act(() => result.current.onQueryChange('hala'));
    expect(searchPeople).toHaveBeenCalledTimes(2);
    await pause();
    expect(searchPeople).toHaveBeenCalledTimes(3);
    expect(searchPeople).toHaveBeenLastCalledWith({ query: 'hala', page: 0, archived: false, only: 'all' });
    expect(result.current.searched).toBe('hala');
    // A name never reaches the address (AGENTS.md 1.2).
    expect(window.location.href).not.toContain('hala');
    expect(JSON.stringify([{ ...window.localStorage }, { ...window.sessionStorage }])).not.toContain('hala');
  });

  // Mutation check: removed clearTimeout from onPage -> this test failed (the pending search reloaded page one)
  it('a page turned during the search pause is not overwritten by the pending search', async () => {
    const searchPeople = vi.fn(async (_input: { query: string; page: number; archived: boolean }) => page(148));
    const services = { searchPeople };
    const { result } = renderHook(() => useAllPeopleController(services));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    act(() => result.current.onQueryChange('hala'));
    act(() => result.current.onPage(1));
    await pause();
    expect(searchPeople.mock.calls.map(([input]) => input)).toEqual([
      { query: '', page: 0, archived: false, only: 'all' },
      { query: 'hala', page: 1, archived: false, only: 'all' },
    ]);
    expect(result.current.page).toBe(1);
  });

  it('drops a reply to an older request', async () => {
    const replies: ((value: AllPeoplePage) => void)[] = [];
    const searchPeople = vi.fn(() => new Promise<AllPeoplePage>((resolve) => replies.push(resolve)));
    const services = { searchPeople };
    const { result } = renderHook(() => useAllPeopleController(services));
    await waitFor(() => expect(replies).toHaveLength(1));
    act(() => result.current.onPage(1));
    await waitFor(() => expect(replies).toHaveLength(2));
    // The newer request answers first; the first, older one answers late and must not replace it.
    await act(async () => replies[1]?.(page(2)));
    await act(async () => replies[0]?.(page(99)));
    expect(result.current.data.total).toBe(2);
  });

  it('a failed read is an error, and retry reads again', async () => {
    const searchPeople = vi.fn(
      async (_input: { query: string; page: number; archived: boolean }): Promise<AllPeoplePage> => {
        throw new Error('boom');
      },
    );
    const services = { searchPeople };
    const { result } = renderHook(() => useAllPeopleController(services));
    await waitFor(() => expect(result.current.status).toBe('error'));
    searchPeople.mockResolvedValueOnce(page(1));
    act(() => result.current.onRetry());
    await waitFor(() => expect(result.current.status).toBe('ready'));
  });

  // AIV-P2-140
  it('the Archived filter reads the archived people from page one and clears the ticks', async () => {
    const searchPeople = vi.fn(async (_input: { query: string; page: number; archived: boolean }) => page(148));
    const services = { searchPeople };
    const { result } = renderHook(() => useAllPeopleController(services));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    act(() => result.current.onPage(1));
    act(() => result.current.onSelectedIdsChange(['p-1']));
    act(() => result.current.onArchivedChange(true));
    await waitFor(() =>
      expect(searchPeople).toHaveBeenLastCalledWith({ query: '', page: 0, archived: true, only: 'all' }),
    );
    expect(result.current).toMatchObject({ archived: true, page: 0, selectedIds: [] });
  });
});
