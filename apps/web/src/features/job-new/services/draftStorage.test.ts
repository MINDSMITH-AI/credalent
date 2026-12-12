/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it } from 'vitest';
import type { KeptDraft } from '../domain/draft.ts';
import { clearDraft, readDraft, writeDraft } from './draftStorage.ts';

// AIV-P1-481: Add a job kept in this tab through a refresh. Synthetic job text only.
const draft: KeptDraft = {
  values: {
    jobType: 'product_management',
    title: 'Refresh test',
    description: 'Owns the payments roadmap.',
    team: '',
    clientId: '',
    location: '',
    hiringOwnerUserId: '',
  },
  rows: [
    {
      id: 'r1',
      name: 'Own product outcomes',
      evidenceExpected: 'Launch write-ups',
      weightPercent: 100,
      levelNeeded: 4,
      type: 'mandatory',
      origin: 'from_description',
      why: null,
      excerpts: [{ text: 'Owns the payments roadmap.', start: 0, end: 4 }],
      pack: null,
      removed: false,
    },
  ],
  typed: ['r1'],
  industry: null,
  drafted: { jobType: 'product_management', industry: null, leftOutNonSkill: false, leftOutLine: null },
  copiedFrom: null,
};

beforeEach(() => sessionStorage.clear());

describe('the kept Add a job draft', () => {
  it('reads back what was written, and nothing once cleared', () => {
    writeDraft(draft);
    expect(readDraft()).toEqual(draft);
    clearDraft();
    expect(readDraft()).toBeNull();
  });

  // SAFETY: mutation check: readDraft returned JSON.parse unchecked -> this test failed (a malformed draft was restored)
  it.each([
    ['not JSON', '{'],
    ['another shape', JSON.stringify({ ...draft, rows: [{ name: 1 }] })],
  ])('treats %s as no draft', (_case, stored) => {
    sessionStorage.setItem('credalent.jobNew.draft', stored);
    expect(readDraft()).toBeNull();
  });
});
