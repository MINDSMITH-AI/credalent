import { IntakeError } from '@credalent/intake';
import { log } from '@credalent/observability';
import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addApplicants, addApplicantsByLink, checkCvs, discardCvs } from './addApplicants.ts';

// AIV-P1-019: the action's own gate, with the workspace context, files and intake faked. Synthetic opaque ids only.
const W1 = '0190d4a2-0000-7000-8000-000000000001';
const JOB = '0190d4a2-0000-7000-9000-000000001031';
const F1 = '0190d4a2-0000-7000-8000-0000000000f1';
const SHA = 'a'.repeat(64);
const ctx = { userId: 'u1', workspaceId: W1, role: 'interviewer', status: 'active', tx: {} } as WorkspaceContext;

const fake = vi.hoisted(() => ({
  authorize: vi.fn(),
  findCleanUpload: vi.fn(),
  receiveBatch: vi.fn(),
  checkBatch: vi.fn(),
  checkCvEmails: vi.fn(async () => new Map()),
  readCvTexts: vi.fn<(...args: unknown[]) => Promise<Map<string, unknown>>>(async () => new Map()),
  // Transactions open now.
  open: 0,
  useUploadLink: vi.fn(),
  openUploadLink: vi.fn(),
  attachedFiles: vi.fn(),
  discardUploads: vi.fn(),
  getJob: vi.fn(),
  // How each workspace transaction ended: a thrown handler rolls back.
  ended: [] as ('committed' | 'rolled back')[],
}));
vi.mock('@credalent/observability', () => ({
  annotateSpan: vi.fn(),
  log: { warn: vi.fn() },
  withSpan: (_: string, fn: () => unknown) => fn(),
}));
vi.mock('@/server/auth', () => ({
  getSessionUserId: async () => 'u1',
  getIdentity: () => ({}),
  sessionProof: async () => ({ mfaAt: 1 }),
}));
vi.mock('@/server/db', () => ({ getDb: () => ({}) }));
vi.mock('@/server/env', () => ({ env: () => ({ ADMIN_SECOND_FACTOR: 'on' }) }));
vi.mock('@credalent/audit/composition', () => ({ createAudit: () => ({}) }));
vi.mock('@credalent/workspaces/composition', () => ({
  createWorkspaces: () => ({
    activeWorkspace: async () => W1,
    withWorkspace: async (_s: unknown, _w: string, fn: (c: WorkspaceContext) => unknown) => {
      fake.open++;
      try {
        const result = await fn(ctx);
        fake.ended.push('committed');
        return result;
      } catch (error) {
        fake.ended.push('rolled back');
        throw error;
      } finally {
        fake.open--;
      }
    },
    authorize: fake.authorize,
    getWorkspace: async () => ({ synthetic: true }),
  }),
}));
vi.mock('@/server/files', () => ({
  readCvTexts: fake.readCvTexts,
  getFiles: () => ({ files: { findCleanUpload: fake.findCleanUpload, discardUploads: fake.discardUploads } }),
}));
vi.mock('@/server/jobs', () => ({ getJobs: () => ({ getJob: fake.getJob }) }));
vi.mock('@/server/intake', () => ({
  getIntake: () => ({
    receiveBatch: fake.receiveBatch,
    checkBatch: fake.checkBatch,
    checkCvEmails: fake.checkCvEmails,
    useUploadLink: fake.useUploadLink,
    openUploadLink: fake.openUploadLink,
    attachedFiles: fake.attachedFiles,
  }),
}));
vi.mock('next/navigation', () => ({
  forbidden: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;403');
  },
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT;${to}`);
  },
}));

const BATCH = '0190d4a2-0000-7000-8000-0000000000b1';
const input = {
  jobId: JOB,
  rightToProcessConfirmed: true as const,
  source: 'linkedin' as const,
  fileIds: [F1],
  batchId: BATCH,
};

beforeEach(() => {
  vi.resetAllMocks();
  fake.ended.length = 0;
  fake.authorize.mockResolvedValue(undefined);
  fake.findCleanUpload.mockResolvedValue({ purpose: 'cv', sha256: SHA });
  fake.receiveBatch.mockResolvedValue({
    batchId: 'b1',
    applications: [{ applicationId: 'a1', personId: 'p1', sourceId: 's1', created: true }],
  });
});

describe('addApplicants', () => {
  it('files a clean CV as a synthetic unnamed applicant in a synthetic workspace', async () => {
    expect(await addApplicants(input)).toEqual({ ok: true, applications: [{ applicationId: 'a1', created: true }] });
    expect(fake.authorize).toHaveBeenCalledWith(ctx, 'candidate.create', undefined);
    expect(fake.receiveBatch).toHaveBeenCalledWith(ctx, {
      jobId: JOB,
      rightToProcessConfirmed: true,
      wordingKey: 'import.rightToProcess.v1',
      batchId: BATCH,
      arrivals: [
        {
          person: { displayName: 'Unnamed applicant', synthetic: true, identifiers: [{ type: 'cv_hash', value: SHA }] },
          source: 'linkedin',
          fileIds: [F1],
        },
      ],
    });
  });

  // SAFETY: mutation check: wrapped the handler in inActiveWorkspace instead of workspaceAction('candidate.create') (no authorize) -> this test failed (resolved, and the file was read)
  it('Scenario: Only recruiters upload: an interviewer gets 403 before any file is read', async () => {
    fake.authorize.mockRejectedValue(new ForbiddenError());
    await expect(addApplicants(input)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    expect(fake.findCleanUpload).not.toHaveBeenCalled();
    expect(fake.receiveBatch).not.toHaveBeenCalled();
  });

  // AIV-P1-102, Scenario: A recruiter without access to the job. candidate.create is a workspace permission that hiring
  // owners never hold, so no job grant reaches it. SAFETY: mutation check: commented out workspaceAction's authorize call (apps/web/src/server/workspace.ts) -> both cases failed (files were read)
  it.each([
    ['confirm', () => addApplicants(input)],
    ['check', () => checkCvs({ jobId: JOB, fileIds: [F1] })],
  ])('a hiring owner calling %s gets 403, and nothing is read or added', async (_, call) => {
    fake.authorize.mockRejectedValue(new ForbiddenError());
    await expect(call()).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    expect(fake.findCleanUpload).not.toHaveBeenCalled();
    expect(fake.receiveBatch).not.toHaveBeenCalled();
    expect(fake.checkBatch).not.toHaveBeenCalled();
  });

  it('a second confirm of the same save is "alreadyAdded"', async () => {
    fake.receiveBatch.mockRejectedValue(new IntakeError('batch_already_added'));
    expect(await addApplicants(input)).toEqual({ ok: false, error: 'alreadyAdded' });
  });

  it('the check answers per file, keyed by the person, and adds nobody', async () => {
    fake.checkBatch.mockResolvedValue([
      { personId: 'p1', displayName: 'Anna Schmidt', onJob: false, alsoIn: [], submitted: null },
    ]);
    expect(await checkCvs({ jobId: JOB, fileIds: [F1] })).toEqual({
      ok: true,
      checks: [
        {
          fileId: F1,
          sha256: SHA,
          emails: [],
          byEmail: false,
          key: 'p1',
          known: true,
          name: 'Anna Schmidt',
          onJob: false,
          alsoIn: [],
          submitted: null,
        },
      ],
    });
    expect(fake.checkBatch).toHaveBeenCalledWith(ctx, { jobId: JOB, cvHashes: [SHA] });
    expect(fake.receiveBatch).not.toHaveBeenCalled();
  });

  // AIV-P1-782: a file waits its turn and is read with no connection held, before the check and before a save.
  it('CVs are read with no transaction open, by a member who may, and only the matched ones for a save', async () => {
    const open: number[] = [];
    fake.readCvTexts.mockImplementation(async () => {
      open.push(fake.open);
      return new Map();
    });
    fake.checkBatch.mockResolvedValue([
      { personId: null, displayName: null, onJob: false, alsoIn: [], submitted: null },
    ]);
    await checkCvs({ jobId: JOB, fileIds: [F1] });
    expect(await addApplicants({ ...input, matched: [{ fileId: F1, personId: W1 }] })).toEqual({
      ok: false,
      error: 'failed',
    });
    expect(open).toEqual([0, 0]);
    expect(fake.readCvTexts).toHaveBeenLastCalledWith(expect.any(Function), W1, [F1]);
    fake.readCvTexts.mockClear();
    fake.receiveBatch.mockResolvedValue({ batchId: 'b', applications: [] });
    await addApplicants(input);
    expect(fake.readCvTexts).not.toHaveBeenCalled();
    // SAFETY: a file that is not the member's own clean CV is never opened.
    fake.findCleanUpload.mockResolvedValue(null);
    await checkCvs({ jobId: JOB, fileIds: [F1] });
    expect(fake.readCvTexts).not.toHaveBeenCalled();
  });

  // Scenario: No candidate data outside the database: a refused check logs its code only, never a file or a name.
  it('a refused check is "failed" and logs the code alone', async () => {
    fake.checkBatch.mockRejectedValue(new IntakeError('batch_too_large'));
    expect(await checkCvs({ jobId: JOB, fileIds: [F1] })).toEqual({ ok: false, error: 'failed' });
    expect(log.warn).toHaveBeenCalledWith({ area: 'intake', 'error.code': 'batch_too_large' }, 'check refused');
  });

  it('a job outside the workspace is "jobNotFound"', async () => {
    fake.receiveBatch.mockRejectedValue(new IntakeError('job_not_found'));
    expect(await addApplicants(input)).toEqual({ ok: false, error: 'jobNotFound' });
  });

  // SAFETY: mutation check: mapped every IntakeError other than confirmation_required back to jobNotFound -> this test failed
  it('any other intake refusal is the generic "failed", not "jobNotFound"', async () => {
    fake.receiveBatch.mockRejectedValue(new IntakeError('invalid_wording'));
    expect(await addApplicants(input)).toEqual({ ok: false, error: 'failed' });
  });

  // AIV-P1-104. SAFETY: mutation check: removed the rightToProcessConfirmed literal from addApplicantsSchema -> this test failed (the batch was filed)
  it('Scenario: The server refuses a batch without the confirmation: the message, nothing read or filed', async () => {
    const { rightToProcessConfirmed: _, ...unconfirmed } = input;
    expect(await addApplicants(unconfirmed as never)).toEqual({ ok: false, error: 'confirmationRequired' });
    expect(await addApplicants({ ...input, rightToProcessConfirmed: false as never })).toEqual({
      ok: false,
      error: 'confirmationRequired',
    });
    expect(fake.findCleanUpload).not.toHaveBeenCalled();
    expect(fake.receiveBatch).not.toHaveBeenCalled();
  });

  it('Scenario: The server holds the limit: 201 file ids are refused by input validation, nothing read (AIV-P1-111)', async () => {
    const ids = Array.from({ length: 201 }, (_, i) => `0190d4a2-0000-7000-8000-${String(i).padStart(12, '0')}`);
    await expect(addApplicants({ ...input, fileIds: ids })).rejects.toMatchObject({ name: 'ZodError' });
    expect(fake.authorize).not.toHaveBeenCalled();
    expect(fake.findCleanUpload).not.toHaveBeenCalled();
  });

  it('refuses input that is not a job, a source and file ids, before authorising', async () => {
    await expect(addApplicants({ ...input, fileIds: ['cv.pdf'] })).rejects.toMatchObject({ name: 'ZodError' });
    expect(fake.authorize).not.toHaveBeenCalled();
  });
});

// AIV-P1-231: the CV upload link's save. The link's single use under concurrent confirms, its user binding and RLS run
// on PostgreSQL in tests/integration/src/mcp-upload-link.test.ts.
describe('addApplicantsByLink', () => {
  const LINK_JOB = '0190d4a2-0000-7000-9000-000000002311';
  const byLink = {
    token: `${W1}.synthetic_upload_token`,
    rightToProcessConfirmed: true as const,
    source: 'linkedin' as const,
    fileIds: [F1],
    batchId: BATCH,
  };

  // SAFETY: mutation check: let the schema take an optional jobId (.partial for .omit) -> this test failed (accepted)
  it("files the batch for the link's stored job, never one from the request", async () => {
    fake.useUploadLink.mockResolvedValue(LINK_JOB);
    expect(await addApplicantsByLink(byLink)).toMatchObject({ ok: true });
    expect(fake.useUploadLink).toHaveBeenCalledWith(ctx, byLink.token);
    expect(fake.receiveBatch).toHaveBeenCalledWith(ctx, expect.objectContaining({ jobId: LINK_JOB }));
    expect(fake.ended).toEqual(['committed']);
    // A job id in the request is refused by the schema, before anything is read.
    fake.useUploadLink.mockClear();
    await expect(addApplicantsByLink({ ...byLink, jobId: JOB } as typeof byLink)).rejects.toMatchObject({
      name: 'ZodError',
    });
    expect(fake.useUploadLink).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: dropped the `if (!jobId)` refusal -> this test failed (batch filed)
  it("refuses an expired, used or other member's link and files nothing", async () => {
    fake.useUploadLink.mockResolvedValue(null);
    expect(await addApplicantsByLink(byLink)).toEqual({ ok: false, error: 'linkExpired' });
    expect(fake.receiveBatch).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: returned the refusal instead of throwing Refused -> this test failed (committed)
  it('rolls a refused batch back, so the link stays unused for the next try', async () => {
    fake.useUploadLink.mockResolvedValue(LINK_JOB);
    fake.findCleanUpload.mockResolvedValue(null);
    expect(await addApplicantsByLink(byLink)).toEqual({ ok: false, error: 'notAccepted' });
    expect(fake.receiveBatch).not.toHaveBeenCalled();
    expect(fake.ended).toEqual(['rolled back']);
  });

  it('gives an interviewer the 403 page before the link is looked at', async () => {
    fake.authorize.mockRejectedValue(new ForbiddenError());
    await expect(addApplicantsByLink(byLink)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    expect(fake.useUploadLink).not.toHaveBeenCalled();
  });
});

// AIV-P1-530: discarding an abandoned upload.
const discard = () => discardCvs({ jobId: JOB, fileIds: [F1] });
describe('discardCvs', () => {
  it("deletes through the files module for a job of the member's workspace", async () => {
    fake.getJob.mockResolvedValue({ id: JOB });
    await discard();
    expect(fake.authorize).toHaveBeenCalledWith(ctx, 'candidate.create', undefined);
    expect(fake.discardUploads).toHaveBeenCalledWith(ctx, [F1], expect.any(Function), JOB);
  });

  // SAFETY: mutation check: removed the getJob refusal from the discard action -> this test failed
  it('a job outside the workspace, or a refused role, deletes nothing', async () => {
    fake.getJob.mockResolvedValue(null);
    await expect(discard()).rejects.toThrow();
    fake.getJob.mockResolvedValue({ id: JOB });
    fake.authorize.mockRejectedValue(new ForbiddenError());
    await expect(discard()).rejects.toThrow('403');
    expect(fake.discardUploads).not.toHaveBeenCalled();
  });

  it('a failed discard is logged with the file ids only, and still fails', async () => {
    fake.getJob.mockResolvedValue({ id: JOB });
    fake.discardUploads.mockRejectedValue(new TypeError('storage down'));
    await expect(discard()).rejects.toThrow('storage down');
    expect(log.warn).toHaveBeenCalledWith(
      { area: 'files', fileId: F1, 'error.type': 'TypeError' },
      'unadded cv not discarded',
    );
  });
});

// AIV-P2-219 (ADR-029 point 11): a recruiter in a group names the job she adds to. Intake's own checks are
// tests/integration/src/group-people.test.ts.
describe('for a recruiter in a group', () => {
  const grouped = ctx as { reach?: object; role: string };
  const LINK_JOB = '0190d4a2-0000-7000-9000-000000002311';
  const byLink = {
    token: `${W1}.synthetic_upload_token`,
    rightToProcessConfirmed: true as const,
    source: 'linkedin' as const,
    fileIds: [F1],
    batchId: BATCH,
  };
  beforeEach(() => {
    grouped.reach = { jobIds: [JOB], clientIds: [], hiddenJobIds: [], lookJobIds: [] };
    fake.getJob.mockImplementation(async (_ctx: unknown, id: string) => ({ id, clientId: null }));
  });
  afterEach(() => {
    delete grouped.reach;
  });

  // SAFETY: mutation check: removed `resource` from the add action -> this test failed (the policy was asked with no
  // job, which it refuses for her)
  it('the add, the check and the discard name the job to the policy, and the discard to intake', async () => {
    const named = { jobId: JOB, clientId: null };
    await addApplicants(input);
    expect(fake.authorize).toHaveBeenLastCalledWith(ctx, 'candidate.create', named);
    fake.checkBatch.mockResolvedValue([
      { personId: null, displayName: null, onJob: false, alsoIn: [], submitted: null },
    ]);
    await checkCvs({ jobId: JOB, fileIds: [F1] });
    expect(fake.authorize).toHaveBeenLastCalledWith(ctx, 'candidate.create', named);
    fake.discardUploads.mockImplementation(async (_ctx: unknown, ids: string[], attached: (ids: string[]) => unknown) =>
      attached(ids),
    );
    await discardCvs({ jobId: JOB, fileIds: [F1] });
    expect(fake.authorize).toHaveBeenLastCalledWith(ctx, 'candidate.create', named);
    expect(fake.attachedFiles).toHaveBeenCalledWith(ctx, [F1], JOB);
    // Her own uploads are read and discarded with the job, as the files module asks of her.
    expect(fake.findCleanUpload).toHaveBeenCalledWith(ctx, F1, JOB);
  });

  it("a job she cannot see reads as 'jobNotFound', and nothing is filed", async () => {
    fake.getJob.mockResolvedValue(null);
    expect(await addApplicants(input)).toEqual({ ok: false, error: 'jobNotFound' });
    expect(fake.authorize).not.toHaveBeenCalled();
    expect(fake.receiveBatch).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: named no job for the link's batch -> this test failed (the policy was asked with no job)
  it('a link names its own stored job; one on a job no longer hers reads as expired and is not used', async () => {
    fake.openUploadLink.mockResolvedValue(LINK_JOB);
    fake.useUploadLink.mockResolvedValue(LINK_JOB);
    expect(await addApplicantsByLink(byLink)).toMatchObject({ ok: true });
    expect(fake.authorize).toHaveBeenLastCalledWith(ctx, 'candidate.create', { jobId: LINK_JOB, clientId: null });
    fake.openUploadLink.mockResolvedValue(null);
    fake.useUploadLink.mockClear();
    expect(await addApplicantsByLink(byLink)).toEqual({ ok: false, error: 'linkExpired' });
    expect(fake.useUploadLink).not.toHaveBeenCalled();
  });
});
