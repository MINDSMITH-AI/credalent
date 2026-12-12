/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAddWorkLinkController } from './useAddWorkLinkController.ts';

// AIV-P1-469: "Add a work link" on the profile. Synthetic opaque ids and example hosts only.
const APPLICATION = '0190d4a2-0000-7000-8000-0000000000a1';
const addLink = vi.fn();

const open = () => {
  const hook = renderHook(() => useAddWorkLinkController(APPLICATION, { addLink }));
  act(() => hook.result.current.onOpenChange(true));
  return hook.result;
};

beforeEach(() => vi.resetAllMocks());

describe('Add a work link', () => {
  it('Add sends the application, the link and where it came from, then closes', async () => {
    addLink.mockResolvedValue({ ok: true });
    const result = open();
    act(() => result.current.onUrlChange('https://github.com/example-org/platform-sre'));
    act(() => result.current.onOriginChange('found'));
    await act(async () => result.current.onConfirm());
    expect(addLink).toHaveBeenCalledExactlyOnceWith({
      applicationId: APPLICATION,
      url: 'https://github.com/example-org/platform-sre',
      origin: 'found',
    });
    expect(result.current.open).toBe(false);
  });

  it.each(['ftp://work.credalent.example', 'not a link'])(
    '%s: "invalidUrl", nothing is sent and the dialog stays open',
    async (url) => {
      const result = open();
      act(() => result.current.onUrlChange(url));
      await act(async () => result.current.onConfirm());
      expect(result.current.error).toBe('invalidUrl');
      expect(result.current.open).toBe(true);
      expect(addLink).not.toHaveBeenCalled();
    },
  );

  it('a link already on the application keeps the dialog open with what was typed', async () => {
    addLink.mockResolvedValue({ ok: false, error: 'exists' });
    const result = open();
    act(() => result.current.onUrlChange('https://github.com/example-org/platform-sre'));
    await act(async () => result.current.onConfirm());
    expect(result.current).toMatchObject({
      error: 'exists',
      open: true,
      url: 'https://github.com/example-org/platform-sre',
    });
  });
});
