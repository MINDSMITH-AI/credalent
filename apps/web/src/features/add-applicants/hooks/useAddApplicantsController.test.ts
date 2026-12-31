/** @vitest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, type Mock } from 'vitest';
import type { DirectUpload } from '@/features/files';
import { useAddApplicantsController } from './useAddApplicantsController.ts';
import { zipSync } from 'fflate';

// AIV-P1-019, AIV-P1-165: several CVs per pick, each listed by its name with its own result, filed in saves of up to
// 200. Uploads are faked; synthetic file names and opaque ids only.
const JOB = '0190d4a2-0000-7000-9000-000000001031';
const refresh = vi.fn();
const sheet = {
  accept: '',
  upload: { phase: 'idle' },
  error: null,
  pending: false,
  onSelectFile: vi.fn(),
  onReset: vi.fn(),
};
vi.mock('@/features/sheet-import', () => ({ useSheetImportController: () => sheet }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('../services/addApplicants.ts', () => ({ addApplicants: vi.fn(), checkCvs: vi.fn(), discardCvs: vi.fn() }));
vi.mock('@/features/files', () => ({ uploadFile: vi.fn() }));

const MB = 1024 * 1024;
const pdf = (n: number, size = 1024) =>
  new File([new Uint8Array(size)], `cv-sample-${n}.pdf`, { type: 'application/pdf' });
const gif = new File([new Uint8Array(10)], 'photo-sample.gif', { type: 'image/gif' });
const idOf = (name: string) => `0190d4a2-0000-7000-8000-${name.replace(/\D/g, '').padStart(12, '0')}`;

/** Settles every file at once: clean, unless the limits refuse it, as the real uploadFile does first. */
const cleanUpload = vi.fn(async (_p: 'cv', file: File, set: (u: DirectUpload) => void) => {
  set(
    file.type === 'application/pdf' && file.size <= 10 * MB
      ? { phase: 'done', fileId: idOf(file.name) }
      : { phase: 'error', message: 'limits.cv' },
  );
  return idOf(file.name) as string | undefined;
});
const saved = (count: number, created = true) => ({
  ok: true as const,
  applications: Array.from({ length: count }, (_, i) => ({ applicationId: `a${i}`, created })),
});

/** The check before adding (AIV-P1-102): every CV someone new, unless `known` names its person. */
const checkOf = (known: Record<string, string> = {}, emails: Record<string, string[]> = {}) =>
  vi.fn(async (input: { fileIds: string[] }) => ({
    ok: true as const,
    checks: input.fileIds.map((fileId) => ({
      fileId,
      sha256: fileId,
      emails: emails[fileId] ?? [],
      byEmail: fileId in emails && fileId in known,
      key: known[fileId] ?? fileId,
      known: fileId in known,
      name: null,
      onJob: false,
      alsoIn: [],
      submitted: null,
    })),
  }));

function setup(
  addApplicants = vi.fn(async (input: { fileIds: string[] }) => saved(input.fileIds.length)),
  uploadFile: (...args: Parameters<typeof cleanUpload>) => Promise<unknown> = cleanUpload,
  checkCvs = checkOf(),
  max?: number,
) {
  const discardCvs = vi.fn(async () => undefined);
  const services = { addApplicants, uploadFile, checkCvs, discardCvs } as never;
  const { result, unmount } = renderHook(() => useAddApplicantsController(JOB, services, max));
  act(() => result.current.onOpenChange(true));
  return { result, addApplicants, uploadFile, checkCvs, discardCvs, unmount };
}
const pick = async (result: ReturnType<typeof setup>['result'], files: File[]) => {
  await act(async () => result.current.onSelectCvs(files));
  await waitFor(() => expect(result.current.checking).toBe(false));
};
const lines = (result: ReturnType<typeof setup>['result']) =>
  result.current.rows.map((r) => [r.name, r.added ?? (r.upload.phase === 'error' ? r.upload.message : r.upload.phase)]);

