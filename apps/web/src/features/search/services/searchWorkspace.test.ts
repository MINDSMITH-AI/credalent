import { afterEach, describe, expect, it, vi } from 'vitest';
import { searchWorkspace } from './searchWorkspace.ts';

// AIV-P1-049: the top-bar search's read, with the workspace context, jobs and intake faked. Workspace isolation itself
// is the contracts' (RLS and the repository filter), proven in tests/integration and tests/e2e/src/search.spec.ts.
// Synthetic cast only.
const ctx = { userId: 'u1', workspaceId: '0190d4a2-0000-7000-8000-000000000001', role: 'recruiter', tx: {} };
const fake = vi.hoisted(() => ({ workspace: vi.fn(), jobs: vi.fn(), list: vi.fn(), evidence: vi.fn() }));
vi.mock('@/server/workspace', () => ({ inActiveWorkspace: fake.workspace }));
vi.mock('@/server/jobs', () => ({ getJobs: () => ({ listJobs: fake.jobs }) }));
vi.mock('@/server/intake', () => ({ getIntake: () => ({ listApplicationsForJob: fake.list }) }));
vi.mock('@/server/evidence', () => ({ getEvidence: () => ({ searchEvidence: fake.evidence }) }));
vi.mock('next/navigation', () => ({ unstable_rethrow: () => {} }));

afterEach(() => vi.restoreAllMocks());

const harness = {
  itemId: 'i-harness',
  candidateId: 'p-sara',
  jobId: 'j-ai',
  label: 'llm-eval-harness',
  excerpt: 'authored 412 of 460 commits',
  provenance: 'corroborated',
};

describe('searchWorkspace', () => {
  // SAFETY: mutation check: logged parsed.data.query under the allowlisted `credalent.search.jobs` key -> this test failed (the line contained "Sara")
  it("finds the member's jobs, applicants and their evidence, and logs counts only, never the query or a name", async () => {
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    fake.workspace.mockImplementation(async (fn: (c: typeof ctx) => Promise<unknown>) => ({ value: await fn(ctx) }));
    fake.jobs.mockResolvedValue([{ id: 'j-ai', title: 'Senior AI Engineer' }]);
    fake.list.mockResolvedValue([{ personId: 'p-sara', displayName: 'Sara Al Qahtani' }]);
    fake.evidence.mockResolvedValue({ status: 'found', hits: [harness] });

    expect(await searchWorkspace({ query: 'Sara harness' })).toEqual({
      jobs: [],
      candidates: [],
      evidence: [
        {
          itemId: 'i-harness',
          name: 'Sara Al Qahtani',
          label: 'llm-eval-harness',
          excerpt: 'authored 412 of 460 commits',
          provenance: 'corroborated',
          href: '/app/candidates/p-sara?job=j-ai#evidence-i-harness',
        },
      ],
      evidenceUnavailable: false,
    });
    expect(fake.list).toHaveBeenCalledWith(ctx, 'j-ai');
    // Every applicant the member sees is a name to redact, and their applications bound what evidence may return.
    expect(fake.evidence).toHaveBeenCalledWith(ctx, {
      query: 'Sara harness',
      names: ['Sara Al Qahtani'],
      applications: [{ candidateId: 'p-sara', jobId: 'j-ai' }],
    });
    const logged = write.mock.calls.map(([line]) => String(line)).join('');
    expect(logged).toContain('workspace searched');
    expect(logged).not.toContain('Sara');
    expect(logged).not.toContain('harness');
  });

  it('Scenario Outline: Jobs and candidates still show when evidence search cannot run', async () => {
    fake.workspace.mockImplementation(async (fn: (c: typeof ctx) => Promise<unknown>) => ({ value: await fn(ctx) }));
    fake.jobs.mockResolvedValue([{ id: 'j-ai', title: 'Senior AI Engineer' }]);
    fake.list.mockResolvedValue([{ personId: 'p-sara', displayName: 'Sara Al Qahtani' }]);
    fake.evidence.mockResolvedValue({ status: 'unavailable' });
    expect(await searchWorkspace({ query: 'Sara' })).toMatchObject({
      candidates: [{ name: 'Sara Al Qahtani', job: 'Senior AI Engineer' }],
      evidence: [],
      evidenceUnavailable: true,
    });
  });

  it('reads nothing for an empty query, and is null with no workspace', async () => {
    expect(await searchWorkspace({ query: '  ' })).toEqual({
      jobs: [],
      candidates: [],
      evidence: [],
      evidenceUnavailable: false,
    });
    expect(fake.workspace).not.toHaveBeenCalled();
    fake.workspace.mockResolvedValue(null);
    expect(await searchWorkspace({ query: 'Sara' })).toBeNull();
  });
});
