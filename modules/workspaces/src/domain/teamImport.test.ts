import { describe, expect, it } from 'vitest';
import {
  checkRows,
  isSending,
  listGroup,
  listPlaces,
  listRole,
  SEND_STOPPED_MS,
  type ListedPerson,
} from './teamImport.ts';

const person = (changes: Partial<ListedPerson> = {}): ListedPerson => ({
  name: 'Hala M',
  email: 'hala@example.com',
  role: 'Recruiter',
  groupName: '',
  ...changes,
});
const TEAM = ['Olivia@example.com'];
const INVITED = ['Sami@example.com'];
const GROUPS = ['Dubai technology'];
const check = (...rows: ListedPerson[]) => checkRows(rows, TEAM, INVITED, GROUPS);

describe('Scenario Outline: Each problem and its fix', () => {
  it.each([
    ['"noura@example"', { email: 'noura@example' }, 'email'],
    ['no email', { email: '' }, 'email'],
    ['a current member', { email: 'olivia@example.com' }, 'member'],
    ['someone whose invitation is open', { email: 'sami@example.com' }, 'invited'],
    ['an empty role', { role: '' }, 'no_role'],
    ['role "Owner"', { role: 'Owner' }, 'unknown_role'],
    ['role "constructor"', { role: 'constructor' }, 'unknown_role'],
    ['role "Interviewer"', { role: 'Interviewer' }, 'needs_job'],
    ['role "Hiring owner"', { role: 'hiring_owner' }, 'needs_job'],
    ['group "Sharjah"', { groupName: 'Sharjah' }, 'group'],
  ] as const)('%s', (_case, changes, problem) => {
    expect(check(person(changes))).toEqual([problem]);
  });

  it('an email listed twice: the first row stands, the later ones are flagged, whatever their case', () => {
    expect(check(person(), person({ email: 'HALA@example.com' }), person({ email: 'hala@example.com ' }))).toEqual([
      null,
      'twice',
      'twice',
    ]);
  });

  it('a whole row is ready, with a group of the workspace or none', () => {
    expect(
      check(person(), person({ email: 'omar@example.com', role: 'ADMIN', groupName: 'dubai  Technology' })),
    ).toEqual([null, null]);
  });
});

describe('the role a list can give', () => {
  // SAFETY: nobody is invited as the owner (ADR-029 point 10). mutation check: added `owner: 'admin'` to ROLE_WORDS -> this
  // test and the row "role Owner" failed
  it('is admin or recruiter, never owner, hiring owner or interviewer', () => {
    expect(['Recruiter', ' workspace admin ', 'Owner', 'Interviewer', 'hiring owner', ''].map(listRole)).toEqual([
      'recruiter',
      'admin',
      null,
      null,
      null,
      null,
    ]);
  });
});

describe('the group a row names (AIV-P2-216)', () => {
  it('is the same name in any case first, then the one that differs only in its dashes and spaces', () => {
    const groups = [{ name: 'Gulf-Banks' }, { name: 'Gulf Banks' }];
    expect(listGroup(' gulf banks ', groups)).toBe(groups[1]);
    expect(listGroup('gulf_banks', groups)).toBe(groups[0]);
    expect(listGroup('', groups)).toBeNull();
  });
});

describe('Scenario: Places are short', () => {
  it.each([
    ['4 of 10 used and 9 needed', 9, 6, { need: 9, first: 6, short: 3 }],
    ['16 free and 9 needed', 9, 16, { need: 9, first: 9, short: 0 }],
    ['none free', 9, 0, { need: 9, first: 0, short: 9 }],
    ['over the limit already', 2, -1, { need: 2, first: 0, short: 2 }],
    ['nothing limited', 9, null, { need: 9, first: 9, short: 0 }],
  ] as const)('%s', (_case, ready, free, expected) => {
    expect(listPlaces(ready, free)).toEqual(expected);
  });
});

describe('a send', () => {
  const at = new Date('2026-12-27T10:00:00Z');
  const later = (ms: number) => new Date(at.getTime() + ms);
  it('runs while a row waits, and has stopped after half an hour', () => {
    expect(isSending({ sentAt: at }, [{ sending: true }, { sending: false }], later(1000))).toBe(true);
    expect(isSending({ sentAt: at }, [{ sending: false }], later(1000))).toBe(false);
    expect(isSending({ sentAt: at }, [{ sending: true }], later(SEND_STOPPED_MS))).toBe(false);
  });
});