describe('Scenario Outline: Several files at once, each validated', () => {
  it('30 PDF and Word CVs: all 30 listed by name and ready', async () => {
    const { result } = setup();
    await pick(
      result,
      Array.from({ length: 30 }, (_, i) => pdf(i)),
    );
    expect(result.current.rows).toHaveLength(30);
    expect(result.current.readyCount).toBe(30);
    expect(result.current.over).toBe(0);
  });

  it('6 CVs and 1 image: 6 ready, the image refused with its reason, in pick order', async () => {
    const { result } = setup();
    await pick(result, [pdf(1), pdf(2), pdf(3), gif, pdf(4), pdf(5), pdf(6)]);
    expect(lines(result)).toEqual([
      ['cv-sample-1.pdf', 'done'],
      ['cv-sample-2.pdf', 'done'],
      ['cv-sample-3.pdf', 'done'],
      ['photo-sample.gif', 'limits.cv'],
      ['cv-sample-4.pdf', 'done'],
      ['cv-sample-5.pdf', 'done'],
      ['cv-sample-6.pdf', 'done'],
    ]);
  });

  it('1 CV over the size limit and 5 within it: 5 ready, the large one refused with the limit', async () => {
    const { result } = setup();
    await pick(result, [pdf(1, 11 * MB), pdf(2), pdf(3), pdf(4), pdf(5), pdf(6)]);
    expect(lines(result)[0]).toEqual(['cv-sample-1.pdf', 'limits.cv']);
    expect(result.current.readyCount).toBe(5);
  });

  // SAFETY: mutation check: withinList returned every file (no limit) -> this test failed (201 rows listed)
  it('a list limited to 200 (the upload link): the 201st is left out and counted; a later pick has no room', async () => {
    const { result } = setup(undefined, undefined, undefined, 200);
    const files = Array.from({ length: 201 }, (_, i) => pdf(i));
    await pick(result, files);
    expect(result.current.rows.map((r) => r.name)).toEqual(files.slice(0, 200).map((f) => f.name));
    expect(result.current.over).toBe(1);
    await pick(result, [pdf(999)]);
    expect([result.current.rows.length, result.current.over]).toEqual([200, 1]);
  });

  // The cause of the dev timeout this guards against: every upload polls with server actions, which a tab runs one at a time.
  it('uploads at most three files at a time', async () => {
    let running = 0;
    let most = 0;
    const slow = vi.fn(async (_p: 'cv', file: File, set: (u: DirectUpload) => void) => {
      most = Math.max(most, ++running);
      await new Promise((resolve) => setTimeout(resolve, 1));
      running--;
      set({ phase: 'done', fileId: idOf(file.name) });
    });
    const { result } = setup(undefined, slow);
    await pick(
      result,
      Array.from({ length: 10 }, (_, i) => pdf(i)),
    );
    await waitFor(() => expect(result.current.readyCount).toBe(10));
    expect([slow.mock.calls.length, most]).toEqual([10, 3]);
  });

  it('a second pick while uploads run joins the same queue: still at most three at a time', async () => {
    let running = 0;
    let most = 0;
    const slow = vi.fn(async (_p: 'cv', file: File, set: (u: DirectUpload) => void) => {
      most = Math.max(most, ++running);
      await new Promise((resolve) => setTimeout(resolve, 1));
      running--;
      set({ phase: 'done', fileId: idOf(file.name) });
    });
    const { result } = setup(undefined, slow);
    await pick(
      result,
      Array.from({ length: 5 }, (_, i) => pdf(i)),
    );
    await pick(
      result,
      Array.from({ length: 5 }, (_, i) => pdf(i + 5)),
    );
    await waitFor(() => expect(result.current.readyCount).toBe(10));
    // SAFETY: mutation check: started AT_ONCE workers per pick (ignoring workers.current) -> most was 6, this failed
    expect([slow.mock.calls.length, most]).toEqual([10, 3]);
  });

  // AIV-P1-111: one file fails and the others carry on.
  it('48 CVs, one refused: 47 ready of 48, 1 counted as failed; Remove drops only that row', async () => {
    const { result, addApplicants } = setup();
    act(() => result.current.onSourceChange('email'));
    act(() => result.current.onConfirmedChange(true));
    const files = Array.from({ length: 48 }, (_, i) => pdf(i, i === 7 ? 12 * MB : 1024));
    await pick(result, files);
    expect([result.current.readyCount, result.current.unsavedCount, result.current.failedCount]).toEqual([47, 48, 1]);
    expect(result.current.canSubmit).toBe(true);
    act(() => result.current.onRemove(result.current.rows[7]?.key ?? ''));
    expect(result.current.rows.map((r) => r.name)).toEqual(files.filter((_, i) => i !== 7).map((f) => f.name));
    expect([result.current.readyCount, result.current.unsavedCount, result.current.failedCount]).toEqual([47, 47, 0]);
    await act(async () => result.current.onSubmit());
    expect(addApplicants.mock.calls[0]?.[0].fileIds).toHaveLength(47);
    // Every row added: nothing waits, so the status line has nothing to count.
    expect(result.current.unsavedCount).toBe(0);
  });

  it('CVs already clean can be saved while another is still being checked', async () => {
    const uploads = vi.fn(async (_p: 'cv', file: File, set: (u: DirectUpload) => void) => {
      set(file.name.endsWith('-2.pdf') ? { phase: 'checking' } : { phase: 'done', fileId: idOf(file.name) });
    });
    const { result } = setup(undefined, uploads);
    act(() => result.current.onSourceChange('referral'));
    act(() => result.current.onConfirmedChange(true));
    await pick(result, [pdf(1), pdf(2)]);
    await waitFor(() => expect(result.current.readyCount).toBe(1));
    expect(result.current.canSubmit).toBe(true);
  });
});

