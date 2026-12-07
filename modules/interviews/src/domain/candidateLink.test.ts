import { describe, expect, it } from 'vitest';
import { GUIDELINES_VERSION, joinPath, linkExpiry } from './candidateLink.ts';

describe('the candidate interview page link (AIV-P1-199)', () => {
  it('closes 2 hours after the scheduled time', () => {
    expect(linkExpiry(new Date('2026-12-08T10:00:00.000Z'))).toEqual(new Date('2026-12-08T12:00:00.000Z'));
  });

  it('carries only the token in its path', () => {
    expect(joinPath('abc')).toBe('/i/abc');
  });

  it('names the wording version the candidate ticks', () => {
    expect(GUIDELINES_VERSION).toBe('interview-guidelines@1');
  });
});
