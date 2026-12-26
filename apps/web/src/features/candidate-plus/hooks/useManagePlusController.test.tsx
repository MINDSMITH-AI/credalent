// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useManagePlusController } from './useManagePlusController.ts';

const refresh = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('../services/managePlus.ts', () => ({ cancelPlus: vi.fn(), resumePlus: vi.fn() }));

const cancelPlus = vi.fn();
const resumePlus = vi.fn();
const mount = () => renderHook(() => useManagePlusController({ cancelPlus, resumePlus })).result;
afterEach(() => vi.resetAllMocks());

describe('useManagePlusController (AIV-P4-006)', () => {
  it('a cancellation closes the dialog and reads the plan again', async () => {
    cancelPlus.mockResolvedValue('done');
    const model = mount();
    act(() => model.current.onOpenChange(true));
    await act(async () => model.current.onCancel());
    expect(model.current).toMatchObject({ open: false, failed: null, pending: false });
    expect(refresh).toHaveBeenCalledOnce();
  });
  it('a cancellation that failed keeps the dialog open and says so', async () => {
    cancelPlus.mockRejectedValue(new Error('offline'));
    const model = mount();
    act(() => model.current.onOpenChange(true));
    await act(async () => model.current.onCancel());
    expect(model.current).toMatchObject({ open: true, failed: 'cancel' });
    expect(refresh).not.toHaveBeenCalled();
  });
  it('resuming reads the plan again, or says it failed', async () => {
    resumePlus.mockResolvedValueOnce('failed').mockResolvedValueOnce('done');
    const model = mount();
    await act(async () => model.current.onResume());
    expect(model.current.failed).toBe('resume');
    await act(async () => model.current.onResume());
    expect(model.current.failed).toBeNull();
    expect(refresh).toHaveBeenCalledOnce();
  });
});
