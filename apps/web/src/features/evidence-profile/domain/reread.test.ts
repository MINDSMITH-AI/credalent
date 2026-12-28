import { describe, expect, it } from 'vitest';
import { rereadOutcome, rereadState, type RereadState } from './reread.ts';

// AIV-P1-703: what a person who confirmed a re-read is told, from the server's own state of that CV.
const target = { candidateId: 'c1', jobId: 'j1' };
const before = '2026-12-27T08:00:00.000Z';
const asked = '2026-12-27T09:00:00.000Z';
const state = (over: Partial<RereadState> = {}): RereadState => ({
  target,
  running: false,
  askedAt: asked,
  links: 2,
  ...over,
});
const ok = { ok: true, askedAt: asked } as const;

describe('rereadOutcome', () => {
  it.each([
    ['the read has not ended', state({ running: true, links: null }), 'running'],
    ['the page still holds the state from before the request', state({ askedAt: before, links: null }), 'running'],
    ['it queued two links', state(), 2],
    ['it found nothing new', state({ links: 0 }), 0],
    ['it ended without reading the file', state({ links: null }), 'failed'],
    ['its first read waits for the AI allowance', state({ links: null, waiting: true }), 'waiting'],
  ] as const)('%s', (_when, now, outcome) => {
    expect(rereadOutcome(ok, now)).toBe(outcome);
  });

  it('says nothing was new when nothing was asked, and passes a refusal on', () => {
    expect(rereadOutcome({ ok: true, askedAt: null }, state({ links: null }))).toBe(0);
    expect(rereadOutcome({ ok: false, error: 'refused' }, state())).toBe('refused');
  });
});

describe('rereadState', () => {
  const cv = { askedAt: new Date(asked), linksQueued: null };
  it('offers a CV in any state but one the AI declined to read, and none with no CV', () => {
    expect(rereadState(target, { ...cv, status: 'pending' }, true)).toEqual({
      ...state({ running: true, links: null }),
      held: true,
    });
    for (const status of ['parsed', 'unreadable', 'failed', 'waiting'] as const)
      expect(rereadState(target, { ...cv, status })).toEqual({
        ...state({ links: null }),
        ...(status === 'waiting' && { waiting: true }),
      });
    expect(rereadState(target, { ...cv, status: 'refused' })).toBeNull();
    expect(rereadState(target, null)).toBeNull();
  });
});
