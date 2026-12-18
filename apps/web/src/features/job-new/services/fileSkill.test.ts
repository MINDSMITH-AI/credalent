import { ForbiddenError, type Role } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fileSkillForReview } from './fileSkill.ts';

// AIV-P1-670 Scenario: Add a skill the catalogue does not have: it is filed for the operator's review (AIV-P1-558).
let role: Role = 'recruiter';
const authorize = vi.fn(async (c: { role: Role }) => {
  if (c.role !== 'admin' && c.role !== 'recruiter') throw new ForbiddenError();
});
const proposeSkills = vi.fn(async (_proposals: unknown[]) => 1);
vi.mock('@/server/workspace', () => ({
  getWorkspaces: () => ({ authorize }),
  inActiveWorkspace: async (fn: (c: { role: Role }) => Promise<unknown>) => ({ value: await fn({ role }) }),
}));
vi.mock('@/server/jobs', () => ({ getSkillReview: () => ({ proposeSkills }) }));
vi.mock('@credalent/observability', () => ({ log: { warn: vi.fn() } }));

beforeEach(() => {
  role = 'recruiter';
  proposeSkills.mockClear();
});

describe('fileSkillForReview (server action)', () => {
  it('files a typed name for the operator, with no workspace, job or person', async () => {
    await fileSkillForReview('  Card dispute flows ');
    expect(proposeSkills).toHaveBeenCalledWith([
      { name: 'Card dispute flows', categoryGuess: null, excerpt: 'Card dispute flows' },
    ]);
  });

  // SAFETY: mutation check: removed the `job.create` authorize call -> the hiring owner's name was filed and this test failed
  it.each(['hiring_owner', 'interviewer'] as const)('refuses a %s and files nothing', async (refused) => {
    role = refused;
    await expect(fileSkillForReview('Card dispute flows')).rejects.toBeInstanceOf(ForbiddenError);
    expect(proposeSkills).not.toHaveBeenCalled();
  });

  it.each(['x', ' ', 'y'.repeat(121)])('files nothing for the name %j', async (name) => {
    await fileSkillForReview(name);
    expect(proposeSkills).not.toHaveBeenCalled();
  });
});
