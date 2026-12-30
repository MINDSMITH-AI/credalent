/** @vitest-environment jsdom */
import { factsToValues } from '../domain/jobFacts.ts';
import { beforeEach, describe, expect, it } from 'vitest';
import type { KeptDraft } from '../domain/draft.ts';
import { clearDraft, readDraft, readSavedDraft, writeDraft, writeSavedDraft } from './draftStorage.ts';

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
    workMode: '',
    applicationsCloseOn: '',
    notes: '',
    seniorityTrack: 'individual',
    seniorityLevel: 'senior',
    ...factsToValues(null),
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
  skills: [],
  industry: null,
  drafted: { jobType: 'product_management', industry: null, leftOutNonSkill: false, leftOutLine: null, guardNotes: [] },
  copiedFrom: null,
};

beforeEach(() => sessionStorage.clear());

describe('the kept Add a job draft', () => {
  it('reads back what was written, and nothing once cleared', () => {
    writeDraft('w1:u1', draft);
    expect(readDraft('w1:u1')).toEqual(draft);
    clearDraft('w1:u1');
    expect(readDraft('w1:u1')).toBeNull();
  });

  it('keeps what "Save draft" saved beside the copy made while typing, and clears both', () => {
    writeSavedDraft('w1:u1', draft);
    writeDraft('w1:u1', { ...draft, typed: [] });
    expect(readSavedDraft('w1:u1')).toEqual(draft);
    clearDraft('w1:u1');
    expect([readSavedDraft('w1:u1'), readDraft('w1:u1')]).toEqual([null, null]);
  });

  // SAFETY: mutation check: the key dropped the scope -> this test failed (workspace B read workspace A's draft)
  it('keeps a draft to the workspace and user it was typed in', () => {
    writeDraft('w1:u1', draft);
    expect([readDraft('w2:u1'), readDraft('w1:u2')]).toEqual([null, null]);
  });

  // SAFETY: mutation check: readDraft returned JSON.parse unchecked -> this test failed (a malformed draft was restored)
  it.each([
    ['not JSON', '{'],
    ['another shape', JSON.stringify({ ...draft, rows: [{ name: 1 }] })],
  ])('treats %s as no draft', (_case, stored) => {
    sessionStorage.setItem('credalent.jobNew.draft:w1:u1', stored);
    expect(readDraft('w1:u1')).toBeNull();
  });
});
