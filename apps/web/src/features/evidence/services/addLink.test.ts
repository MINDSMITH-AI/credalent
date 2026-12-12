import { IntakeError } from '@credalent/intake';
import { ForbiddenError } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addLink } from './addLink.ts';

// AIV-P1-076, AIV-P1-469: the action a member adds a link with. The intake module is replaced; its job-scope check is proven against
// PostgreSQL in tests/integration/src/repository-links.test.ts.
const APPLICATION = '0190d4a2-0000-7000-8000-0000000000a1';
const intake = { addLink: vi.fn(async () => ({ sourceId: '0190d4a2-0000-7000-8000-0000000000b1' })) };
vi.mock('@/server/intake', () => ({ getIntake: () => intake }));
vi.mock('@/server/workspace', () => ({
  inActiveWorkspace: async (fn: (ctx: object) => unknown) => {
    try {
      return { value: await fn({}) };
    } catch (error) {
      if (error instanceof ForbiddenError) throw new Error('NEXT_HTTP_ERROR_FALLBACK;403', { cause: error });
      throw error;
    }
  },
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
  forbidden: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;403');
  },
  unstable_rethrow: (error: unknown) => {
    if (error instanceof Error && error.message.startsWith('NEXT_')) throw error;
  },
}));

beforeEach(() => vi.clearAllMocks());

const REPO = 'https://github.com/example-org/platform-sre';

describe('Scenario: Add a GitHub repository link', () => {
  it('passes the trimmed link and the origin to intake, and says nothing about the link back', async () => {
    expect(await addLink({ applicationId: APPLICATION, url: `  ${REPO}  `, origin: 'candidate' })).toEqual({
      ok: true,
    });
    expect(intake.addLink).toHaveBeenCalledWith({}, APPLICATION, REPO, 'candidate');
  });

  // SAFETY: mutation check: passed the link to intake as typed -> this test failed (the second spelling reached intake)
  it('passes a GitHub repository in one spelling, so another spelling of the same one is caught as already added', async () => {
    await addLink({
      applicationId: APPLICATION,
      url: 'https://github.com/Example-Org/Platform-SRE/?tab=readme',
      origin: 'found',
    });
    expect(intake.addLink).toHaveBeenCalledWith({}, APPLICATION, REPO, 'found');
  });

  it('a link already on the application, or on one the worker never reads, is refused by name, never by the link', async () => {
    intake.addLink.mockRejectedValueOnce(new IntakeError('link_exists'));
    expect(await addLink({ applicationId: APPLICATION, url: REPO, origin: 'found' })).toEqual({
      ok: false,
      error: 'exists',
    });
    intake.addLink.mockRejectedValueOnce(new IntakeError('link_not_readable'));
    expect(await addLink({ applicationId: APPLICATION, url: REPO, origin: 'found' })).toEqual({
      ok: false,
      error: 'notReadable',
    });
  });
});

describe('Scenario Outline: Invalid links are refused with a reason', () => {
  it.each([
    'ftp://work.credalent.example',
    'not a link',
    'http://work.credalent.example/case-study',
    'javascript:alert(1)',
  ])('%s: "Enter a link that starts with https://", and nothing is saved', async (url) => {
    expect(await addLink({ applicationId: APPLICATION, url, origin: 'candidate' })).toEqual({
      ok: false,
      error: 'invalidUrl',
    });
    expect(intake.addLink).not.toHaveBeenCalled();
  });
});

describe('Scenario Outline: Only admins and recruiters on the job may add a link', () => {
  it.each([new ForbiddenError(), new IntakeError('application_not_found')])(
    'a refusal from the intake module (%s) is the 403 page',
    async (error) => {
      intake.addLink.mockRejectedValueOnce(error);
      await expect(addLink({ applicationId: APPLICATION, url: REPO, origin: 'candidate' })).rejects.toThrow('403');
    },
  );

  it('refuses a malformed request, or one naming a job or a workspace, before calling the module', async () => {
    expect(await addLink({ applicationId: 'not-an-id', url: REPO, origin: 'candidate' })).toEqual({
      ok: false,
      error: 'failed',
    });
    expect(await addLink({ applicationId: APPLICATION, url: REPO, origin: 'candidate', jobId: APPLICATION })).toEqual({
      ok: false,
      error: 'failed',
    });
    expect(await addLink({ applicationId: APPLICATION, url: REPO, origin: 'someone' })).toEqual({
      ok: false,
      error: 'failed',
    });
    expect(intake.addLink).not.toHaveBeenCalled();
  });
});
