/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useRunFirstPassController } from './useRunFirstPassController.ts';

// AIV-P1-496: "Run first pass" for one candidate. The server action is replaced; the router only refreshes. Synthetic ids.
const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('@/features/inbox', () => ({ runFirstPass: vi.fn() }));

const target = {
  candidateId: '0190d4a2-0000-7000-8000-0000000000a1',
  jobId: '0190d4a2-0000-7000-9000-000000001031',
  name: 'Omar Haddad',
};

describe('useRunFirstPassController', () => {
  // SAFETY: mutation check: called the action in onOpen -> this test failed (opening the preview queued the run)
  it('opening the preview changes nothing; Confirm runs the one candidate once, and a second Confirm does nothing', async () => {
    const runFirstPass = vi.fn(async () => ({ ok: true }) as const);
    const { result } = renderHook(() => useRunFirstPassController({ runFirstPass }));
    act(() => result.current.onOpen(target));
    expect(result.current.openFor).toBe(target.candidateId);
    expect(runFirstPass).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    await act(() => result.current.onConfirm());
    expect(runFirstPass).toHaveBeenCalledExactlyOnceWith({
      targets: [{ candidateId: target.candidateId, jobId: target.jobId }],
    });
    expect(result.current.queued.has(target.candidateId)).toBe(true);
    expect(result.current.openFor).toBeNull();
    act(() => result.current.onOpen(target));
    await act(() => result.current.onConfirm());
    expect(runFirstPass).toHaveBeenCalledOnce();
  });

  it('Cancel closes the preview with nothing run', () => {
    const runFirstPass = vi.fn();
    const { result } = renderHook(() => useRunFirstPassController({ runFirstPass }));
    act(() => result.current.onOpen(target));
    act(() => result.current.onCancel());
    expect(result.current.openFor).toBeNull();
    expect(runFirstPass).not.toHaveBeenCalled();
  });

  it('a person who left the job is refused: nothing queued, the preview closes, the page refreshes', async () => {
    refresh.mockClear();
    const runFirstPass = vi.fn(async () => ({ ok: false, error: 'refused' }) as const);
    const { result } = renderHook(() => useRunFirstPassController({ runFirstPass }));
    act(() => result.current.onOpen(target));
    await act(() => result.current.onConfirm());
    expect(result.current.refused.has(target.candidateId)).toBe(true);
    expect(result.current.queued.size).toBe(0);
    expect(result.current.openFor).toBeNull();
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('a failed run rejects, keeping the preview open, and is not marked queued', async () => {
    const runFirstPass = vi.fn(async () => ({ ok: false, error: 'failed' }) as const);
    const { result } = renderHook(() => useRunFirstPassController({ runFirstPass }));
    act(() => result.current.onOpen(target));
    await act(async () => {
      await expect(result.current.onConfirm()).rejects.toThrow('failed');
    });
    expect(result.current.openFor).toBe(target.candidateId);
    expect(result.current.queued.size).toBe(0);
  });
});
