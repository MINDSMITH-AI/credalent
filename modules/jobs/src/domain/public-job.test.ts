import { describe, expect, it } from 'vitest';
import { candidateCompetencies, publicJobJson, slugFor, toPublicJobJson, type PublicJob } from './public-job.ts';

const job: PublicJob = {
  slug: 'senior-ai-engineer-3f9a1c',
  title: 'Senior AI Engineer',
  jobType: 'ai_llm_engineering',
  descriptor: 'A BNPL fintech',
  location: 'DIFC, Dubai',
  payBand: { minMinor: 3_500_000, maxMinor: 4_800_000, currency: 'AED' },
  description: 'Build the assistant that answers merchant questions.',
  contract: 'permanent',
  workPattern: 'hybrid',
  competencies: [{ name: 'LLM systems in production', candidateEvidence: 'An assistant you shipped', levelNeeded: 4 }],
  postedAt: new Date('2026-11-12T09:00:00.000Z'),
  applicationsOpenOn: null,
  applicationsCloseOn: '2026-12-31',
};

describe('slugFor', () => {
  it('makes a lowercase, hyphenated address with the random tail', () => {
    expect(slugFor('Senior Product Manager, Payments', '3f9a1c')).toBe('senior-product-manager-payments-3f9a1c');
    expect(slugFor('  Ingénieur QA / Test  ', 'a1b2c3')).toBe('ingenieur-qa-test-a1b2c3');
    expect(slugFor('مهندس', 'a1b2c3')).toBe('a1b2c3');
  });
});

describe('the public contract (publicJobJson)', () => {
  it('has exactly the public fields, and competencies exactly name, evidence expected and level', () => {
    expect(Object.keys(publicJobJson.shape)).toEqual([
      'slug',
      'title',
      'jobType',
      'descriptor',
      'location',
      'payBand',
      'description',
      'contract',
      'workPattern',
      'competencies',
      'postedAt',
      'applicationsOpenOn',
      'applicationsCloseOn',
    ]);
    expect(Object.keys(publicJobJson.shape.competencies.element.shape)).toEqual([
      'name',
      'candidateEvidence',
      'levelNeeded',
    ]);
  });

  // SAFETY: mutation check: z.strictObject -> z.object in publicJobJson -> this test failed (weight passed through)
  it('refuses a response carrying a weight, a client name or a workspace id', () => {
    const json = toPublicJobJson(job);
    expect(json.postedAt).toBe('2026-11-12T09:00:00.000Z');
    expect(json.applicationsCloseOn).toBe('2026-12-31');
    expect(publicJobJson.safeParse({ ...json, clientName: 'Falcon Pay' }).success).toBe(false);
    expect(publicJobJson.safeParse({ ...json, workspaceId: 'w1' }).success).toBe(false);
    const weighted = { ...json, competencies: [{ ...job.competencies[0], weightPercent: 25 }] };
    expect(publicJobJson.safeParse(weighted).success).toBe(false);
  });
});

// AIV-P1-374: a listing stored before the candidate-facing text holds the recruiter's third-person wording.
describe('candidateCompetencies', () => {
  // SAFETY: mutation check: `candidateEvidence ?? null` -> `candidateEvidence ?? evidenceExpected` -> this test failed
  it('never returns the recruiter text, falling back to null for the page to word', () => {
    const stored = [
      { name: 'Retrieval', evidenceExpected: 'A search system they built, and their part in it', levelNeeded: 4 },
      { name: 'Python', candidateEvidence: 'Code you wrote and kept running', levelNeeded: 3 },
    ];
    expect(candidateCompetencies(stored)).toEqual([
      { name: 'Retrieval', candidateEvidence: null, levelNeeded: 4 },
      { name: 'Python', candidateEvidence: 'Code you wrote and kept running', levelNeeded: 3 },
    ]);
    expect(JSON.stringify(candidateCompetencies(stored))).not.toContain('they built');
  });
});
