import { describe, expect, it } from 'vitest';
import { addressProblems, inviteSchema, lastDayProblem, parseAddresses } from './teamInvite.ts';

// AIV-P2-202: what a person typed on "Add people to your team". Synthetic addresses (personas.md).
describe('address parsing', () => {
  it('splits on commas, semicolons and white space, lower-cases, and drops blanks', () => {
    expect(parseAddresses(' Adam@example.com,priya@example.com ;\n sami@example.com, ')).toEqual([
      'adam@example.com',
      'priya@example.com',
      'sami@example.com',
    ]);
    expect(parseAddresses('')).toEqual([]);
  });
});

describe('Scenario: Bad input sends nothing', () => {
  const onTeam = new Set(['rania.k@example.com']);

  it('names each problem once, in the order typed: incomplete, written twice, already on the team', () => {
    expect(
      addressProblems(
        parseAddresses('adam@, priya@example.com, PRIYA@example.com, rania.k@example.com, sami@example.com'),
        onTeam,
      ),
    ).toEqual([
      { address: 'adam@', problem: 'incomplete' },
      { address: 'priya@example.com', problem: 'twice' },
      { address: 'rania.k@example.com', problem: 'on_team' },
    ]);
  });

  it('finds nothing wrong with whole, distinct addresses that are not on the team', () => {
    expect(addressProblems(['adam@example.com', 'priya@example.com'], onTeam)).toEqual([]);
  });

  it('the schema the server validates with refuses what the form refuses', () => {
    const valid = { emails: ['adam@example.com'], role: 'sales', lastDay: null };
    expect(inviteSchema.safeParse(valid).success).toBe(true);
    for (const bad of [
      { ...valid, emails: [] },
      { ...valid, emails: ['adam@'] },
      { ...valid, emails: ['adam@example.com', 'adam@example.com'] },
      { ...valid, emails: Array.from({ length: 21 }, (_, n) => `person${n}@example.com`) },
      { ...valid, role: 'recruiter' },
      { ...valid, lastDay: '31 January' },
      // An Owner has no last day.
      { ...valid, role: 'owner', lastDay: '2027-01-31' },
      { ...valid, extra: true },
    ])
      expect(inviteSchema.safeParse(bad).success).toBe(false);
  });
});

describe('the last day, on the injected clock', () => {
  const now = new Date('2026-12-26T09:00:00.000Z');
  it('is today (UTC) or later: access works through that day', () => {
    expect(lastDayProblem('2026-12-26', now)).toBeNull();
    expect(lastDayProblem('2027-01-31', now)).toBeNull();
    expect(lastDayProblem('2026-12-25', now)).toBe('past');
    expect(lastDayProblem('', now)).toBe('missing');
    expect(lastDayProblem('2027-02-30', now)).toBe('missing');
  });
});
