// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useCopyLink } from './useCopyLink.ts';

it('copies the link and reports success, or failure when the clipboard refuses', async () => {
  const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValueOnce(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  const { result } = renderHook(() => useCopyLink());
  await act(() => result.current.copy('linkedin', 'https://credalent.example/jobs/a-b/apply?source=linkedin'));
  expect(writeText).toHaveBeenCalledWith('https://credalent.example/jobs/a-b/apply?source=linkedin');
  expect(result.current.state).toEqual({ which: 'linkedin', ok: true });
  writeText.mockRejectedValueOnce(new Error('denied'));
  await act(() => result.current.copy('direct', 'https://credalent.example/jobs/a-b/apply'));
  expect(result.current.state).toEqual({ which: 'direct', ok: false });
});
