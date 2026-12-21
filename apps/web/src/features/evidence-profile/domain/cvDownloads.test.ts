import type { CandidateCv } from '@credalent/evidence';
import { describe, expect, it } from 'vitest';
import { cvDownloads } from './cvDownloads.ts';

const cv = (fileId: string | null, status: CandidateCv['status']): CandidateCv => ({
  sourceId: `s-${fileId}`,
  fileId,
  status,
  addedAt: new Date('2026-12-01T08:00:00Z'),
});

describe('cvDownloads (AIV-P1-707)', () => {
  it.each([
    ['clean', 'ready'],
    ['pending', 'waiting'],
    ['infected', 'unavailable'],
    ['rejected', 'unavailable'],
    [undefined, 'unavailable'],
  ] as const)('a file that is %s reads %s', (scan, file) => {
    const states = new Map(scan ? [['f1', scan]] : []);
    expect(cvDownloads([cv('f1', 'parsed')], states)[0]?.file).toBe(file);
  });

  it('maps each parse status to the card words, one entry per stored CV', () => {
    const list = cvDownloads(
      [cv('a', 'parsed'), cv('b', 'pending'), cv('c', 'waiting'), cv('d', 'failed'), cv(null, 'refused')],
      new Map(),
    );
    expect(list.map((c) => c.read)).toEqual(['read', 'reading', 'notRead', 'unreadable', 'unreadable']);
    expect(list[4]?.file).toBe('unavailable');
  });
});
