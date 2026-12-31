import type { Purpose } from '@credalent/files';
import type { CvCheck, ReceiveBatchInput } from '@credalent/intake';
import type { WorkspaceContext } from '@credalent/workspaces';
import { describe, expect, it, vi } from 'vitest';
import { checkCleanCvs, linkCleanCvs } from './linkCleanCvs.ts';

// AIV-P1-019: the files module's record decides what is linked. Synthetic opaque ids only.
const JOB = '0190d4a2-0000-7000-9000-000000001031';
const ids = ['f1', 'f2', 'f3'].map((n) => `0190d4a2-0000-7000-8000-0000000000${n}`);
const hash = (n: number) => n.toString(16).padStart(64, '0');
const ctx = {} as WorkspaceContext;
const BATCH = '0190d4a2-0000-7000-8000-0000000000b1';
const person = { displayName: 'Unnamed applicant', synthetic: true };

function ports(clean: Record<string, { purpose: Purpose; sha256: string } | null>) {
  const files = { findCleanUpload: vi.fn(async (_: WorkspaceContext, id: string) => clean[id] ?? null) };
  const intake = {
    checkBatch: vi.fn(async (_: WorkspaceContext, input: { cvHashes: string[] }) =>
      input.cvHashes.map((h) => ({
        personId: h === hash(0) ? 'p0' : null,
        displayName: null,
        onJob: false,
        alsoIn: [],
        submitted: null,
      })),
    ),
    receiveBatch: vi.fn(async (_: WorkspaceContext, input: ReceiveBatchInput) => ({
      batchId: 'b',
      applications: input.arrivals.map((a) => ({
        applicationId: `app-${a.person.identifiers[0]?.value}`,
        personId: 'p',
        sourceId: 's',
        created: true,
      })),
    })),
  };
  return { files, intake: { ...intake, checkCvEmails: vi.fn(async () => new Map<string, CvCheck[]>()) } };
}

describe('linkCleanCvs', () => {
  it('Scenario: Manual upload with a source: 3 clean CVs from LinkedIn are 3 CV-only applicants', async () => {
    const p = ports(Object.fromEntries(ids.map((id, i) => [id, { purpose: 'cv', sha256: hash(i) }])));
    const result = await linkCleanCvs(
      p,
      ctx,
      { jobId: JOB, rightToProcessConfirmed: true, source: 'linkedin', fileIds: ids, batchId: BATCH },
      person,
    );
    expect(result).toMatchObject({ ok: true, applications: [{ created: true }, { created: true }, { created: true }] });
    // Scenario: Each save of Add applicants is its own batch: one call for the three, under the wording key.
    expect(p.intake.receiveBatch).toHaveBeenCalledOnce();
    expect(p.intake.receiveBatch).toHaveBeenCalledWith(ctx, {
      jobId: JOB,
      rightToProcessConfirmed: true,
      wordingKey: 'import.rightToProcess.v1',
      batchId: BATCH,
      arrivals: [0, 1, 2].map((i) => ({
        person: {
          displayName: 'Unnamed applicant',
          synthetic: true,
          identifiers: [{ type: 'cv_hash', value: hash(i) }],
        },
        source: 'linkedin',
        fileIds: [ids[i]],
      })),
    });
  });

  // SAFETY: mutation check: linked each file without waiting for findCleanUpload's answer (`clean?.purpose !== 'cv'` check removed) -> this test failed (receiveBatch called)
  it.each([
    ['pending, infected or rejected (not clean)', null],
    ['clean but not a CV', { purpose: 'evidence' as const, sha256: hash(9) }],
  ])('a file that is %s links nothing, not even the clean ones before it', async (_, refused) => {
    const p = ports({ [ids[0] ?? '']: { purpose: 'cv', sha256: hash(0) }, [ids[1] ?? '']: refused });
    const result = await linkCleanCvs(
      p,
      ctx,
      { jobId: JOB, rightToProcessConfirmed: true, source: 'email', fileIds: ids.slice(0, 2), batchId: BATCH },
      person,
    );
    expect(result).toEqual({ ok: false, error: 'notAccepted' });
    expect(p.intake.receiveBatch).not.toHaveBeenCalled();
  });

  // AIV-P1-111. SAFETY: mutation check: removed the `clean?.purpose !== 'cv'` check -> this test failed (receiveBatch called with 200)
  it('a 200-CV save with one evidence file among the CVs links nothing', async () => {
    const many = Array.from({ length: 200 }, (_, i) => `0190d4a2-0000-7000-8000-${String(i).padStart(12, '0')}`);
    const p = ports(
      Object.fromEntries(many.map((id, i) => [id, { purpose: i === 150 ? 'evidence' : 'cv', sha256: hash(i) }])),
    );
    const input = {
      jobId: JOB,
      rightToProcessConfirmed: true as const,
      source: 'email' as const,
      fileIds: many,
      batchId: BATCH,
    };
    expect(await linkCleanCvs(p, ctx, input, person)).toEqual({ ok: false, error: 'notAccepted' });
    expect(p.intake.receiveBatch).not.toHaveBeenCalled();
  });
});

