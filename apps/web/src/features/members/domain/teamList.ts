// The file of "Add many at once" (AIV-P2-210): the empty list and what a filled one says. Pure, and read on the server
// only: the formula guard's module would bring the message catalogue into the page's script.
import type { ListedPerson } from '@credalent/workspaces';
import { cell } from '@/features/audit-trail/domain/auditCsv.ts';
import { LIST_MAX, type ListRefusal } from './teamImport.ts';

// The file's own words, not the page's: the reader knows them, so they are the same whatever the language of the page.
const COLUMNS = { name: 'Name', email: 'Email', role: 'Role', groupName: 'Group' } as const;
const ALSO: Record<keyof ListedPerson, readonly string[]> = {
  name: ['name', 'fullname'],
  email: ['email', 'emailaddress', 'workemail', 'mail'],
  role: ['role'],
  groupName: ['group', 'groupname'],
};

/** Rows as a CSV file, every cell through the formula guard. */
export const listCsv = (rows: readonly (readonly string[])[]) =>
  rows.map((cells) => `${cells.map(cell).join(',')}\r\n`).join('');

/** "Get the empty list": the columns alone. */
export const EMPTY_LIST = listCsv([Object.values(COLUMNS)]);

/** Only what the reader opens; the name says which, as browsers give a CSV several types. */
export const listType = (fileName: string) =>
  /\.csv$/i.test(fileName)
    ? 'text/csv'
    : /\.xlsx$/i.test(fileName)
      ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      : null;

/**
 * The people in a file's cells, or why it cannot be used. The first row that is not blank names the columns; blank rows
 * are skipped. Every cell is text: "=HYPERLINK(1)" is a name like any other.
 */
export function readTeamList(
  cells: readonly (readonly string[])[],
): { people: ListedPerson[] } | { error: ListRefusal } {
  const [header, ...rows] = cells.filter((row) => row.some((value) => value.trim() !== ''));
  if (!header) return { error: 'empty' };
  const names = header.map((value) => value.toLowerCase().replace(/[^a-z]/g, ''));
  const at = (field: keyof ListedPerson) => names.findIndex((name) => ALSO[field].includes(name));
  const columns = { name: at('name'), email: at('email'), role: at('role'), groupName: at('groupName') };
  if (columns.email === -1) return { error: 'noEmail' };
  if (rows.length === 0) return { error: 'empty' };
  if (rows.length > LIST_MAX) return { error: 'tooLarge' };
  const value = (row: readonly string[], field: keyof ListedPerson) =>
    (row[columns[field]] ?? '').trim().replace(/\s+/g, ' ');
  return {
    people: rows.map((row) => ({
      name: value(row, 'name'),
      email: value(row, 'email').toLowerCase(),
      role: value(row, 'role'),
      groupName: value(row, 'groupName'),
    })),
  };
}
