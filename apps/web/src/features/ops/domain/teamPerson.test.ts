import { OPERATOR_ROLES } from '@credalent/ops';
import { describe, expect, it } from 'vitest';
import { changeRoleSchema, personMay, removeSchema } from './teamPerson.ts';

// AIV-P2-203: what a person's page offers, from the team rules the server applies again. Synthetic cast (personas.md).
const PIA = { userId: 'pia', role: 'owner' as const };
const LINA = { userId: 'lina', role: 'admin' as const };
const rania = { userId: 'rania', role: 'support' as const, configured: false, paused: false, lastDay: null };
const sami = { userId: 'sami', role: 'owner' as const, configured: false, paused: false, lastDay: null };

describe('Scenario Outline: Refused on the server (what the page offers)', () => {
  it('an Owner gives any other role alone, and makes an Owner only by asking a second person', () => {
    const may = personMay(PIA, rania);
    expect(may.roles).toEqual({
      owner: 'second_person',
      admin: 'yes',
      sales: 'yes',
      marketing: 'yes',
      support: 'no',
      quality: 'yes',
      view_only: 'yes',
    });
    expect([may.pause, may.signOut, may.remove, may.lastDay]).toEqual([true, true, 'yes', true]);
  });

  // S4: an Owner has no last day, so the page does not offer Owner until the day is cleared.
  it('someone with a last day is not offered Owner; their last day can be changed, an Owner’s never', () => {
    const contractor = personMay(PIA, { ...rania, lastDay: '2027-01-31' });
    expect(contractor.roles.owner).toBe('no');
    expect(contractor.roles.quality).toBe('yes');
    expect(contractor.lastDay).toBe(true);
    expect(personMay(PIA, sami).lastDay).toBe(false);
    expect(personMay(LINA, { ...rania, userId: 'lina', role: 'admin' }).lastDay).toBe(false);
  });

  it('removing or demoting an Owner is offered to an Owner as a request for a second person', () => {
    const may = personMay(PIA, sami);
    expect(may.remove).toBe('second_person');
    expect(OPERATOR_ROLES.filter((role) => may.roles[role] === 'second_person')).toEqual(
      OPERATOR_ROLES.filter((role) => role !== 'owner'),
    );
    expect([may.pause, may.signOut]).toEqual([true, true]);
  });

  it('Lina H, an Admin, is offered nothing on an Owner, and cannot make one', () => {
    const may = personMay(LINA, sami);
    expect(Object.values(may.roles)).toEqual(OPERATOR_ROLES.map(() => 'no'));
    expect([may.pause, may.signOut, may.remove]).toEqual([false, false, 'no']);
    expect(personMay(LINA, rania).roles.owner).toBe('no');
    expect(personMay(LINA, rania).roles.quality).toBe('yes');
  });

  it('nobody is offered a change to themselves, except signing out', () => {
    const may = personMay(LINA, { ...rania, userId: 'lina', role: 'admin' });
    expect(Object.values(may.roles)).toEqual(OPERATOR_ROLES.map(() => 'no'));
    expect([may.pause, may.remove, may.signOut]).toEqual([false, 'no', true]);
  });

  it('an Owner named in configuration can only be signed out', () => {
    const may = personMay(PIA, { ...sami, configured: true });
    expect(Object.values(may.roles)).toEqual(OPERATOR_ROLES.map(() => 'no'));
    expect([may.pause, may.remove, may.signOut]).toEqual([false, 'no', true]);
  });

  it('Rania K, Support, is offered nothing', () => {
    const may = personMay({ userId: 'rania', role: 'support' }, { ...rania, userId: 'tom' });
    expect(Object.values(may.roles)).toEqual(OPERATOR_ROLES.map(() => 'no'));
    expect([may.pause, may.signOut, may.remove]).toEqual([false, false, 'no']);
  });
});

describe('what the page sends', () => {
  const id = '0190d4a2-0000-7000-8000-000000000012';
  it('opaque ids and a role of the team only', () => {
    expect(changeRoleSchema.safeParse({ operatorId: id, role: 'quality' }).success).toBe(true);
    expect(changeRoleSchema.safeParse({ operatorId: 'rania.k@example.com', role: 'quality' }).success).toBe(false);
    expect(changeRoleSchema.safeParse({ operatorId: id, role: 'recruiter' }).success).toBe(false);
    expect(removeSchema.safeParse({ operatorId: id, toUserId: null }).success).toBe(true);
    expect(removeSchema.safeParse({ operatorId: id, toUserId: 'tom' }).success).toBe(false);
  });
});
