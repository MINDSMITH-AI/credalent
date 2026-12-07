import { JobError } from '@credalent/jobs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { publishListing } from './publishListing.ts';

// AIV-P1-165 Scenario Outline: Send actions are off the pilot path ("Publish on Credalent jobs" on the scoring guide page).

const JOB = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
let outbound = false;
let member = true;
const publishJob = vi.fn(async (): Promise<void> => undefined);
const unpublishJob = vi.fn(async (): Promise<void> => undefined);

vi.mock('@/server/notifications', () => ({ outboundOn: () => outbound }));
vi.mock('@/server/jobs', () => ({ getJobs: () => ({ publishJob, unpublishJob }) }));
vi.mock('@/server/workspace', () => ({
  inActiveWorkspace: async (fn: (ctx: object) => Promise<unknown>) => (member ? { value: await fn({}) } : null),
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
vi.mock('next/navigation', () => ({
  forbidden: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;403');
  },
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT;${to}`);
  },
  unstable_rethrow: (error: unknown) => {
    if (error instanceof Error && error.message.startsWith('NEXT_')) throw error;
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  outbound = false;
  member = true;
});

describe('Where sending is off, nothing is published', () => {
  // SAFETY: mutation check: removed the outboundOn() check in publishListing -> this test failed (publishJob called)
  it('a publish is refused before the jobs module is called', async () => {
    await expect(publishListing({ jobId: JOB, publicDescriptor: 'A BNPL fintech' })).resolves.toEqual({
      error: 'failed',
    });
    expect(publishJob).not.toHaveBeenCalled();
  });

  it('unpublishing still works', async () => {
    await expect(publishListing({ jobId: JOB })).resolves.toEqual({ ok: true });
    expect(unpublishJob).toHaveBeenCalledOnce();
  });

  it('where sending is on, the job is published', async () => {
    outbound = true;
    await expect(publishListing({ jobId: JOB, publicDescriptor: 'A BNPL fintech' })).resolves.toEqual({ ok: true });
    expect(publishJob).toHaveBeenCalledOnce();
  });
});

const publish = () => publishListing({ jobId: JOB, publicDescriptor: 'A BNPL fintech' });

// AIV-P1-302: only "Unpublish" redirects; a redirect from "Publish" would lose the preview and the descriptor typed.
describe('A refused member', () => {
  const refused = Object.assign(new Error('NEXT_HTTP_ERROR_FALLBACK;403'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;403' });
  beforeEach(() => {
    outbound = true;
  });

  it('unpublishing goes to the 403 page', async () => {
    unpublishJob.mockRejectedValueOnce(refused);
    await expect(publishListing({ jobId: JOB })).rejects.toThrow('NEXT_REDIRECT;/no-access');
    unpublishJob.mockRejectedValueOnce(new JobError('not_found'));
    await expect(publishListing({ jobId: JOB })).rejects.toThrow('NEXT_REDIRECT;/no-access');
    member = false;
    await expect(publishListing({ jobId: JOB })).rejects.toThrow('NEXT_REDIRECT;/no-access');
  });

  // SAFETY: mutation check: made publishListing redirect on publish too -> this test failed
  it('publishing never redirects', async () => {
    publishJob.mockRejectedValueOnce(refused);
    await expect(publish()).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    publishJob.mockRejectedValueOnce(new JobError('not_found'));
    await expect(publish()).resolves.toEqual({ error: 'failed' });
    member = false;
    await expect(publish()).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
  });

  it('another unpublish failure is still said in the panel', async () => {
    unpublishJob.mockRejectedValueOnce(new Error('connection lost'));
    await expect(publishListing({ jobId: JOB })).resolves.toEqual({ error: 'failed' });
  });
});
