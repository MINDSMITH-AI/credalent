import { ROLES } from '@credalent/workspaces';
import { describe, expect, it } from 'vitest';
import { ADD_ROLES } from './members.ts';
import { rolePreview, workGroups, type OpenWork } from './person.ts';

// AIV-P2-212: the words are the i18n keys `members.person.will.*` and `place.*`, read whole in TeamPerson.test.tsx.
describe('rolePreview', () => {
  it('says what the new role sees, and frees or uses a place only when the kind of role changes', () => {
    const place = Object.fromEntries(
      ROLES.map((from) => [from, ADD_ROLES.map((to) => rolePreview(from, to).place ?? '-').join(' ')]),
    );
    // To: admin, recruiter, hiring owner, interviewer.
    expect(place).toEqual({
      owner: '- - free free',
      admin: '- - free free',
      recruiter: '- - free free',
      hiring_owner: 'used used - -',
      interviewer: 'used used - -',
    });
    expect(rolePreview('recruiter', 'interviewer').will).toBe('interviewer');
  });
});

const work = (kind: OpenWork['kind'], id: string, not: string[] = []): OpenWork => ({ kind, id, label: id, not });

describe('workGroups', () => {
  const people = ['ayesha', 'yara', 'karim'].map((value) => ({ value, label: value }));

  it('one choice a kind, limited to who may hold every item, in the order the page lists them', () => {
    const groups = workGroups(
      [work('evidence_request', 'r1'), work('interview', 'i1'), work('interview', 'i2', ['yara'])],
      people,
      (userId, item) => !(userId === 'karim' && item.id === 'r1'),
    );
    expect(groups.map((g) => [g.key, g.items.map((i) => i.id), g.choices.map((c) => c.value)])).toEqual([
      ['interview:i1', ['i1', 'i2'], ['ayesha', 'karim']],
      ['evidence_request:r1', ['r1'], ['ayesha', 'yara']],
    ]);
  });

  it('where nobody may hold them all, one choice an item; nothing open, no group', () => {
    const groups = workGroups(
      [work('interview', 'i1', ['ayesha', 'yara']), work('interview', 'i2', ['karim'])],
      people,
      () => true,
    );
    expect(groups.map((g) => [g.key, g.choices.map((c) => c.value)])).toEqual([
      ['interview:i1', ['karim']],
      ['interview:i2', ['ayesha', 'yara']],
    ]);
    expect(workGroups([], people, () => true)).toEqual([]);
  });
});
