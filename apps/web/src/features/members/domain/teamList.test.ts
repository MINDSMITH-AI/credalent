import { describe, expect, it } from 'vitest';
import { LIST_MAX } from './teamImport.ts';
import { EMPTY_LIST, listCsv, listType, readTeamList } from './teamList.ts';

// AIV-P2-210: what a file's cells say. What is wrong with each person is modules/workspaces/src/domain/teamImport.test.ts.
const HEADER = ['Name', 'Email', 'Role', 'Group'];
const people = (count: number) => Array.from({ length: count }, (_, n) => ['', `person${n}@example.com`]);

describe('Scenario: Read and check', () => {
  it('reads each person in order, trimmed, with blank rows left out', () => {
    expect(
      readTeamList([
        [''],
        HEADER,
        [' Hala   M ', ' Hala@Example.com', 'Recruiter', 'Dubai technology'],
        ['', ''],
        ['Omar F'],
      ]),
    ).toEqual({
      people: [
        { name: 'Hala M', email: 'hala@example.com', role: 'Recruiter', groupName: 'Dubai technology' },
        { name: 'Omar F', email: '', role: '', groupName: '' },
      ],
    });
  });

  it('finds the columns by name, in any order, and only Email is needed', () => {
    expect(
      readTeamList([
        ['E-mail', 'Phone', 'NAME'],
        ['hala@example.com', '1', 'Hala M'],
      ]),
    ).toEqual({
      people: [{ name: 'Hala M', email: 'hala@example.com', role: '', groupName: '' }],
    });
  });
});

describe('Scenario Outline: A file that cannot be used', () => {
  it.each([
    ['over 500 rows', [HEADER, ...people(LIST_MAX + 1)], 'tooLarge'],
    [
      'without an Email column',
      [
        ['Name', 'Role'],
        ['Hala M', 'Recruiter'],
      ],
      'noEmail',
    ],
    ['empty', [], 'empty'],
    ['only blank cells', [['', ' ']], 'empty'],
    ['only the header', [HEADER], 'empty'],
  ])('%s', (_case, cells, error) => {
    expect(readTeamList(cells)).toEqual({ error });
  });

  it('500 people pass', () => {
    expect(readTeamList([HEADER, ...people(LIST_MAX)])).toHaveProperty('people.length', LIST_MAX);
  });

  it('only a CSV or an Excel workbook is read', () => {
    expect(
      ['list.csv', 'New recruiters January.XLSX', 'list.xls', 'list.pdf', 'csv'].map((name) => !!listType(name)),
    ).toEqual([true, true, false, false, false]);
  });
});

describe('Scenario: Formulas do nothing', () => {
  // SAFETY: mutation check: removed the apostrophe from `cell` in auditCsv.ts -> this test failed
  it('a name "=HYPERLINK(1)" is read as text, and a download of it starts with an apostrophe', () => {
    const read = readTeamList([HEADER, ['=HYPERLINK(1)', 'hala@example.com']]);
    if ('error' in read) throw new Error(read.error);
    expect(read.people[0]?.name).toBe('=HYPERLINK(1)');
    expect(listCsv(read.people.map((person) => [person.name, person.email]))).toBe(
      `"'=HYPERLINK(1)","hala@example.com"\r\n`,
    );
  });

  it('the empty list is the four columns', () => {
    expect(EMPTY_LIST).toBe('"Name","Email","Role","Group"\r\n');
  });
});
