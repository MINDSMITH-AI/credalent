import { isSkillGap } from '@credalent/assessment';
import { describe, expect, it } from 'vitest';
import { gapPeople, picksOf, pickKey, type GapPerson } from './gaps.ts';

const names = new Map<string, string | null>([
  ['priya', 'Priya Nair'],
  ['omar', 'Omar Al Suwaidi'],
  ['maria', 'Maria Santos'],
  ['sara', 'Sara Al Qahtani'],
]);
const competencies = new Map([
  ['llm', 'LLM systems in production'],
  ['retrieval', 'Retrieval and evaluation'],
]);
const row = (id: string, over: object = {}) => ({
  id,
  name: id,
  mandatory: true,
  required: 4,
  level: null,
  weightPercent: 50,
  requiredText: null,
  levelText: null,
  status: 'unverified' as const,
  evidenceCount: 0,
  claimed: null,
  citations: [],
  ...over,
});
const at = new Date('2026-12-21T09:00:00Z');
const people = (over: Partial<Parameters<typeof gapPeople>[0]> = {}) =>
  gapPeople({
    ranking: [
      { candidateId: 'sara', missingCritical: [] },
      { candidateId: 'priya', missingCritical: ['llm'] },
      { candidateId: 'omar', missingCritical: ['retrieval'] },
      { candidateId: 'maria', missingCritical: ['llm', 'retrieval'] },
      { candidateId: 'gone', missingCritical: ['llm'] },
    ],
    skills: [],
    asked: [],
    open: new Set(),
    names,
    competencies,
    isGap: isSkillGap,
    ...over,
  });

describe('Feature: Draft evidence requests for every unmet mandatory competency on a job', () => {
  it('names each person with what they miss, including someone with nothing at all behind it', () => {
    const found = people();
    expect(found.map((p) => p.name)).toEqual(['Priya Nair', 'Omar Al Suwaidi', 'Maria Santos']);
    expect(found[2]?.competencies.map((c) => c.name)).toEqual([
      'LLM systems in production',
      'Retrieval and evaluation',
    ]);
  });

  it('skips and names someone with an open request', () => {
    const omar = people({ open: new Set(['omar']) }).find((p) => p.candidateId === 'omar');
    expect(omar).toMatchObject({ open: true, competencies: [], skills: [] });
  });

  it('asks only unmet mandatory skills, and lists one already asked with its date instead', () => {
    const [sara] = people({
      ranking: [{ candidateId: 'sara', missingCritical: [] }],
      skills: [
        {
          candidateId: 'sara',
          rows: [
            row('platform:rag', { name: 'Retrieval and reranking' }),
            row('platform:python'),
            row('platform:docker', { mandatory: false }),
            row('platform:sql', { level: 4 }),
          ],
        },
      ],
      asked: [{ candidateId: 'sara', skillId: 'platform:rag', state: 'requested', at, assessed: false }],
    });
    expect(sara?.skills.map((s) => s.id)).toEqual(['platform:python']);
    expect(sara?.asked).toEqual([{ name: 'Retrieval and reranking', state: 'requested', at }]);
  });

  it('sends only what is ticked, for at most one send of people', () => {
    const found: GapPerson[] = people();
    const unticked = new Set([pickKey('priya', 'competency', 'llm')]);
    expect(picksOf(found, unticked, 10).map((p) => p.candidateId)).toEqual(['omar', 'maria']);
    expect(picksOf(found, new Set(), 1)).toHaveLength(1);
  });
});
