/** @vitest-environment jsdom */
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EVAL_POLL_MS } from '../domain/catalogueEval.ts';
import { useCatalogueEvalController } from './useCatalogueEvalController.ts';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('../services/editCatalogue.ts', () => ({ runCatalogueEvalAction: vi.fn() }));

// AIV-P1-732. SAFETY: mutation check: removed the usePolling call -> this test failed
describe('useCatalogueEvalController', () => {
  afterEach(() => vi.useRealTimers());

  it('reads the page again while the eval runs, and stops when it has finished', () => {
    vi.useFakeTimers();
    const draft = { version: 3, revision: 1 };
    const { rerender } = renderHook(({ status }) => useCatalogueEvalController(draft, { status }), {
      initialProps: { status: 'running' as 'running' | 'not_run' },
    });
    vi.advanceTimersByTime(EVAL_POLL_MS * 2);
    expect(refresh).toHaveBeenCalledTimes(2);
    rerender({ status: 'not_run' });
    vi.advanceTimersByTime(EVAL_POLL_MS * 2);
    expect(refresh).toHaveBeenCalledTimes(2);
  });
});
