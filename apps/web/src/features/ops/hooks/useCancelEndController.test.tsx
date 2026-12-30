// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlannedEnd } from '../domain/removal.ts';
import { useCancelEndController } from './useRemovalControllers.ts';

// AIV-P2-240. Synthetic ids only.
vi.mock('../services/account.ts', () => ({ cancelSubscriptionEnd: async () => ({ ok: true }) }));
vi.mock('../services/plans.ts', () => ({}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
afterEach(cleanup);

const end: PlannedEnd = { planName: 'Team', endsOn: '2027-01-01', renewsOn: '2027-01-01' };

describe('Cancel the planned end', () => {
  it('drops "cancelled" once a new end is set on the same page', async () => {
    const hook = renderHook(
      ({ ending }: { ending: PlannedEnd | null }) => useCancelEndController({ workspaceId: 'w', ending }),
      { initialProps: { ending: end as PlannedEnd | null } },
    );
    act(() => hook.result.current.onOpenChange(true));
    act(() => hook.result.current.onReasonChange('Agreed with the workspace admin'));
    await act(async () => hook.result.current.onConfirm());
    expect(hook.result.current.done).toBe(true);
    hook.rerender({ ending: null });
    expect(hook.result.current.done).toBe(true);
    hook.rerender({ ending: { ...end, endsOn: '2027-02-01' } });
    expect(hook.result.current.done).toBe(false);
  });
});
