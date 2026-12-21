import { ForbiddenError } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadRequestState } from './loadRequestStatus.ts';

// AIV-P2-163: the status chip alone on the profile for a member who does not send requests. The read policy itself
// (hiring owners granted the job, never interviewers) is proven on PostgreSQL in tests/integration evidence-requests.
const CANDIDATE = '0190d4a2-0000-7000-8000-0000000000a1';
const JOB = '0190d4a2-0000-7000-9000-000000001031';
// A plain function, not a mock: the module's answer for the test that sets it.
const read = vi.hoisted(() => ({ state: async (): Promise<string | null> => null }));
vi.mock('server-only', () => ({}));
vi.mock('@/server/evidence', () => ({ getEvidence: () => ({ getRequestState: () => read.state() }) }));
// As the real one: a refusal that leaves the callback renders the 403 page.
vi.mock('@/server/workspace', () => ({
  inActiveWorkspace: async (fn: (ctx: object) => Promise<unknown>) => {
    try {
      return { value: await fn({}) };
    } catch (error) {
      if (error instanceof ForbiddenError) throw new Error('NEXT_HTTP_ERROR_FALLBACK;403', { cause: error });
      throw error;
    }
  },
}));

beforeEach(() => {
  read.state = async () => null;
});

describe('loadRequestState', () => {
  it('a hiring owner granted the job gets the chip alone, with no next step', async () => {
    read.state = async () => 'sentByLink';
    expect(await loadRequestState(CANDIDATE, JOB)).toEqual({
      state: 'sentByLink',
      notDelivered: null,
      requestedAt: null,
      reissuable: false,
      readOnly: true,
    });
  });

  it('an interviewer keeps the profile: the refusal is no chip, never the 403 page', async () => {
    read.state = async () => {
      throw new ForbiddenError();
    };
    expect(await loadRequestState(CANDIDATE, JOB)).toMatchObject({ state: null });
  });

  it('no open request is no chip; any other failure is not hidden', async () => {
    expect(await loadRequestState(CANDIDATE, JOB)).toMatchObject({ state: null });
    read.state = async () => {
      throw new Error('database down');
    };
    await expect(loadRequestState(CANDIDATE, JOB)).rejects.toThrow('database down');
  });
});
