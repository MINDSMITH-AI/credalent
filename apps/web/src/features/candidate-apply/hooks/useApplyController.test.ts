// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type * as actions from '../services/apply.ts';
import { useApplyController } from './useApplyController.ts';

vi.mock('../services/apply.ts', () => ({}));
vi.mock('@/features/files/services/files.ts', () => ({}));
vi.mock('@/features/files/services/putBlob.ts', () => ({ putBlob: async () => true }));

const ticket = { ok: true, fileId: 'f1', uploadUrl: 'https://blob.credalent.example/f1' } as const;
const services = (patch: object) =>
  ({
    requestApplyUpload: async () => ticket,
    completeApplyUpload: async () => 'clean',
    ...patch,
  }) as unknown as typeof actions;

// AIV-P3-016: a session that ended is not a failed upload, which "Try again" could never mend.
it.each<[string, object]>([
  ['asking to upload', { requestApplyUpload: async () => ({ ok: false, error: 'accountNeeded' }) }],
  ['completing it', { completeApplyUpload: async () => 'accountNeeded' }],
  ['polling its scan', { completeApplyUpload: async () => 'pending', applyUploadStatus: async () => 'accountNeeded' }],
])(
  'signed out while %s: the form says to sign in, keeps what was typed and shows no upload error',
  async (_, patch) => {
    const { result } = renderHook(() =>
      useApplyController('qa-lead', 'sara@example.com', { fullName: 'Sara', location: '' }, services(patch)),
    );
    act(() => result.current.onChange('location', 'Riyadh'));
    act(() => result.current.onFile(new File(['%PDF-1.7'], 'cv.pdf', { type: 'application/pdf' })));
    await waitFor(() => expect(result.current.failure).toBe('accountNeeded'), { timeout: 4000 });
    expect(result.current.upload).toEqual({ phase: 'idle' });
    expect(result.current.values.location).toBe('Riyadh');
  },
);

it('a later upload that works clears the message', async () => {
  const requestApplyUpload = vi
    .fn()
    .mockResolvedValueOnce({ ok: false, error: 'accountNeeded' })
    .mockResolvedValue(ticket);
  const { result } = renderHook(() =>
    useApplyController(
      'qa-lead',
      'sara@example.com',
      { fullName: 'Sara', location: '' },
      services({ requestApplyUpload }),
    ),
  );
  const cv = new File(['%PDF-1.7'], 'cv.pdf', { type: 'application/pdf' });
  act(() => result.current.onFile(cv));
  await waitFor(() => expect(result.current.failure).toBe('accountNeeded'));
  act(() => result.current.onFile(cv));
  await waitFor(() => expect(result.current.upload).toEqual({ phase: 'done', fileId: 'f1' }));
  expect(result.current.failure).toBeNull();
});
