// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useEmailListController } from './useEmailListController.ts';

// AIV-P2-075: the cancelled row's button goes away, so focus moves to the list's heading.
const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

describe('useEmailListController', () => {
  it('cancels, says the outcome, moves focus to the heading and reloads', async () => {
    const cancelEmail = vi.fn(async () => 'cancelled' as const);
    const { result } = renderHook(() => useEmailListController({ cancelEmail }));
    const heading = document.body.appendChild(document.createElement('h2'));
    heading.tabIndex = -1;
    result.current.heading.current = heading;
    await act(() => result.current.onCancel('m3'));
    expect(cancelEmail).toHaveBeenCalledWith({ messageId: 'm3' });
    expect(result.current.outcome).toBe('cancelled');
    expect(document.activeElement).toBe(heading);
    expect(refresh).toHaveBeenCalledOnce();
  });
});
