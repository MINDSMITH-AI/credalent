import { describe, expect, it } from 'vitest';
import { hasContactDetail, newProposalSchema } from './skill-proposals.ts';

describe('hasContactDetail', () => {
  it.each([
    'Write to hr@example.com for the role',
    'Apply at https://jobs.credalent.example/role',
    'See www.credalent.example',
    'Call +971 4 123 4567 today',
    'Call (04) 123-4567',
  ])('flags %s', (text) => expect(hasContactDetail(text)).toBe(true));

  it.each([
    'The team needs reranker fine-tuning for its search work.',
    'You will run 12 experiments across 3 teams in 2026.',
    'Own a 99.9% uptime target.',
  ])('keeps %s', (text) => expect(hasContactDetail(text)).toBe(false));
});

describe('newProposalSchema excerpt', () => {
  const base = { name: 'Reranker tuning', categoryGuess: null };
  it('stores no excerpt when it holds a contact detail or is empty, and keeps the proposal', () => {
    expect(newProposalSchema.parse({ ...base, excerpt: 'mail hr@example.com' }).excerpt).toBeNull();
    expect(newProposalSchema.parse({ ...base, excerpt: '  ' }).excerpt).toBeNull();
  });
  it('bounds a clean excerpt to 400 characters', () => {
    expect(newProposalSchema.parse({ ...base, excerpt: 'a'.repeat(900) }).excerpt).toHaveLength(400);
  });
});
