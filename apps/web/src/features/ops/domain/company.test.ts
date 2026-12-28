import { MIN_REASON_LENGTH } from '@credalent/workspaces';
import { describe, expect, it } from 'vitest';
import { changeOwnerSchema, givePlacesSchema, MIN_REASON, morePlaces } from './company.ts';

// AIV-P2-205: what the two cards send. The server's own rules are the control (server/operator.test.ts).
const WORKSPACE = '0190d4a2-0000-7000-8000-0000000000b1';
const reason = 'Two recruiters join in January';

describe("a company's places and owner, as the cards send them", () => {
  it('the reason is as long here as the workspaces module asks', () => {
    expect(MIN_REASON).toBe(MIN_REASON_LENGTH);
  });

  it('only a whole number above the places it has is more places', () => {
    expect(morePlaces('12', 10)).toBe(12);
    expect(morePlaces(' 11 ', 10)).toBe(11);
    for (const typed of ['10', '3', '0', '', '12.5', '-12', '1e3', 'twelve', '10001'])
      expect(morePlaces(typed, 10)).toBeNull();
  });

  it('a request carries no amount, plan or day, and a short reason is refused', () => {
    const places = { workspaceId: WORKSPACE, members: 12, requestKey: WORKSPACE, basedOn: 0, reason };
    expect(givePlacesSchema.parse({ ...places, amountMinor: 1, planId: 'p', effectiveOn: '2026-12-01' })).toEqual(
      places,
    );
    expect(givePlacesSchema.safeParse({ ...places, reason: 'More' }).success).toBe(false);
    expect(givePlacesSchema.safeParse({ ...places, members: 1.5 }).success).toBe(false);
    const owner = { workspaceId: WORKSPACE, toUserId: WORKSPACE, reason };
    expect(changeOwnerSchema.parse({ ...owner, askedBy: 'x', agreedBy: 'y' })).toEqual(owner);
    expect(changeOwnerSchema.safeParse({ ...owner, reason: ' left ' }).success).toBe(false);
    expect(changeOwnerSchema.safeParse({ ...owner, toUserId: 'yara' }).success).toBe(false);
  });
});
