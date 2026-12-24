// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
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

// AIV-P1-376: a refused CV is never uploaded, and Remove clears a chosen one.
describe('the CV picker', () => {
  it.each([
    ['cv-sample.exe', 2048, 'wrongType'],
    ['cv-sample.pdf', 15 * 1024 * 1024, 'tooBig'],
  ] as const)('refuses %s with %s before any upload is asked for', (name, size, message) => {
    const requestApplyUpload = vi.fn();
    const { result } = renderHook(() =>
      useApplyController('slug', 'a@example.com', { fullName: '', location: '' }, services({ requestApplyUpload })),
    );
    const file = new File(['x'], name);
    Object.defineProperty(file, 'size', { value: size });
    act(() => result.current.onFile(file));
    expect(result.current.upload).toEqual({ phase: 'error', message });
    expect(result.current.file).toBeNull();
    expect(requestApplyUpload).not.toHaveBeenCalled();
  });

  it('shows the chosen file, and Remove clears it', () => {
    const { result } = renderHook(() =>
      useApplyController(
        'slug',
        'a@example.com',
        { fullName: '', location: '' },
        services({ requestApplyUpload: () => new Promise(() => undefined) }),
      ),
    );
    act(() => result.current.onFile(new File(['%PDF-1.7'], 'cv.pdf', { type: 'application/pdf' })));
    expect(result.current.file).toEqual({ name: 'cv.pdf', size: 8 });
    act(() => result.current.onRemoveFile());
    expect([result.current.file, result.current.upload]).toEqual([null, { phase: 'idle' }]);
  });
});

// AIV-P2-163: "Practical details (optional)".
const signedIn = (sendApplication: (input: unknown) => Promise<{ ok: true }>) =>
  renderHook(() =>
    useApplyController(
      'qa-lead',
      'sara@example.com',
      { fullName: 'Sara', location: 'Dubai, UAE' },
      services({ sendApplication }),
    ),
  );

describe('practical details', () => {
  // "Where you are based" (Dubai, UAE) stays the person's location: only the section's own fields become facts.
  it('go with the application as facts; empty fields as not given', async () => {
    const sendApplication = vi.fn(async (_input: unknown) => ({ ok: true }) as const);
    const { result } = signedIn(sendApplication);
    act(() => result.current.onDetails({ ...result.current.details, noticeDays: '60' }));
    act(() => result.current.onConsent(true));
    await act(async () => result.current.onSend());
    expect(sendApplication).toHaveBeenCalledWith(
      expect.objectContaining({
        facts: {
          salary: null,
          negotiable: null,
          noticeDays: 60,
          rightToWork: null,
          location: null,
          canWorkFromJobLocation: null,
          shifts: [],
        },
      }),
    );
  });

  it('a work link that is not a web address is flagged, and nothing is sent', async () => {
    const sendApplication = vi.fn(async (_input: unknown) => ({ ok: true }) as const);
    const { result } = signedIn(sendApplication);
    act(() => result.current.onLink(0, 'javascript:alert(1)'));
    act(() => result.current.onConsent(true));
    await act(async () => result.current.onSend());
    expect(result.current.errors).toEqual({ workLinks: 'linkInvalid' });
    expect(sendApplication).not.toHaveBeenCalled();
  });

  it('a detail breaking its rule is named at its field, and nothing is sent', async () => {
    const sendApplication = vi.fn(async (_input: unknown) => ({ ok: true }) as const);
    const { result } = signedIn(sendApplication);
    act(() =>
      result.current.onDetails({ ...result.current.details, salary: { min: '40000', max: '', currency: 'AED' } }),
    );
    act(() => result.current.onConsent(true));
    await act(async () => result.current.onSend());
    expect(result.current.detailsErrors).toEqual({ salary: 'applicationFacts.salary.amount' });
    expect(sendApplication).not.toHaveBeenCalled();
  });
});
