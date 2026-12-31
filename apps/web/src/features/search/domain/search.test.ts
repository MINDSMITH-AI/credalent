import { describe, expect, it } from 'vitest';
import {
  evidenceMarks,
  matches,
  MAX_PER_GROUP,
  preview,
  PREVIEW_CHARS,
  queryMarks,
  resultHrefs,
  searchResults,
  searchSchema,
} from './search.ts';

// AIV-P1-049: the top-bar search's matching. Synthetic cast only (docs/00-product/personas.md).
const hrefs = {
  job: (id: string) => `/app/jobs/${id}`,
  person: (p: string, j: string) => `/app/candidates/${p}?job=${j}`,
};
const ai = {
  id: 'j-ai',
  title: 'Senior AI Engineer',
  applicants: [
    { personId: 'p-sara', displayName: 'Sara Al Qahtani' },
    { personId: 'p-arjun', displayName: 'Arjun Menon' },
    { personId: 'p-unnamed', displayName: null },
  ],
};
const qa = {
  id: 'j-qa',
  title: 'QA Automation Engineer',
  applicants: [
    { personId: 'p-sara', displayName: 'Sara Al Qahtani' },
    { personId: 'p-hessa', displayName: 'Hessa Al Mazrouei' },
  ],
};

describe('Scenario: Find a candidate', () => {
  it('"Sara" finds Sara Al Qahtani once, on her first job: "Sara Al Qahtani · Senior AI Engineer"', () => {
    expect(searchResults('Sara', [ai, qa], hrefs)).toEqual({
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
  });

  it('matches jobs by title and people by name, ignoring case and accents', () => {
    expect(searchResults('qa', [ai, qa], hrefs).jobs).toEqual([
      { id: 'j-qa', title: 'QA Automation Engineer', href: '/app/jobs/j-qa' },
    ]);
    expect(matches('José Ortega', 'jose')).toBe(true);
    expect(matches('Hessa', 'HESS')).toBe(true);
  });
});

describe('Scenario: No results', () => {
  it('"zzzz" finds nothing in either group', () => {
    expect(searchResults('zzzz', [ai, qa], hrefs)).toEqual({ jobs: [], candidates: [] });
  });
});

describe('results', () => {
  it('stop at five per group', () => {
    const many = Array.from({ length: 8 }, (_, n) => ({ id: `j${n}`, title: `Engineer ${n}`, applicants: [] }));
    expect(searchResults('engineer', many, hrefs).jobs).toHaveLength(MAX_PER_GROUP);
  });

  it('read jobs, people, then evidence, in order: Enter opens the first', () => {
    const harness = {
      itemId: 'i-harness',
      name: 'Sara Al Qahtani',
      label: 'llm-eval-harness',
      excerpt: 'authored 412 of 460 commits',
      provenance: 'corroborated' as const,
      href: '/app/candidates/p-sara?job=j-ai#evidence-i-harness',
    };
    expect(resultHrefs({ ...searchResults('a', [ai, qa], hrefs), evidence: [harness] })).toEqual([
      '/app/jobs/j-ai',
      '/app/jobs/j-qa',
      '/app/candidates/p-sara?job=j-ai',
      '/app/candidates/p-arjun?job=j-ai',
      '/app/candidates/p-hessa?job=j-qa',
      '/app/candidates/p-sara?job=j-ai#evidence-i-harness',
    ]);
  });

  it('the posted query is trimmed text of 1 to 100 characters, nothing else', () => {
    expect(searchSchema.parse({ query: '  Sara ' })).toEqual({ query: 'Sara' });
    expect(searchSchema.safeParse({ query: '   ' }).success).toBe(false);
    expect(searchSchema.safeParse({ query: 'x'.repeat(101) }).success).toBe(false);
    expect(searchSchema.safeParse({ query: 'Sara', jobId: 'j' }).success).toBe(false);
  });
});

describe('Scenario: Find evidence by meaning (AIV-P1-162): the query words the highlighter marks', () => {
  it('marks "harness" in "llm-eval-harness", whole words only and in any case', () => {
    expect(queryMarks('Sara Al Qahtani · llm-eval-harness', 'evaluation Harness')).toEqual([{ start: 27, end: 34 }]);
    expect(queryMarks('Harness, harnessed', 'harness')).toEqual([{ start: 0, end: 7 }]);
  });

  it('shows at most PREVIEW_CHARS of an excerpt, cut with an ellipsis', () => {
    expect(preview('authored 412 of 460 commits')).toBe('authored 412 of 460 commits');
    expect(preview(`${'a'.repeat(PREVIEW_CHARS - 1)} tail`)).toBe(`${'a'.repeat(PREVIEW_CHARS - 1)}…`);
  });

  it('marks nothing when no word of the query occurs, or the words are under three letters', () => {
    expect(queryMarks('authored 412 of 460 commits', 'evaluation harness')).toEqual([]);
    expect(queryMarks('authored 412 of 460 commits', 'of')).toEqual([]);
  });

  it('marks the source label and excerpt of backed evidence, never the name, and nothing on a claim', () => {
    const backed = { label: 'llm-eval-harness', excerpt: 'harness runs', provenance: 'corroborated' as const };
    // "Sara Al Qahtani · llm-eval-harness": the label starts at 18.
    expect(evidenceMarks(backed, 'Sara harness', 18)).toEqual({
      title: [{ start: 27, end: 34 }],
      excerpt: [{ start: 0, end: 7 }],
    });
    for (const provenance of ['claim', 'awaiting-defence'] as const)
      expect(evidenceMarks({ ...backed, provenance }, 'harness', 18)).toEqual({ title: [], excerpt: [] });
  });
});

const titled = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `j${i}`, title: `Engineer ${i}`, applicants: [] }));

describe('searchResults cap', () => {
  it('says when more matched than are listed', () => {
    expect(searchResults('engineer', titled(6), hrefs).more).toBe(true);
    expect(searchResults('engineer', titled(5), hrefs).more).toBeUndefined();
  });
});

describe('Scenario: one typing slip still finds the job (AIV-P1-782)', () => {
  const jobs = ['Machine Learning Engineer', 'Senior Product Manager'].map((title, i) => ({
    id: `j${i}`,
    title,
    applicants: [{ personId: `p${i}`, displayName: 'Maria Santos' }],
  }));
  const found = (query: string) => searchResults(query, jobs, hrefs).jobs.map((job) => job.title);

  it.each(['machne learning', 'machinee learning', 'mahcine learning', 'nachine', 'learnign eng'])('"%s"', (query) => {
    expect(found(query)).toEqual(['Machine Learning Engineer']);
  });

  it('two slips, a short word and an unknown word find nothing, and an exact title is not joined by a near one', () => {
    expect([found('mchne learning'), found('mak'), found('machine nurse')]).toEqual([[], [], []]);
    const near = [...jobs, { id: 'j9', title: 'Machina Learning', applicants: [] }];
    expect(searchResults('machine', near, hrefs).jobs.map((job) => job.id)).toEqual(['j0']);
  });

  it('a near name is another person: no one is offered', () => {
    expect(searchResults('Maria Santis', jobs, hrefs).candidates).toEqual([]);
  });
});
