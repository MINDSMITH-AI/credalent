import { describe, expect, it } from 'vitest';
import { stoppedDuringCall, toConsentView } from './consent.ts';

// AIV-P1-200: the answers as the live page and the calendar's panel read them.
const base = {
  transcription: false,
  challenges: false,
  extraTime: false,
  wordingVersion: 'interview-consent@1',
  answeredAt: new Date('2026-12-08T10:20:00.000Z'),
};

describe('the consent view', () => {
  it('no answer is null, which the badges read as notes only and no tasks', () => {
    expect(toConsentView(null)).toBeNull();
    expect(toConsentView(undefined)).toBeNull();
  });

  it('carries the three answers, the wording and the withdrawal time as ISO, and not the time it was answered', () => {
    const view = toConsentView({ ...base, withdrawnAt: base.answeredAt });
    expect(view).toEqual({
      transcription: false,
      challenges: false,
      extraTime: false,
      wordingVersion: 'interview-consent@1',
      withdrawnAt: '2026-12-08T10:20:00.000Z',
    });
  });

  it('"from 14:20" only for a stop made at or after the call began, never for a "no" given before it', () => {
    const stopped = toConsentView({ ...base, withdrawnAt: base.answeredAt });
    expect(stoppedDuringCall(stopped, '2026-12-08T10:00:00.000Z')).toEqual(new Date('2026-12-08T10:20:00.000Z'));
    expect(stoppedDuringCall(stopped, '2026-12-08T11:00:00.000Z')).toBeNull();
    expect(stoppedDuringCall(stopped, null)).toBeNull();
    expect(stoppedDuringCall(toConsentView({ ...base, withdrawnAt: null }), '2026-12-08T10:00:00.000Z')).toBeNull();
    expect(stoppedDuringCall(null, '2026-12-08T10:00:00.000Z')).toBeNull();
  });
});
