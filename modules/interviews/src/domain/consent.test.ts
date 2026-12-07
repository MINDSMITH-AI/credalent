import { describe, expect, it } from 'vitest';
import { CONSENT_VERSION, consentAnswersSchema, consentInForce, wordingParts, type ConsentRow } from './consent.ts';

const row = (minute: number, transcription: boolean, over: Partial<ConsentRow> = {}): ConsentRow => ({
  id: `id-${minute}`,
  workspaceId: 'w1',
  interviewId: 'i1',
  transcription,
  challenges: false,
  extraTime: false,
  wordingVersion: CONSENT_VERSION,
  answeredAt: new Date(Date.UTC(2026, 11, 8, 10, minute)),
  ...over,
});

describe('the candidate consent in force (AIV-P1-200)', () => {
  // SAFETY: mutation check: treated a missing answer as yes -> this test failed
  it('no answer is null, which counts as no', () => {
    expect(consentInForce([])).toBeNull();
  });

  it('the newest row is the answer in force, whatever order the rows come in', () => {
    const rows = [row(20, false), row(0, true, { challenges: true }), row(10, true, { extraTime: true })];
    expect(consentInForce(rows)).toMatchObject({ transcription: false, extraTime: false, challenges: false });
    expect(consentInForce(rows.slice(1))).toMatchObject({ transcription: true, extraTime: true });
  });

  it('two answers in one instant: the later id (uuidv7) is in force, whatever order the rows come in', () => {
    const a = row(5, true, { id: '0190-a' });
    const b = row(5, false, { id: '0190-b' });
    expect(consentInForce([a, b])?.transcription).toBe(false);
    expect(consentInForce([b, a])?.transcription).toBe(false);
  });

  it('a withdrawal keeps the time it was made, and a first "no" is not a withdrawal', () => {
    expect(consentInForce([row(0, true), row(20, false)])?.withdrawnAt).toEqual(new Date('2026-12-08T10:20:00.000Z'));
    expect(consentInForce([row(0, false)])?.withdrawnAt).toBeNull();
    expect(consentInForce([row(0, false), row(5, true)])?.withdrawnAt).toBeNull();
  });

  it('keeps the wording version the answer was given on', () => {
    expect(consentInForce([row(0, true, { wordingVersion: 'interview-consent@0' })])?.wordingVersion).toBe(
      'interview-consent@0',
    );
  });

  it('takes three booleans and nothing else', () => {
    const all = { transcription: true, challenges: false, extraTime: true };
    expect(consentAnswersSchema.safeParse(all).success).toBe(true);
    expect(consentAnswersSchema.safeParse({ transcription: true, challenges: false }).success).toBe(false);
    expect(consentAnswersSchema.safeParse({ ...all, reason: 'x' }).success).toBe(false);
  });

  it('splits the wording at "@" so the audit log accepts it', () => {
    expect(wordingParts(CONSENT_VERSION)).toEqual({ wording: 'interview-consent', revision: '1' });
  });
});
