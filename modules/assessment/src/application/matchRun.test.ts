import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { describe, expect, it, vi } from 'vitest';
import { matchRunUseCases, type MatchRunPorts } from './matchRun.ts';

// AIV-P2-021: a refused role is refused here, before any other module is asked for anything.
describe('a match run', () => {
  // SAFETY: mutation check: removed the authorize in `matching` -> this failed
  it('refuses before reading anything', async () => {
    const read = vi.fn(async () => new Map());
    const ports = {
      authorize: async () => {
        throw new ForbiddenError();
      },
      jobs: { jobsFor: read, listJobs: read },
      eligible: read,
    } as unknown as MatchRunPorts;
    const useCases = matchRunUseCases(ports);
    for (const call of [useCases.startMatchRun, useCases.getMatch])
      await expect(call({} as WorkspaceContext, 'qa')).rejects.toBeInstanceOf(ForbiddenError);
    expect(read).not.toHaveBeenCalled();
  });
});
