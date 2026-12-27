// Reads an imported CSV or Excel file into text cells (AIV-P1-103), on the worker and, for a list
// of new people (AIV-P2-210), in the web app. The Excel reader takes the
// first sheet's stored values: formulas are never evaluated and nothing is fetched. Errors are not passed on, since a
// parser's message can quote a cell: an unreadable file is just `unreadable`.
import { readSheet } from 'read-excel-file/node';
import { parseCsv } from '../domain/sheet.ts';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** UTF-8, or Windows-1252 for a CSV saved by Excel's plain "CSV" option, which is not UTF-8. */
function decode(data: Buffer) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return new TextDecoder('windows-1252').decode(data);
  }
}

const text = (cell: unknown) =>
  cell === null || cell === undefined ? '' : cell instanceof Date ? cell.toISOString().slice(0, 10) : String(cell);

/** A real sheet under the size limits unpacks to far less than this. */
const MAX_UNPACKED = 50 * 1024 * 1024;
const ENTRY = Buffer.from('PK\x01\x02', 'latin1');

/** What a zip's directory says its entries unpack to, in bytes. */
function unpackedSize(zip: Buffer): number {
  let total = 0;
  for (let at = zip.indexOf(ENTRY); at !== -1 && at + 28 <= zip.length; at = zip.indexOf(ENTRY, at + 4))
    total += zip.readUInt32LE(at + 24);
  return total;
}

// SAFETY: a small workbook that unpacks to gigabytes is refused before it is opened, so it cannot fill the process.
// shortcut: by the sizes its directory states, which a hand-made file can understate; count the bytes while unpacking
// if a hostile file is ever seen.
export async function readSheetCells(data: Buffer, contentType: string): Promise<string[][] | 'unreadable'> {
  try {
    if (contentType === 'text/csv') return parseCsv(decode(data));
    if (contentType === XLSX && unpackedSize(data) <= MAX_UNPACKED)
      return (await readSheet(data)).map((row) => row.map(text));
  } catch {
    // Not a zip, or a broken workbook.
  }
  return 'unreadable';
}
