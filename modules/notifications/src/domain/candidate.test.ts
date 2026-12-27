import { describe, expect, it } from 'vitest';
import { candidateEvents, expired, MUTED_TEMPLATES, type ApplicationFacts } from './candidate.ts';

// AIV-P2-193: which rows an application calls for. Synthetic ids only.

const application: ApplicationFacts = {
  applicationId: 'a1',
  receivedAt: new Date('2026-11-16T06:00:00Z'),
  requestId: null,
  interviews: [],
  decidedAt: null,
};
const keys = (facts: Partial<ApplicationFacts>) =>
  candidateEvents([{ ...application, ...facts }], []).map((e) => `${e.key}|${e.kind}|${e.version}`);

describe('candidateEvents', () => {
  it('an application with nothing done on it calls only for "received"', () => {
    expect(keys({})).toEqual(['received:a1|good_to_know|']);
  });

  it('a request, one interview a round (the earliest of a panel) and a decision', () => {
    expect(
      keys({
        requestId: 'r1',
        interviews: [
          { round: 1, scheduledAt: new Date('2026-11-20T08:00:00Z') },
          { round: 1, scheduledAt: new Date('2026-11-20T07:00:00Z') },
        ],
        decidedAt: new Date('2026-11-21T06:00:00Z'),
      }),
    ).toEqual([
      'received:a1|good_to_know|',
      'proof_asked:r1|needs_you|',
      'interview:a1:1|needs_you|2026-11-20T07:00:00.000Z',
      'news:a1|good_to_know|2026-11-21T06:00:00.000Z',
    ]);
  });

  it('an event older than 90 days is not listed again, one still open always is', () => {
    const now = new Date('2027-06-01T00:00:00Z');
    expect(expired({ at: application.receivedAt }, now)).toBe(true);
    expect(expired({ at: null }, now)).toBe(false);
  });

  it('never stops the first ask: the request, the times, the invitation, the codes, or a message with words', () => {
    for (const template of [
      'evidence-request',
      'interview-times',
      'interview-invitation',
      'link-code',
      'deletion-code',
      'recruiter-message',
      'question-answered',
      'plus-payment-failed',
    ] as const)
      expect(MUTED_TEMPLATES[template]).toBeUndefined();
  });
});