// AIV-P1-102: the check re-reads every file as the save does.
describe('checkCleanCvs', () => {
  it('keys each clean CV by its person, or by its hash for someone new', async () => {
    const p = ports(Object.fromEntries(ids.map((id, i) => [id, { purpose: 'cv', sha256: hash(i) }])));
    const nothing = { emails: [], byEmail: false, name: null, onJob: false, alsoIn: [], submitted: null };
    const result = await checkCleanCvs(p, ctx, { jobId: JOB, fileIds: ids.slice(0, 2) });
    expect(result).toEqual({
      ok: true,
      checks: [
        { fileId: ids[0], key: 'p0', sha256: hash(0), known: true, ...nothing },
        { fileId: ids[1], key: hash(1), sha256: hash(1), known: false, ...nothing },
      ],
    });
  });

  // SAFETY: mutation check: removed the `clean?.purpose !== 'cv'` check -> this test failed (checkBatch called)
  it('a file that is not a clean CV checks nothing', async () => {
    const p = ports({ [ids[0] ?? '']: { purpose: 'cv', sha256: hash(0) }, [ids[1] ?? '']: null });
    expect(await checkCleanCvs(p, ctx, { jobId: JOB, fileIds: ids.slice(0, 2) })).toEqual({
      ok: false,
      error: 'notAccepted',
    });
    expect(p.intake.checkBatch).not.toHaveBeenCalled();
  });
});

