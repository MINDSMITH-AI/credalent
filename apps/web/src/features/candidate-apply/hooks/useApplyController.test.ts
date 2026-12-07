// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type * as actions from '../services/apply.ts';
import { useApplyController } from './useApplyController.ts';

vi.mock('../services/apply.ts', () => ({}));
vi.mock('@/features/files/services/files.ts', () => ({}));
vi.mock('@/features/files/services/putBlob.ts', () => ({ putBlob: async () => true }));

const FILE = '0190d4a2-0000-7000-8000-00000000f001';
const ticket = { ok: true, fileId: FILE, uploadUrl: 'https://blob.credalent.example/cv' } as const;
const services = (patch: object) =>
  ({
    requestApplyUpload: async () => ticket,
    completeApplyUpload: async () => 'clean',
    sendApplication: async () => ({ ok: false, error: 'failed' }),
    ...patch,
  }) as unknown as typeof actions;

// AIV-P3-016: a session that ended is not a failed upload, which "Try again" could never mend.
it.each<[string, object]>([
  ['asking to upload', { requestApplyUpload: async () => ({ ok: false, error: 'accountNeeded' }) }],
  ['completing it', { completeApplyUpload: async () => 'accountNeeded' }],
  ['polling its scan', { completeApplyUpload: async () => 'pending', applyUploadStatus: async () => 'accountNeeded' }],
])(
  'signed out while %s: the form says to sign in, keeps what was typed and the picker keeps saying to choose the CV again',
  async (_, patch) => {
    const { result } = renderHook(() =>
      useApplyController('qa-lead', 'sara@example.com', { fullName: 'Sara', location: '' }, services(patch)),
    );
    act(() => result.current.onChange('location', 'Riyadh'));
    act(() => result.current.onFile(new File(['%PDF-1.7'], 'cv.pdf', { type: 'application/pdf' })));
    await waitFor(() => expect(result.current.failure).toBe('accountNeeded'), { timeout: 4000 });
    const notUploaded = { phase: 'error', message: 'signedOut' };
    expect(result.current.upload).toEqual(notUploaded);
    expect(result.current.values.location).toBe('Riyadh');
    // A send clears the form's own message, never the picker's.
    act(() => result.current.onConsent(true));
    act(() => result.current.onSend());
    await waitFor(() => expect(result.current.failure).toBe('failed'));
    expect(result.current.upload).toEqual(notUploaded);
  },
);

it('the CV chosen again after signing in clears both messages and goes with the application', async () => {
  const sendApplication = vi.fn(async (_input: unknown) => ({ ok: true }));
  const requestApplyUpload = vi
    .fn()
    .mockResolvedValueOnce({ ok: false, error: 'accountNeeded' })
    .mockResolvedValue(ticket);
  const { result } = renderHook(() =>
    useApplyController(
      'qa-lead',
      'sara@example.com',
      { fullName: 'Sara', location: '' },
      services({ requestApplyUpload, sendApplication }),
    ),
  );
  const cv = new File(['%PDF-1.7'], 'cv.pdf', { type: 'application/pdf' });
  act(() => result.current.onFile(cv));
  await waitFor(() => expect(result.current.failure).toBe('accountNeeded'));
  act(() => result.current.onFile(cv));
  await waitFor(() => expect(result.current.upload).toEqual({ phase: 'done', fileId: FILE }));
  expect(result.current.failure).toBeNull();
  act(() => result.current.onConsent(true));
  act(() => result.current.onSend());
  await waitFor(() => expect(result.current.phase).toBe('sent'));
  expect(sendApplication).toHaveBeenCalledWith(expect.objectContaining({ cvFileId: FILE }));
});
