import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { describe, expect, it, vi } from 'vitest';
import { matchingUseCases, type MatchingPorts } from './matching.ts';

// AIV-P2-155: the role is refused here, before any other module is asked for anything (each of them checks again).
describe('listEligible', () => {
  // SAFETY: mutation check: removed the authorize in listEligible -> this failed
  it('reads nothing for a refused role', async () => {
    const read = vi.fn(async () => []);
    const ports = {
      authorize: async () => {
        throw new ForbiddenError();
      },
      jobs: { jobsFor: read, listJobs: read, listCompetencyTerms: read },
      candidates: { listConsiderable: read },
    } as unknown as MatchingPorts;
    await expect(matchingUseCases(ports).listEligible({} as WorkspaceContext, 'qa')).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    expect(read).not.toHaveBeenCalled();
  });
});
