/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { InboxRow } from '../domain/inbox.ts';
import { useFirstPassController } from './useFirstPassController.ts';

// AIV-P1-333: "Run first pass on N". The server action is replaced; the router only refreshes. Synthetic cast only.
const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('../services/runFirstPass.ts', () => ({}));

const row = (personId: string, over: Partial<InboxRow> = {}): InboxRow => ({
  personId,
  name: personId,
  sources: ['careers_page'],
  jobId: 'j-ai',
  jobTitle: 'Senior AI Engineer',
  jobs: 1,
  sameCv: false,
  applicationId: `a-${personId}`,
  applicationIds: [`a-${personId}`],
  firstPass: { status: 'pending' },
  submittedAt: null,
  latest: new Date('2026-11-16T08:00:00.000Z'),
  needsLook: false,
  answered: false,
  ...over,
});
const rows = [row('p-omar'), row('p-huda'), row('p-sneha', { needsLook: true })];

describe('useFirstPassController', () => {
  it('previews the people with no first pass (not a CV that needs a look), runs only on confirm, then leaves them out', async () => {
    const runFirstPass = vi.fn(async () => ({ ok: true }) as const);
    const { result } = renderHook(() => useFirstPassController(rows, { runFirstPass }));
    expect(result.current.people.map((p) => p.id)).toEqual(['p-omar', 'p-huda']);
    act(() => result.current.onPreview());
    expect(runFirstPass).not.toHaveBeenCalled();
    await act(() => result.current.onConfirm());
    expect(runFirstPass).toHaveBeenCalledExactlyOnceWith({
      targets: [
        { candidateId: 'p-omar', jobId: 'j-ai' },
        { candidateId: 'p-huda', jobId: 'j-ai' },
      ],
    });
    expect(result.current.done).toBe(2);
    expect(result.current.preview).toBeNull();
    // Queued: they leave the button until their rows change, so they are not queued again.
    expect(result.current.people).toEqual([]);
  });

  it('a refused run closes the preview, says so and reads the rows again; nothing is marked queued', async () => {
    const runFirstPass = vi.fn(async () => ({ ok: false, error: 'refused' }) as const);
    const { result } = renderHook(() => useFirstPassController(rows, { runFirstPass }));
    act(() => result.current.onPreview());
    await act(() => result.current.onConfirm());
    expect(result.current.refused).toBe(true);
    expect(result.current.preview).toBeNull();
    expect(refresh).toHaveBeenCalled();
    expect(result.current.people).toHaveLength(2);
  });

  it('a failed run rejects, so the preview stays open with "Nothing was changed"', async () => {
    const runFirstPass = vi.fn(async () => ({ ok: false, error: 'failed' }) as const);
    const { result } = renderHook(() => useFirstPassController(rows, { runFirstPass }));
    act(() => result.current.onPreview());
    await expect(act(() => result.current.onConfirm())).rejects.toThrow('failed');
    expect(result.current.preview).toHaveLength(2);
    expect(result.current.done).toBeNull();
  });
});