const whole = (body: string | null | undefined) => (typeof body !== 'string' ? null : { body, boxes: '', margin: '' });
// AIV-P1-782: Arjun Menon is on the job; what makes a CV his, and what does not.
describe('Scenario: Someone already on the job is recognised', () => {
  const ADDRESS = 'arjun.menon@example.com';
  const ARJUN = '0190d4a2-0000-7000-8000-00000000a001';
  const arjun: CvCheck = { personId: ARJUN, displayName: 'Arjun Menon', onJob: true, alsoIn: [], submitted: null };
  const his = `ARJUN MENON\nDubai · ${ADDRESS}\nPlatform engineer`;
  /** The files f2 and f3 hold these texts; both are new files. */
  const reading = (texts: (string | null)[], people = [arjun]) => {
    const p = ports(Object.fromEntries(ids.map((id, i) => [id, { purpose: 'cv', sha256: hash(i) }])));
    p.intake.checkCvEmails.mockResolvedValue(new Map([[ADDRESS, people]]));
    return { ...p, texts: new Map(ids.slice(1).map((id, i) => [id, whole(texts[i])])) };
  };
  const files = ids.slice(1);
  const checksOf = async (p: ReturnType<typeof reading>) => {
    const result = await checkCleanCvs(p, ctx, { jobId: JOB, fileIds: files });
    return result.ok ? result.checks : [];
  };

  it('a new CV with his one address and his name is his, already on this job', async () => {
    const [first, second] = await checksOf(reading([his, 'Sneha Iyer sneha.iyer@example.com']));
    expect(first).toMatchObject({ key: ARJUN, byEmail: true, known: true, name: 'Arjun Menon', onJob: true });
    expect(second).toMatchObject({ key: hash(2), byEmail: false, known: false, onJob: false });
  });

  // SAFETY: mutation check: dropped `more.length === 0` -> "two addresses" failed; `size === 1` -> "another CV" failed;
  // the isOwner filter -> "without his name" failed; `!another` -> "two records" failed;
  // `!besideReferee` in isOwner -> "beside a referee" failed; `opensWith` in isOwner -> "named further down" failed
  it.each([
    ['two addresses: one may be a referee', [`${his}\nReferee: priya.nair@example.com`, ''], [arjun]],
    ['another CV of the upload holds it: an agency', [his, `Sneha Iyer ${ADDRESS}`], [arjun]],
    ['without his name: a referee sent his own CV', [`Priya Nair ${ADDRESS}`, ''], [arjun]],
    ['only a referee is on record', [`Priya Nair\nReferee: Arjun Menon, ${ADDRESS}`, ''], [arjun]],
    [
      'his address beside a referee, under his name',
      [`Arjun Menon Prize 2025\nPriya Nair\nReferences: ${ADDRESS}`, ''],
      [arjun],
    ],
    [
      'he is named further down',
      [`Priya Nair\n${'Built payment systems. '.repeat(10)}With Arjun Menon, ${ADDRESS}`, ''],
      [arjun],
    ],
    ['two records fit: a person merges them first', [his, ''], [arjun, { ...arjun, personId: 'p2' }]],
    ['his record has no name yet', [his, ''], [{ ...arjun, displayName: null }]],
    ['the CV cannot be read', [null, ''], [arjun]],
  ])('%s: a new candidate, as before', async (_, texts, people) => {
    expect((await checksOf(reading(texts, people)))[0]).toMatchObject({ key: hash(1), known: false, byEmail: false });
  });

  const save = (p: ReturnType<typeof reading>, matched?: { fileId: string; personId: string }[]) =>
    linkCleanCvs(
      p,
      ctx,
      {
        jobId: JOB,
        rightToProcessConfirmed: true,
        source: 'email',
        fileIds: files,
        batchId: BATCH,
        ...(matched && { matched }),
      },
      person,
    );
  const filedAs = (p: ReturnType<typeof reading>) =>
    p.intake.receiveBatch.mock.calls[0]?.[1].arrivals.map((a) => a.person.personId);
  const F2 = files[0] ?? '';

  it('the save files it under him only when it was shown, and asks again whose it is', async () => {
    const shown = reading([his, '']);
    await save(shown, [{ fileId: F2, personId: ARJUN }]);
    expect(filedAs(shown)).toEqual([ARJUN, undefined]);
    // Never shown to the recruiter (the chat tool): someone new, for the duplicate prompt.
    const unseen = reading([his, '']);
    await save(unseen);
    expect(filedAs(unseen)).toEqual([undefined, undefined]);
    // The browser's word alone is nothing: another person's CV, or another person named.
    const claimed = reading(['Sneha Iyer sneha.iyer@example.com', his]);
    await save(
      claimed,
      files.map((fileId, i) => ({ fileId, personId: i ? 'p9' : ARJUN })),
    );
    expect(filedAs(claimed)).toEqual([undefined, undefined]);
  });

  it('refuses the save when a CV shown as his cannot be read just now, rather than doubling him', async () => {
    const p = reading([null, '']);
    expect(await save(p, [{ fileId: F2, personId: ARJUN }])).toEqual({ ok: false, error: 'failed' });
    expect(p.intake.receiveBatch).not.toHaveBeenCalled();
  });
});
