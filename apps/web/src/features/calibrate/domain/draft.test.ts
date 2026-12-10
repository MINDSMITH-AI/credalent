import { describe, expect, it } from 'vitest';
import { confirmable, draftCards, edited, toConfirm, type Draft } from './draft.ts';

// "Calibrate with AI" (AIV-P2-142): the draft-to-view mapping. The origin is the server's: the page sends the seal.
const CALIBRATION = '0190d4a2-0000-7000-8000-000000000100';
const RANA = '0190d4a2-0000-7000-8000-000000000006';
const SARA = '0190d4a2-0000-7000-8000-000000000001';
const draft = (view: Draft['view'], reason: string | null): Draft => ({
  view,
  reason,
  citations: [{ itemId: 'item-1', label: 'CV', quote: 'Led the decision' }],
  seal: `seal-${view}`,
});

describe('draft cards', () => {
  const cards = draftCards([
    { candidateId: SARA, draft: draft('agree', null) },
    { candidateId: RANA, draft: draft('higher', 'A claim a request could back.') },
    { candidateId: 'daniel', draft: null },
  ]);

  it('prefill each card from its draft; a candidate with none starts empty', () => {
    expect(cards.map((c) => [c.view, c.text])).toEqual([
      ['agree', ''],
      ['higher', 'A claim a request could back.'],
      [null, ''],
    ]);
    expect(cards.map(edited)).toEqual([false, false, false]);
  });

  it('a changed view or reason is an edit; spaces around the reason are not', () => {
    const [sara, rana] = cards;
    if (!sara || !rana) throw new Error('no cards');
    expect(edited({ ...sara, view: 'higher', text: 'Led a product decision.' })).toBe(true);
    expect(edited({ ...rana, text: 'Led a product decision with clear results the CV undersells' })).toBe(true);
    expect(edited({ ...rana, text: '  A claim a request could back. ' })).toBe(false);
  });

  it('confirm sends each card with a view, its reason and its seal, and leaves out a card with none', () => {
    expect(toConfirm(CALIBRATION, cards)).toEqual([
      { calibrationId: CALIBRATION, candidateId: SARA, view: 'agree', draft: 'seal-agree' },
      {
        calibrationId: CALIBRATION,
        candidateId: RANA,
        view: 'higher',
        reason: 'A claim a request could back.',
        draft: 'seal-higher',
      },
    ]);
  });

  it('is confirmable once every higher or lower has a reason', () => {
    expect(confirmable(cards)).toBe(true);
    expect(confirmable(cards.map((c) => (c.view === 'higher' ? { ...c, text: ' ' } : c)))).toBe(false);
    expect(confirmable(cards.map((c) => ({ ...c, view: null })))).toBe(false);
  });
});
