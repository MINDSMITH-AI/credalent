import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { searchEvidence, searchWorkspace } from './searchWorkspace.ts';

// AIV-P1-049, AIV-P1-162: the top-bar search's reads, with the workspace context, jobs, intake and evidence faked.
// Workspace isolation and job scope are the contracts' (RLS, the repository filter, per-hit authorisation), proven in
// tests/integration (search, evidence-search) and tests/e2e/src/search.spec.ts. Synthetic cast only.
const ctx = { userId: 'u1', workspaceId: '0190d4a2-0000-7000-8000-000000000001', role: 'recruiter', tx: {} };
const fake = vi.hoisted(() => ({
  workspace: vi.fn(),
  jobs: vi.fn(),
  list: vi.fn(),
  evidence: vi.fn(),
  people: vi.fn(),
}));
vi.mock('@/server/people', () => ({ getCandidates: () => ({ getPeople: fake.people }) }));
vi.mock('@/server/workspace', () => ({ inActiveWorkspace: fake.workspace }));
vi.mock('@/server/jobs', () => ({ getJobs: () => ({ listJobs: fake.jobs }) }));
vi.mock('@/server/intake', () => ({ getIntake: () => ({ listApplicationsForJob: fake.list }) }));
vi.mock('@/server/evidence', () => ({ getEvidence: () => ({ searchEvidence: fake.evidence }) }));
vi.mock('next/navigation', () => ({ unstable_rethrow: () => {} }));

afterEach(() => vi.restoreAllMocks());
beforeEach(() => {
  fake.workspace.mockImplementation(async (fn: (c: typeof ctx) => Promise<unknown>) => ({ value: await fn(ctx) }));
  fake.jobs.mockResolvedValue([{ id: 'j-ai', title: 'Senior AI Engineer' }]);
  fake.list.mockResolvedValue([{ personId: 'p-sara', displayName: 'Sara Al Qahtani' }]);
});

const hit = (anchorItemId: string | null) => ({
  itemId: 'i-harness',
  candidateId: 'p-sara',
  jobId: 'j-ai',
  anchorItemId,
  label: 'llm-eval-harness',
  excerpt: 'authored 412 of 460 commits',
  provenance: 'corroborated',
  sourceKind: 'repository',
});
const logged = (write: { mock: { calls: unknown[][] } }) => write.mock.calls.map(([line]) => String(line)).join('');

const arjun = (personId: string, day: string) => ({
  personId,
  displayName: 'Arjun Menon',
  receivedAt: new Date(`2026-11-${day}T08:00:00Z`),
});

describe('searchWorkspace', () => {
  // SAFETY: mutation check: logged parsed.data.query under the allowlisted `credalent.search.jobs` key -> this test failed (the line contained "Sara")
  it("finds the member's jobs and applicants, and logs counts only, never the query or a name", async () => {
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    expect(await searchWorkspace({ query: 'Sara' })).toEqual({
      jobs: [],
      candidates: [
        {
          personId: 'p-sara',
          name: 'Sara Al Qahtani',
          job: 'Senior AI Engineer',
          href: '/app/candidates/p-sara?job=j-ai',
        },
      ],
    });
    expect(fake.list).toHaveBeenCalledWith(ctx, 'j-ai');
    // Names never wait on evidence: this action does not search evidence.
    expect(fake.evidence).not.toHaveBeenCalled();
    expect(logged(write)).toContain('workspace searched');
    expect(logged(write)).not.toContain('Sara');
  });

  // AIV-P1-799 (R5). mutation check: dropped `apart` from the results -> this test failed
  it('tells two people of one name apart, as the lists do: by address for a recruiter, by date for a hiring owner', async () => {
    fake.list.mockResolvedValue([arjun('p-1', '10'), arjun('p-2', '12')]);
    fake.people.mockResolvedValue(
      new Map([
        ['p-1', { emails: ['arjun.menon@example.com'] }],
        ['p-2', { emails: ['a.menon@example.com'] }],
      ]),
    );
    expect((await searchWorkspace({ query: 'arjun' }))?.candidates.map((c) => c.apart)).toEqual([
      { email: 'arjun.menon@example.com' },
      { email: 'a.menon@example.com' },
    ]);
    fake.people.mockClear();
    fake.workspace.mockImplementation(async (fn: (c: object) => Promise<unknown>) => ({
      value: await fn({ ...ctx, role: 'hiring_owner' }),
    }));
    expect((await searchWorkspace({ query: 'arjun' }))?.candidates.map((c) => c.apart)).toEqual([
      { addedAt: new Date('2026-11-10T08:00:00Z') },
      { addedAt: new Date('2026-11-12T08:00:00Z') },
    ]);
    // SAFETY: an address is never read for a job-scoped member (AGENTS.md 1.9).
    expect(fake.people).not.toHaveBeenCalled();
  });

  it('reads nothing for an empty query, and is null with no workspace', async () => {
    fake.workspace.mockReset();
    expect(await searchWorkspace({ query: '  ' })).toEqual({ jobs: [], candidates: [] });
    expect(fake.workspace).not.toHaveBeenCalled();
    fake.workspace.mockResolvedValue(null);
    expect(await searchWorkspace({ query: 'Sara' })).toBeNull();
  });
});

describe('searchEvidence', () => {
  it("finds the member's applicants' evidence, links it to the card the profile shows, and logs a count only", async () => {
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    fake.evidence.mockResolvedValue([hit('i-mapped')]);
    expect(await searchEvidence({ query: 'Sara harness' })).toEqual([
      {
        itemId: 'i-harness',
        name: 'Sara Al Qahtani',
        label: 'llm-eval-harness',
        excerpt: 'authored 412 of 460 commits',
        provenance: 'corroborated',
        href: '/app/candidates/p-sara?job=j-ai#evidence-i-mapped',
      },
    ]);
    // The member's applications bound what evidence may return; the contract authorises each.
    expect(fake.evidence).toHaveBeenCalledWith(ctx, {
      query: 'Sara harness',
      applications: [{ candidateId: 'p-sara', jobId: 'j-ai' }],
    });
    expect(logged(write)).toContain('evidence searched');
    expect(logged(write)).not.toContain('Sara');
    expect(logged(write)).not.toContain('harness');
  });

  // SAFETY: mutation check: passed hit.provenance through unchanged -> this test failed (both read `submitted`)
  it("AIV-P2-116: a referee's and an interviewer's word never read as sent by the candidate", async () => {
    fake.evidence.mockResolvedValue([
      { ...hit(null), sourceKind: 'reference_call', provenance: 'submitted' },
      { ...hit(null), sourceKind: 'reference_call', provenance: 'corroborated' },
      { ...hit(null), sourceKind: 'interview_note', provenance: 'submitted' },
      { ...hit(null), sourceKind: 'document', provenance: 'submitted' },
    ]);
    expect((await searchEvidence({ query: 'reference call' }))?.map((r) => r.provenance)).toEqual([
      'referee',
      'referee',
      'interviewer',
      'submitted',
    ]);
  });

  it('opens the profile alone when the item is not on a card yet', async () => {
    fake.evidence.mockResolvedValue([hit(null)]);
    expect((await searchEvidence({ query: 'harness' }))?.[0]?.href).toBe('/app/candidates/p-sara?job=j-ai');
  });

  it('is null when the search fails, so the Evidence group says it is unavailable', async () => {
    fake.evidence.mockRejectedValue(new Error('db down'));
    expect(await searchEvidence({ query: 'Sara' })).toBeNull();
  });
});
