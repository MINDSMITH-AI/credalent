// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyForm, type ComposeFacts, type ComposeForm, type RuleRowView } from '../domain/messages.ts';
import { useComposeController } from './useComposeController.ts';
import { useRulesController } from './useRulesController.ts';

const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
const services = vi.hoisted(() => ({
  saveMessage: vi.fn(async () => ({ error: 'failed' as const })),
  sendMeATest: vi.fn(async () => ({})),
  saveRule: vi.fn(async () => ({ error: 'failed' as const })),
}));
vi.mock('../services/messages.ts', () => services);
afterEach(cleanup);

const facts: ComposeFacts = { workspaces: [], problems: [], names: null, mayActNow: true, testOn: true };
const draft: ComposeForm = { ...emptyForm, roles: ['admin'], title: 'New page', body: 'Sunday.', button: 'Open' };

describe('a save that fails', () => {
  it('keeps the message and stays on the page', async () => {
    const { result } = renderHook(() => useComposeController(facts, draft, null));
    await act(async () => void (await result.current.onConfirm()));
    expect(result.current).toMatchObject({ error: 'failed', form: draft });
    expect(push).not.toHaveBeenCalled();
  });

  it('keeps the typed words of a rule', async () => {
    const { result } = renderHook(() => useRulesController());
    const row: RuleRowView = { key: 'cv_received', enabled: true, words: null };
    act(() => result.current.onEdit(row, 'New CVs'));
    act(() => result.current.onText('My words'));
    await act(async () => result.current.onSave());
    expect(result.current).toMatchObject({ error: 'failed', editing: { text: 'My words' } });
  });

  it('drops a page a newly chosen role cannot open', () => {
    const { result } = renderHook(() => useComposeController(facts, { ...draft, target: 'settings' }, null));
    act(() => result.current.onChange({ roles: ['admin', 'hiring_owner'] }));
    expect(result.current.form.target).toBe('notifications');
  });
});

describe('a time in the past', () => {
  it.each([
    [{ day: '2020-01-01', time: '10:00' }, 'day'],
    [{ day: '2026-11-22', time: '08:00' }, 'time'],
  ])('%o is refused before the confirm step, on the %s', (at, field) => {
    vi.useFakeTimers({ now: new Date('2026-11-22T05:00:00Z') });
    const { result } = renderHook(() => useComposeController(facts, { ...draft, when: 'later', ...at }, null));
    act(() => result.current.onReview());
    expect(result.current).toMatchObject({ confirming: false, error: 'past_time', past: field });
    act(() => result.current.onChange({ day: '2026-11-23' }));
    act(() => result.current.onReview());
    expect(result.current).toMatchObject({ confirming: true, past: null });
    vi.useRealTimers();
  });
});