describe('Scenario: Source and consent are asked once', () => {
  it('no source is chosen at first; the tick stays for the next save in this session and is gone when reopened', async () => {
    const { result, addApplicants } = setup();
    expect(result.current.source).toBe('');
    await pick(result, [pdf(1)]);
    act(() => result.current.onConfirmedChange(true));
    // SAFETY: mutation check: removed `source !== null &&` from canSubmit -> this assertion failed (the add button was enabled with no source)
    expect(result.current.canSubmit).toBe(false);
    act(() => result.current.onSourceChange('referral'));
    expect(result.current.canSubmit).toBe(true);
    await act(async () => result.current.onSubmit());
    expect(addApplicants).toHaveBeenCalledWith({
      jobId: JOB,
      rightToProcessConfirmed: true,
      source: 'referral',
      fileIds: [idOf('cv-sample-1.pdf')],
      batchId: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
    await pick(result, [pdf(2)]);
    expect([result.current.confirmed, result.current.canSubmit]).toEqual([true, true]);
    act(() => result.current.onOpenChange(false));
    act(() => result.current.onOpenChange(true));
    expect([result.current.confirmed, result.current.source, result.current.rows]).toEqual([false, '', []]);
  });

  // AIV-P1-104. SAFETY: mutation check: removed `confirmed &&` from canSubmit -> this assertion failed (the add button was enabled unticked)
  it('the add button waits for the tick', async () => {
    const { result } = setup();
    await pick(result, [pdf(1)]);
    act(() => result.current.onSourceChange('email'));
    expect(result.current.canSubmit).toBe(false);
  });
});

describe('Scenario: After adding, go to the ranking', () => {
  it('the added file names stay listed with their result, and the ranking is the next step', async () => {
    const addApplicants = vi.fn(async () => ({
      ok: true as const,
      applications: [
        { applicationId: 'a1', created: true },
        { applicationId: 'a2', created: false },
      ],
    }));
    const { result } = setup(addApplicants);
    await pick(result, [pdf(1), gif, pdf(2)]);
    expect(result.current.rankingHref).toBeNull();
    act(() => result.current.onSourceChange('linkedin'));
    act(() => result.current.onConfirmedChange(true));
    await act(async () => result.current.onSubmit());
    expect(lines(result)).toEqual([
      ['cv-sample-1.pdf', 'created'],
      ['photo-sample.gif', 'limits.cv'],
      ['cv-sample-2.pdf', 'sourceAdded'],
    ]);
    expect(result.current.rankingHref).toBe(`/app/jobs/${JOB}/candidates`);
    // The job header's count and the ranking re-read the new applicants (AIV-P1-086).
    expect(refresh).toHaveBeenCalled();
    // A new CV waiting for a save makes adding the next step again.
    await pick(result, [pdf(3)]);
    expect([result.current.rankingHref, result.current.readyCount]).toEqual([null, 1]);
  });
});

// AIV-P2-064. SAFETY: mutation check: removed the try/catch in onSubmit -> this test failed (unhandled rejection)
it.each([
  [new TypeError('Failed to fetch'), 'saveFailed'],
  [Object.assign(new Error('x'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;403' }), 'saveForbidden'],
] as const)(
  'Scenario Outline: A rejected save keeps the form: %s shows %s, the CVs and source stay',
  async (error, failure) => {
    const { result } = setup(vi.fn(async () => Promise.reject(error)));
    await pick(result, [pdf(1)]);
    act(() => result.current.onSourceChange('referral'));
    act(() => result.current.onConfirmedChange(true));
    await act(async () => result.current.onSubmit());
    expect([result.current.failure, result.current.source, result.current.readyCount]).toEqual([
      failure,
      'referral',
      1,
    ]);
    expect([result.current.canSubmit, result.current.pending]).toEqual([true, false]);
  },
);

it('Scenario: An old error does not return: closing the dialog drops running uploads and clears the list', async () => {
  const gate = Promise.withResolvers<void>();
  const hanging = vi.fn(async (_p: 'cv', file: File, set: (u: DirectUpload) => void) => {
    set({ phase: 'uploading', percent: 10 });
    await gate.promise;
    set({ phase: 'done', fileId: idOf(file.name) });
  });
  const { result } = setup(undefined, hanging);
  await pick(result, [pdf(1)]);
  act(() => result.current.onOpenChange(false));
  await act(async () => gate.resolve());
  expect([result.current.rows, result.current.failure]).toEqual([[], null]);
});

// AIV-P1-102: the check before adding, faked; the real one is in tests/integration/src/check-batch.test.ts.
describe('Scenario: Nothing is added until I confirm', () => {
  // SAFETY: mutation check: removed `unchecked.length === 0 &&` from canSubmit -> this test failed (the add button was enabled before the check answered)
  it('a CV cannot be added until its check has answered', async () => {
    const gate = Promise.withResolvers<void>();
    const check = checkOf();
    const slowCheck = vi.fn(async (input: { fileIds: string[] }) => {
      await gate.promise;
      return check(input);
    });
    const { result } = setup(undefined, undefined, slowCheck as never);
    act(() => result.current.onSourceChange('email'));
    act(() => result.current.onConfirmedChange(true));
    await act(async () => result.current.onSelectCvs([pdf(1)]));
    expect([result.current.readyCount, result.current.checking, result.current.canSubmit]).toEqual([1, true, false]);
    await act(async () => gate.resolve());
    await waitFor(() => expect(result.current.canSubmit).toBe(true));
  });

  it('two CVs of one person are one person after merging one duplicate', async () => {
    const SNEHA = 'person-sneha';
    const { result } = setup(
      undefined,
      undefined,
      checkOf({ [idOf('cv-sample-1.pdf')]: SNEHA, [idOf('cv-sample-2.pdf')]: SNEHA }),
    );
    await pick(result, [pdf(1), pdf(2), pdf(3)]);
    const { files, people, merged, repeats } = result.current.check;
    expect([files, people, merged, [...repeats]]).toEqual([3, 2, 1, [result.current.rows[1]?.key]]);
  });

  // AIV-P1-782: the list is checked ten at a time, so the rule "no other CV holds the address" is finished here.
  it('a CV known by its address is sent with the person shown; one whose address a later CV holds is someone new', async () => {
    const arjun = '0190d4a2-0000-7000-8000-00000000a001';
    const address = 'arjun.menon@example.com';
    const known = { [idOf('cv-sample-1.pdf')]: arjun };
    const alone = setup(undefined, undefined, checkOf(known, { [idOf('cv-sample-1.pdf')]: [address] }));
    await pick(alone.result, [pdf(1), pdf(2)]);
    act(() => alone.result.current.onSourceChange('email'));
    act(() => alone.result.current.onConfirmedChange(true));
    await act(async () => alone.result.current.onSubmit());
    expect(alone.addApplicants).toHaveBeenCalledWith(
      expect.objectContaining({ matched: [{ fileId: idOf('cv-sample-1.pdf'), personId: arjun }] }),
    );

    // An agency's address: on the 1st CV and, a call later, on the 12th.
    const agency = { [idOf('cv-sample-1.pdf')]: [address], [idOf('cv-sample-12.pdf')]: [address] };
    const shared = setup(undefined, undefined, checkOf(known, agency));
    await pick(
      shared.result,
      Array.from({ length: 12 }, (_, i) => pdf(i + 1)),
    );
    await waitFor(() => expect(shared.result.current.check.files).toBe(12));
    expect(shared.result.current.rows[0]?.check).toMatchObject({ known: false, byEmail: false, onJob: false });
    act(() => shared.result.current.onSourceChange('email'));
    act(() => shared.result.current.onConfirmedChange(true));
    await act(async () => shared.result.current.onSubmit());
    expect(shared.addApplicants.mock.calls[0]?.[0]).not.toHaveProperty('matched');
  });

  it('a refused check is shown, not retried by itself, and nothing can be added', async () => {
    const refused = vi.fn(async () => ({ ok: false as const, error: 'notAccepted' as const }));
    const { result } = setup(undefined, undefined, refused as never);
    act(() => result.current.onSourceChange('email'));
    act(() => result.current.onConfirmedChange(true));
    await act(async () => result.current.onSelectCvs([pdf(1)]));
    await waitFor(() => expect(result.current.checkError).toBe('notAccepted'));
    expect([refused.mock.calls.length, result.current.canSubmit]).toEqual([1, false]);
  });
});

// SAFETY: mutation check: set only `failure` in the check's catch (no checkError) -> this test failed (checking stayed true)
it('a check that throws is shown once and not retried on the next render', async () => {
  const thrown = vi.fn(async () => Promise.reject(new TypeError('Failed to fetch')));
  const { result } = setup(undefined, undefined, thrown as never);
  await act(async () => result.current.onSelectCvs([pdf(1)]));
  await waitFor(() => expect(result.current.failure).toBe('saveFailed'));
  act(() => result.current.onSourceChange('email'));
  act(() => result.current.onConfirmedChange(true));
  expect([thrown.mock.calls.length, result.current.checking, result.current.canSubmit]).toEqual([1, false, false]);
});

describe('Scenario: Confirming twice adds once', () => {
  it('the same CVs keep their save key after a failed save; other CVs get a new one', async () => {
    const add = vi
      .fn<(input: { fileIds: string[]; batchId: string }) => Promise<ReturnType<typeof saved>>>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue(saved(1));
    const { result } = setup(add as never);
    act(() => result.current.onSourceChange('email'));
    act(() => result.current.onConfirmedChange(true));
    await pick(result, [pdf(1)]);
    await act(async () => result.current.onSubmit());
    await act(async () => result.current.onSubmit());
    await pick(result, [pdf(2)]);
    await act(async () => result.current.onSubmit());
    // The save sent before goes again as it was, and the new CV in a save of its own.
    const [first, second, third, fourth] = add.mock.calls.map(([input]) => input);
    expect([second, third]).toEqual([first, first]);
    expect(fourth?.batchId).not.toBe(first?.batchId);
    expect(fourth?.fileIds).toEqual([idOf('cv-sample-2.pdf')]);
  });
});

// SAFETY: mutation check: removed the one-save condition from the pinned saves -> this test failed (two saves)
it('a list of one save (the upload link): after a failed save, a CV added since goes with it, in one save', async () => {
  const add = vi.fn(async (input: { fileIds: string[] }) => saved(input.fileIds.length));
  add.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  const { result } = setup(add, undefined, undefined, 200);
  act(() => result.current.onSourceChange('email'));
  act(() => result.current.onConfirmedChange(true));
  await pick(result, [pdf(1)]);
  await act(async () => result.current.onSubmit());
  await pick(result, [pdf(2)]);
  await act(async () => result.current.onSubmit());
  expect(add.mock.calls.map(([input]) => input.fileIds.length)).toEqual([1, 2]);
});

// AIV-P1-267: "the upload fails: an error says which files did not upload, and Try again keeps the rest".
describe('Scenario: Try again sends a file whose upload did not finish, and keeps the rest', () => {
  it('retries only that file; the others keep their state', async () => {
    let failOnce = true;
    const flaky = vi.fn(async (_p: 'cv', file: File, set: (u: DirectUpload) => void) => {
      if (file.name === 'cv-sample-2.pdf' && failOnce) {
        failOnce = false;
        return set({ phase: 'error', message: 'failed' });
      }
      set({ phase: 'done', fileId: idOf(file.name) });
    });
    const { result } = setup(undefined, flaky);
    await pick(result, [pdf(1), pdf(2), pdf(3)]);
    expect(lines(result)).toEqual([
      ['cv-sample-1.pdf', 'done'],
      ['cv-sample-2.pdf', 'failed'],
      ['cv-sample-3.pdf', 'done'],
    ]);
    const failed = result.current.rows[1]?.key ?? '';
    await act(async () => result.current.onRetry(failed));
    await waitFor(() => expect(result.current.readyCount).toBe(3));
    expect(lines(result)).toEqual([
      ['cv-sample-1.pdf', 'done'],
      ['cv-sample-2.pdf', 'done'],
      ['cv-sample-3.pdf', 'done'],
    ]);
    // Only the failed file went again.
    expect(flaky.mock.calls.map(([, file]) => file.name)).toEqual([
      'cv-sample-1.pdf',
      'cv-sample-2.pdf',
      'cv-sample-3.pdf',
      'cv-sample-2.pdf',
    ]);
  });

  it('a removed row cannot be sent again', async () => {
    const failing = vi.fn(async (_p: 'cv', _f: File, set: (u: DirectUpload) => void) =>
      set({ phase: 'error', message: 'failed' }),
    );
    const { result } = setup(undefined, failing);
    await pick(result, [pdf(1)]);
    const key = result.current.rows[0]?.key ?? '';
    act(() => result.current.onRemove(key));
    await act(async () => result.current.onRetry(key));
    expect(failing).toHaveBeenCalledTimes(1);
    expect(result.current.rows).toEqual([]);
  });
});

// AIV-P1-530: nothing stays stored for CVs the recruiter did not add.
describe('Scenario: Closing without adding discards the uploads', () => {
  it('Cancel deletes what this session uploaded; leaving the page does too', async () => {
    const closed = setup();
    await pick(closed.result, [pdf(1), pdf(2)]);
    act(() => closed.result.current.onOpenChange(false));
    expect(closed.discardCvs).toHaveBeenCalledExactlyOnceWith({
      jobId: JOB,
      fileIds: [pdf(1), pdf(2)].map((f) => idOf(f.name)),
    });

    const left = setup();
    await pick(left.result, [pdf(3)]);
    left.unmount();
    expect(left.discardCvs).toHaveBeenCalledExactlyOnceWith({ jobId: JOB, fileIds: [idOf(pdf(3).name)] });
  });

  it('CVs that were added are not discarded', async () => {
    const { result, discardCvs } = setup();
    await pick(result, [pdf(1)]);
    act(() => result.current.onSourceChange('email'));
    act(() => result.current.onConfirmedChange(true));
    await act(async () => result.current.onSubmit());
    act(() => result.current.onOpenChange(false));
    expect(discardCvs).not.toHaveBeenCalled();
  });

  it('an upload still running when the dialog closes is discarded once it ends', async () => {
    const gate = Promise.withResolvers<void>();
    const slow = vi.fn(async (purpose: 'cv', file: File, set: (u: DirectUpload) => void) => {
      await gate.promise;
      return cleanUpload(purpose, file, set);
    });
    const { result, discardCvs } = setup(undefined, slow);
    await act(async () => result.current.onSelectCvs([pdf(1)]));
    act(() => result.current.onOpenChange(false));
    expect(discardCvs).not.toHaveBeenCalled();
    await act(async () => gate.resolve());
    expect(discardCvs).toHaveBeenCalledExactlyOnceWith({ jobId: JOB, fileIds: [idOf(pdf(1).name)] });
  });
});

describe('A ready CV taken off the list', () => {
  it('is deleted from storage at once, and not again on close', async () => {
    const { result, discardCvs } = setup();
    act(() => result.current.onSelectCvs([pdf(1)]));
    await waitFor(() => expect(result.current.readyCount).toBe(1));
    act(() => result.current.onRemove(result.current.rows[0]?.key ?? ''));
    expect(result.current.rows).toEqual([]);
    expect(discardCvs).toHaveBeenCalledWith({ jobId: JOB, fileIds: [idOf('cv-sample-1.pdf')] });
    act(() => result.current.onOpenChange(false));
    expect(discardCvs).toHaveBeenCalledTimes(1);
  });
});

describe('A file removed while a check is in flight', () => {
  it('still checks the CV that finished meanwhile', async () => {
    let release: (() => void) | undefined;
    const inner = checkOf();
    const checkCvs = vi.fn(
      (input: { fileIds: string[] }) =>
        new Promise<Awaited<ReturnType<typeof inner>>>((resolve) => {
          release = () => void inner(input).then(resolve);
        }),
    );
    const { result } = setup(undefined, cleanUpload, checkCvs);
    act(() => result.current.onSelectCvs([pdf(1)]));
    await waitFor(() => expect(checkCvs).toHaveBeenCalledTimes(1));
    act(() => result.current.onSelectCvs([pdf(2)]));
    await waitFor(() => expect(result.current.readyCount).toBe(2));
    act(() => result.current.onRemove(result.current.rows[0]?.key ?? ''));
    await act(async () => release?.());
    await waitFor(() => expect(checkCvs).toHaveBeenCalledTimes(2));
  });
});

const zipOf = (names: string[]) =>
  new File([zipSync(Object.fromEntries(names.map((n) => [n, new Uint8Array([1])]))) as BlobPart], 'sample.zip');
/** As `cleanUpload`, typed by the name: a file out of a zip has no type of its own. */
const anyUpload = vi.fn(async (_p: 'cv', file: File, set: (u: DirectUpload) => void) => {
  set({ phase: 'done', fileId: idOf(file.name) });
  return idOf(file.name) as string | undefined;
});
const cvs = (count: number) => Array.from({ length: count }, (_, i) => pdf(i + 1, 1));
type Save = (input: { fileIds: string[]; batchId: string }) => Promise<ReturnType<typeof saved>>;

async function ready(add: Mock<Save>, count = 300, checkCvs = checkOf()) {
  const hook = setup(add as never, anyUpload, checkCvs);
  act(() => {
    hook.result.current.onSourceChange('email');
    hook.result.current.onConfirmedChange(true);
  });
  await pick(hook.result, cvs(count));
  await waitFor(() => expect(hook.result.current.canSubmit).toBe(true));
  return hook;
}

/** A save that waits until the test lets it answer. */
async function savingFirst() {
  const held: (() => void)[] = [];
  const add = vi.fn<Save>(async (input) => saved(input.fileIds.length));
  add.mockImplementationOnce(
    (input) => new Promise((resolve) => held.push(() => resolve(saved(input.fileIds.length)))),
  );
  const hook = await ready(add);
  act(() => hook.result.current.onSubmit());
  return { ...hook, add, answer: () => act(async () => held[0]?.()) };
}

describe('A zip, a folder and more than one save (AIV-P2-166)', () => {
  it('a zip: its CVs are listed, uploaded and checked, the rest left out; nothing is added', async () => {
    const { result, addApplicants } = setup(undefined, anyUpload);
    await act(async () => result.current.onSelectCvs([zipOf(['a/cv-1.pdf', 'cv-2.docx', 'notes.txt', '__MACOSX/x'])]));
    await waitFor(() => expect(result.current.readyCount).toBe(2));
    expect(result.current.rows.map((r) => r.name)).toEqual(['cv-1.pdf', 'cv-2.docx']);
    expect(result.current.leftOut).toEqual([{ name: 'notes.txt', reason: 'type' }]);
    expect(addApplicants).not.toHaveBeenCalled();
  });

  it('a refused zip says why and uploads nothing; the next pick clears it', async () => {
    const { result } = setup();
    const upload = cleanUpload.mock.calls.length;
    await act(async () => result.current.onSelectCvs([zipOf(['notes.txt'])]));
    await waitFor(() => expect(result.current.pickErrors).toEqual([{ name: 'sample.zip', error: 'zipEmpty' }]));
    expect([result.current.rows, cleanUpload.mock.calls.length]).toEqual([[], upload]);
    await pick(result, [pdf(1)]);
    expect(result.current.pickErrors).toEqual([]);
  });

  it('a zip still opening when the dialog closes lists and uploads nothing', async () => {
    const { result } = setup();
    const uploads = cleanUpload.mock.calls.length;
    act(() => result.current.onSelectCvs([zipOf(['cv-1.pdf'])]));
    act(() => result.current.onOpenChange(false));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect([result.current.rows, cleanUpload.mock.calls.length]).toEqual([[], uploads]);
  });

  it('a folder: its CVs are listed and everything else left out', async () => {
    const { result } = setup();
    await act(async () =>
      result.current.onSelectFolder(
        Promise.resolve([
          { file: pdf(1), path: 'cvs/a/cv-sample-1.pdf' },
          { file: new File(['x'], 'photo-sample.png'), path: 'cvs/photo-sample.png' },
          { file: new File(['x'], '.DS_Store'), path: 'cvs/.DS_Store' },
        ]),
      ),
    );
    expect(result.current.rows.map((r) => r.name)).toEqual(['cv-sample-1.pdf']);
    expect(result.current.leftOut).toEqual([{ name: 'photo-sample.png', reason: 'type' }]);
    // The next pick lists only its own.
    await pick(result, [pdf(2)]);
    expect(result.current.leftOut).toEqual([]);
  });

  it('300 CVs: checked in calls of at most 10, one person merged across them', async () => {
    const checkCvs = checkOf({ [idOf('cv-sample-1.pdf')]: 'p1', [idOf('cv-sample-300.pdf')]: 'p1' });
    const { result } = await ready(vi.fn<Save>(), 300, checkCvs);
    expect(Math.max(...checkCvs.mock.calls.map(([input]) => input.fileIds.length))).toBe(10);
    expect(result.current.check).toMatchObject({ files: 300, people: 299, merged: 1 });
  });

  it('300 CVs: two saves of 200 and 100, each with its own key and the one confirmation, the total once', async () => {
    const add = vi.fn<Save>(async (input) => saved(input.fileIds.length));
    const { result } = await ready(add);
    await act(async () => result.current.onSubmit());
    const inputs = add.mock.calls.map(([input]) => input);
    expect(inputs.map((i) => i.fileIds.length)).toEqual([200, 100]);
    expect(new Set(inputs.map((i) => i.batchId)).size).toBe(2);
    // One add: the intake module reads its saves together by this prefix.
    expect(new Set(inputs.map((i) => i.batchId.slice(0, 24))).size).toBe(1);
    expect(inputs).toEqual(
      inputs.map(() => expect.objectContaining({ rightToProcessConfirmed: true, source: 'email' })),
    );
    expect(result.current.result).toMatchObject({ ok: true });
    expect(result.current.result?.ok && result.current.result.applications).toHaveLength(300);
  });

  it('the second save fails: 200 are Added, the retry sends only the 100 under the same key', async () => {
    const add = vi.fn<Save>(async (input) => saved(input.fileIds.length));
    add.mockImplementationOnce(async (input) => saved(input.fileIds.length));
    add.mockRejectedValueOnce(new Error('offline'));
    const { result } = await ready(add);
    await act(async () => result.current.onSubmit());
    expect(result.current.rows.filter((r) => r.added)).toHaveLength(200);
    expect([result.current.readyCount, result.current.failure]).toEqual([100, 'saveFailed']);
    await act(async () => result.current.onSubmit());
    const [, second, third] = add.mock.calls.map(([input]) => input);
    expect(third).toEqual(second);
    expect(add).toHaveBeenCalledTimes(3);
    expect(result.current.rows.filter((r) => r.added)).toHaveLength(300);
  });

  it('cannot be closed while saving, so every save is seen', async () => {
    const { result, add, answer } = await savingFirst();
    act(() => result.current.onOpenChange(false));
    expect(result.current.open).toBe(true);
    await answer();
    await waitFor(() => expect(add).toHaveBeenCalledTimes(2));
    act(() => result.current.onOpenChange(false));
    expect(result.current.open).toBe(false);
  });

  it('the page left while saving: the later save still goes, and nothing confirmed is deleted', async () => {
    const { add, answer, unmount, discardCvs } = await savingFirst();
    unmount();
    await answer();
    await waitFor(() => expect(add).toHaveBeenCalledTimes(2));
    expect(discardCvs).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed the "alreadyAdded is in" line -> this test failed (the second save was never sent)
  it('a save that committed and lost its answer: the retry counts it as added and sends the rest', async () => {
    const add = vi.fn<Save>(async (input) => saved(input.fileIds.length));
    add.mockRejectedValueOnce(new Error('offline'));
    add.mockResolvedValueOnce({ ok: false, error: 'alreadyAdded' } as never);
    const { result } = await ready(add);
    await act(async () => result.current.onSubmit());
    await act(async () => result.current.onSubmit());
    const [first, again, rest] = add.mock.calls.map(([input]) => input);
    expect(again).toEqual(first);
    expect(rest?.fileIds).toHaveLength(100);
    expect(result.current.rows.filter((r) => r.added)).toHaveLength(300);
    expect(result.current.result?.ok && result.current.result.applications).toHaveLength(300);
  });

  it('a folder still being read when the dialog closes lists and uploads nothing', async () => {
    const { result } = setup();
    const uploads = cleanUpload.mock.calls.length;
    const held: ((files: { file: File; path: string }[]) => void)[] = [];
    act(() => result.current.onSelectFolder(new Promise((resolve) => held.push(resolve))));
    act(() => result.current.onOpenChange(false));
    await act(async () => held[0]?.([{ file: pdf(1), path: 'cvs/cv-sample-1.pdf' }]));
    expect([result.current.rows, cleanUpload.mock.calls.length]).toEqual([[], uploads]);
  });

  it('a folder that cannot be read says so; a zip dropped beside a folder is opened', async () => {
    const { result } = setup(undefined, anyUpload);
    await act(async () => result.current.onSelectFolder(Promise.reject(new Error('denied'))));
    expect(result.current.pickErrors).toEqual([{ name: '', error: 'folderUnreadable' }]);
    await act(async () =>
      result.current.onSelectFolder(
        Promise.resolve([
          { file: pdf(1), path: 'cvs/cv-sample-1.pdf' },
          { file: zipOf(['cv-2.pdf']), path: 'sample.zip' },
        ]),
      ),
    );
    await waitFor(() => expect(result.current.rows.map((r) => r.name)).toEqual(['cv-sample-1.pdf', 'cv-2.pdf']));
    expect(result.current.pickErrors).toEqual([]);
  });
});
