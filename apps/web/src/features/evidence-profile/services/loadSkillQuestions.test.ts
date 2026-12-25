import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadSkillQuestions } from './loadSkillQuestions.ts';

// AIV-P1-564: the skill questions of an interview, with the modules faked. Synthetic ids only.
const INTERVIEW = '0190d4a2-0000-7000-9000-000000000564';
const member = vi.hoisted(() => ({ role: 'recruiter' as string, fail: false }));
vi.mock('@/server/workspace', () => ({
  inActiveWorkspace: async (fn: (ctx: object) => Promise<unknown>) => ({
    value: await fn({ tx: {}, workspaceId: 'w1', role: member.role }),
  }),
}));
vi.mock('@/server/interviews', () => ({
  getInterviews: () => ({
    getInterview: async () => ({ candidateId: 'c1', jobId: 'j1', rubricVersionId: 'v1', competencyIds: ['a'] }),
  }),
}));
vi.mock('@/server/jobs', () => ({
  getApprovedRubricReads: () => ({
    approvedRubric: async () => ({
      id: 'v1',
      competencies: [
        { id: 'a', name: 'Retrieval' },
        { id: 'b', name: 'Delivery' },
      ],
      skills: [
        { source: 'platform', skillKey: 'rag', competencies: ['Retrieval'] },
        { source: 'platform', skillKey: 'docker', competencies: ['Delivery'] },
      ],
    }),
  }),
}));
const row = (id: string) => ({
  id,
  name: id,
  mandatory: true,
  required: 4,
  level: null,
  claimed: 3,
  evidenceCount: 1,
  citations: [{ itemId: 'i1', start: 0, end: 4, backed: false, provenance: 'claim', level: 3 }],
});
vi.mock('@/server/assessment', () => ({
  getAssessment: () => ({
    getLatestAssessment: async () => {
      if (member.fail) throw new Error('database down');
      return { rubricVersionId: 'v1', skillScore: { rows: [row('platform:rag'), row('platform:docker')] } };
    },
  }),
}));
vi.mock('@/server/evidence', () => ({
  getEvidence: () => ({
    listSkillAsks: async () => [],
    listEvidenceForCandidate: async () => [
      { id: 'i1', excerpt: 'rag work', excerptSpan: 'page 1', limit: 'CV only', source: { kind: 'cv', label: 'CV' } },
    ],
  }),
}));

beforeEach(() => {
  member.role = 'recruiter';
  member.fail = false;
});

describe('loadSkillQuestions', () => {
  it("asks only about skills under the round's competencies", async () => {
    const found = await loadSkillQuestions(INTERVIEW);
    expect(found).toMatchObject([{ id: 'platform:rag', state: 'claimed', citations: [{ quote: 'rag ' }] }]);
    expect(found).toHaveLength(1);
  });

  // SAFETY: mutation check: `quotes = true` in loadSkillQuestions.ts -> this test failed
  it('gives a job-scoped member sources and limits, never the quoted lines (AGENTS.md 1.9)', async () => {
    member.role = 'interviewer';
    expect(await loadSkillQuestions(INTERVIEW)).toMatchObject([{ citations: [{ limit: 'CV only', quote: null }] }]);
  });

  it('answers a failed read with a plain failure to retry', async () => {
    member.fail = true;
    expect(await loadSkillQuestions(INTERVIEW)).toBe('failed');
  });
});
