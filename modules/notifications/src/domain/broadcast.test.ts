import { describe, expect, it } from 'vitest';
import { assertSendable, composeSchema, rolesReached, sendTime, statusOf } from './broadcast.ts';
import { fillWords, wordsProblem } from './rules.ts';

const input = {
  roles: ['admin'],
  scope: 'all',
  problemId: null,
  workspaceIds: [],
  service: false,
  kind: 'good_to_know',
  title: 'T',
  body: 'B',
  button: 'Open',
  target: 'help',
  at: null,
};

describe('a hand-written message', () => {
  it('takes 160 letters of text and refuses the 161st', () => {
    expect(composeSchema.safeParse({ ...input, body: 'a'.repeat(160) }).success).toBe(true);
    expect(composeSchema.safeParse({ ...input, body: 'a'.repeat(161) }).success).toBe(false);
    expect(composeSchema.safeParse({ ...input, target: 'https://example.com' }).success).toBe(false);
  });

  it('reads a planned time as Gulf time', () => {
    expect(sendTime({ day: '2026-11-22', time: '09:00' }, new Date(0)).toISOString()).toBe('2026-11-22T05:00:00.000Z');
    const b = { sendAt: new Date(10), startedAt: null, finishedAt: null, endedAt: null, heldAt: null };
    expect([statusOf(b, new Date(0)), statusOf(b, new Date(10))]).toEqual(['planned', 'sending']);
  });

  // SAFETY: mutation check: returned `audience.roles` unfiltered -> this test failed
  it('reaches candidates only with service news to everyone', () => {
    const audience = { roles: ['candidate' as const], scope: 'all' as const, problemId: null, workspaceIds: [] };
    expect(rolesReached({ ...audience, service: false })).toEqual([]);
    expect(rolesReached({ ...audience, service: true, scope: 'chosen' })).toEqual([]);
    expect(rolesReached({ ...audience, service: true })).toEqual(['candidate']);
  });

  // SAFETY: mutation check: removed the over-500 refusal -> this test failed
  it('refuses nobody and more than 500', () => {
    expect(() => assertSendable(0)).toThrow('no_audience');
    expect(() => assertSendable(500)).not.toThrow();
    expect(() => assertSendable(501)).toThrow('needs_second_person');
    // AIV-P2-226: more than 500 only with a second person's agreement; nobody is still nobody.
    expect(() => assertSendable(501, true)).not.toThrow();
    expect(() => assertSendable(100_000, true)).not.toThrow();
    expect(() => assertSendable(500, true)).not.toThrow();
    expect(() => assertSendable(0, true)).toThrow('no_audience');
    expect(() => assertSendable(501, false)).toThrow('needs_second_person');
  });
});

describe("an automatic message's words", () => {
  // SAFETY: mutation check: allowed any name in braces -> this test failed
  it('allows only the placeholders of the rule, within 160 letters', () => {
    expect(wordsProblem('cv_received', '{count} CVs for {job}')).toBeNull();
    expect(wordsProblem('cv_received', '{candidate} sent a CV')).toBe('placeholder');
    expect(wordsProblem('support_reply', 'About {job}')).toBe('placeholder');
    expect(wordsProblem('cv_received', ' ')).toBe('empty');
    expect(wordsProblem('cv_received', 'a'.repeat(161))).toBe('tooLong');
    expect(fillWords('{count} CVs for {job}', { count: 3, job: 'AI Engineer' })).toBe('3 CVs for AI Engineer');
  });
});
