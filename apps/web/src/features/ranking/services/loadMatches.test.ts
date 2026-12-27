import { MatchError } from '@credalent/assessment';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadMatches } from './loadMatches.ts';

// AIV-P2-153: the match list's read, with assessment, evidence, jobs and files faked. Synthetic cast and ids only.
const JOB = '0190d4a2-0000-7000-9000-000000001031';
const fake = vi.hoisted(() => ({
  match: vi.fn(),
  items: vi.fn(),
  files: vi.fn((): unknown => ({})),
  jobs: vi.fn(),
  /** A recruiter in a group carries `reach`. */
  member: {} as { reach?: object },
  sources: vi.fn(),
}));
vi.mock('@/server/workspace', () => ({
  inActiveWorkspace: async (fn: (c: object) => Promise<unknown>) => ({
    value: await fn({ workspaceId: 'w1', tx: {}, ...fake.member }),
  }),
}));
vi.mock('@/server/matching', () => ({ getMatchRuns: () => ({ getMatch: fake.match }) }));
vi.mock('@/server/jobs', () => ({ getJobs: () => ({ listJobs: fake.jobs }) }));
vi.mock('@/server/evidence', () => ({ getEvidence: () => ({ describeSources: fake.sources }) }));
vi.mock('@/server/files', () => ({ getFiles: fake.files }));
vi.mock('@credalent/evidence/composition', () => ({ readJobEvidenceAsSystem: fake.items }));

const person = (candidateId: string, displayName: string) => ({
  candidateId,
  displayName,
  arrived: 'uploaded_by_team',
  inInterviewElsewhere: false,
  notAdvanced: false,
  latestOutcome: null,
});
const result = (candidateId: string, more: object = {}) => ({
  candidateId,
  notYetScored: false,
  backedScore: 66,
  upperBound: 81,
  competencyCount: 2,
  skills: [{ proven: 3 }, { proven: 0 }],
  cited: { itemId: `i-${candidateId}`, claim: false },
  ...more,
});
const item = (candidateId: string, source: object) => ({
  id: `i-${candidateId}`,
  sourceId: `s-${candidateId}`,
  excerpt: 'Wrote the release test plan.',
  excerptSpan: null,
  source: { kind: 'document', label: 'Test plan', url: null, blobFileId: null, capturedAt: new Date(), ...source },
});

beforeEach(() => {
  fake.files.mockReturnValue({});
  fake.jobs.mockResolvedValue([{ id: JOB, title: 'QA Automation Engineer', stage: 'sourcing' }]);
  fake.match.mockResolvedValue({
    run: null,
    eligible: 3,
    checked: 3,
    notChecked: { waiting: 0, budget_used_up: 0, could_not_read: 0 },
    people: [person('p1', 'Hala Saleh'), person('p2', 'Noura Al Ketbi'), person('p3', 'Lukas Schmidt')],
    results: [result('p1'), result('p2'), result('p3', { notYetScored: true }), result('gone')],
    leftOut: {
      hired: [],
      archived: [{ candidateId: 'a1', displayName: 'Youssef Aziz' }],
      already_on_job: [],
      withdrawn: [],
      no_related_skills: [],
    },
  });
  fake.items.mockResolvedValue([
    item('p1', { url: 'https://code.credalent.example/hala/suite', capturedAt: new Date('2020-01-01T00:00:00Z') }),
    item('p2', { blobFileId: 'f2' }),
    item('p3', { url: 'https://code.credalent.example/lukas' }),
  ]);
});

const load = async () => {
  const data = await loadMatches(JOB);
  if (!data || typeof data === 'string') throw new Error('no list');
  return data;
};

describe('loadMatches', () => {
  it('opens a link or a file, marks old evidence and cites nothing for someone not scored', async () => {
    const data = await load();
    expect(data.rows.map((r) => [r.name, r.cited?.href ?? null, r.stale, r.evidenced])).toEqual([
      ['Hala Saleh', 'https://code.credalent.example/hala/suite', true, 1],
      ['Noura Al Ketbi', '/api/files/f2/link', false, 1],
      ['Lukas Schmidt', null, false, 1],
    ]);
    expect(data.rows[2]?.score).toBeNull();
    expect(data.leftOut).toEqual([{ reason: 'archived', people: [{ personId: 'a1', name: 'Youssef Aziz' }] }]);
    expect(data.open).toBe(true);
  });

  // SAFETY: mutation check: the `shown` filter dropped from loadMatches -> this test failed (Hala's source was cited)
  it('cites no source a recruiter in a group is not shown, and asks for nobody else', async () => {
    await load();
    expect(fake.sources).not.toHaveBeenCalled();
    fake.member.reach = { jobIds: [JOB], clientIds: [], hiddenJobIds: [], lookJobIds: [] };
    fake.sources.mockResolvedValue([{ id: 's-p2' }]);
    try {
      const data = await load();
      expect(data.rows.map((r) => [r.name, r.cited?.href ?? null])).toEqual([
        ['Hala Saleh', null],
        ['Noura Al Ketbi', '/api/files/f2/link'],
        ['Lukas Schmidt', null],
      ]);
      expect(data.rows[0]?.score).toEqual({ backed: 66, upTo: 81 });
    } finally {
      delete fake.member.reach;
    }
  });

  it('offers no file link with no storage, and nothing on a closed job', async () => {
    fake.files.mockReturnValue(null);
    fake.jobs.mockResolvedValue([{ id: JOB, title: 'QA Automation Engineer', stage: 'closed' }]);
    const data = await load();
    expect(data.rows[1]?.cited?.href).toBeNull();
    expect(data.open).toBe(false);
  });

  it('says there is no approved guide, and reads nothing for a malformed id', async () => {
    fake.match.mockRejectedValue(new MatchError('no_approved_guide'));
    expect(await loadMatches(JOB)).toBe('noGuide');
    expect(await loadMatches('not-an-id')).toBe('notFound');
  });
});
