// Reads an imported CSV or Excel file into text cells (AIV-P1-103), on the worker and, for a list
// of new people (AIV-P2-210), in the web app. The Excel reader takes the
// first sheet's stored values: formulas are never evaluated and nothing is fetched. Errors are not passed on, since a
// parser's message can quote a cell: an unreadable file is just `unreadable`.
import { crc32, inflateRawSync } from 'node:zlib';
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

/** How large one workbook may be once it is open: its XML in bytes, and its area (rows times columns, gaps included). */
export type SheetLimits = { unpacked: number; cells: number };
/** A sheet import: 1,000 rows and any formatting around them. */
const IMPORT_LIMITS: SheetLimits = { unpacked: 50 * 1024 * 1024, cells: 10_000_000 };

/** Throws for a zip that is cut short, encrypted or packed in a way Excel does not use. */
const refuse = (): never => {
  throw new Error('unreadable workbook');
};

/**
 * The workbook's XML parts, unpacked here. SAFETY: the real bytes are counted while unpacking and it stops at `limit`,
 * whatever sizes the zip states about itself, so a small upload cannot fill the process.
 */
function unpack(zip: Buffer, limit: number): { name: string; data: Buffer }[] {
  const end = zip.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
  if (end === -1) refuse();
  const parts: { name: string; data: Buffer }[] = [];
  let left = limit;
  let at = zip.readUInt32LE(end + 16);
  for (let n = zip.readUInt16LE(end + 10); n > 0; n--) {
    if (zip.toString('latin1', at, at + 4) !== 'PK\x01\x02') refuse();
    const method = zip.readUInt16LE(at + 10);
    const packed = zip.readUInt32LE(at + 20);
    const nameEnd = at + 46 + zip.readUInt16LE(at + 28);
    const name = zip.toString('utf8', at + 46, nameEnd);
    const local = zip.readUInt32LE(at + 42);
    at = nameEnd + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
    // The parser reads no other part (pictures, printer settings).
    if (!/\.xml(\.rels)?$/.test(name)) continue;
    const from = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const body = zip.subarray(from, from + packed);
    // Throws once the output passes `maxOutputLength`, which may not be 0.
    const data = method === 8 ? inflateRawSync(body, { maxOutputLength: left + 1 }) : method === 0 ? body : refuse();
    left -= data.length;
    if (left < 0) refuse();
    parts.push({ name, data });
  }
  return parts;
}

/** The same parts as a zip that is not compressed, so the parser reads only bytes counted above. */
function pack(parts: readonly { name: string; data: Buffer }[]): Buffer {
  const files: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const { name, data } of parts) {
    const path = Buffer.from(name);
    // What the local header and the directory both say: version, flags, method, date, checksum, sizes, name length.
    const facts = Buffer.alloc(26);
    facts.writeUInt16LE(20, 0);
    facts.writeUInt32LE(crc32(data), 10);
    facts.writeUInt32LE(data.length, 14);
    facts.writeUInt32LE(data.length, 18);
    facts.writeUInt16LE(path.length, 22);
    const place = Buffer.alloc(14);
    place.writeUInt32LE(offset, 10);
    files.push(Buffer.from('PK\x03\x04', 'latin1'), facts, path, data);
    directory.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), facts, place, path);
    offset += 30 + path.length + data.length;
  }
  const listed = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(parts.length, 8);
  end.writeUInt16LE(parts.length, 10);
  end.writeUInt32LE(listed.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...files, listed, end]);
}

const TAG = /<(?:[^\s<>/:]+:)?(row|c)(?=[\s/>])((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
const ADDRESS = /(?:^|[\s:])r\s*=\s*["']([^"']*)/g;

/**
 * Rows times columns of a sheet. SAFETY: the parser fills every gap up to the last cell, so one cell addressed far away
 * ("ZZZZZ1") makes a file of a few hundred bytes fill the process. Never less than what the parser makes.
 */
function area(xml: string): number {
  let [row, column, rows, columns] = [0, 0, 0, 0];
  for (const [, tag, attributes = ''] of xml.matchAll(TAG)) {
    const addresses = Array.from(attributes.matchAll(ADDRESS), ([, value = '']) => {
      const [, letters = '', digits] = /^([A-Z]*)(\d+)$/.exec(value) ?? refuse();
      return { row: Number(digits), column: [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) };
    });
    if (tag === 'row') {
      const next = addresses.length ? Math.max(...addresses.map((a) => a.row)) : row + 1;
      // A row number used again goes on with its cells.
      if (next > rows) column = 0;
      row = next;
    } else {
      column = Math.max(column + 1, ...addresses.map((a) => a.column));
      row = Math.max(row, ...addresses.map((a) => a.row));
    }
    rows = Math.max(rows, row);
    columns = Math.max(columns, column);
  }
  return rows * columns;
}

/** The file as text cells, or `unreadable`: broken, not a sheet, or larger than `limits` once open. */
export async function readSheetCells(
  data: Buffer,
  contentType: string,
  limits: SheetLimits = IMPORT_LIMITS,
): Promise<string[][] | 'unreadable'> {
  try {
    if (contentType === 'text/csv') return parseCsv(decode(data));
    if (contentType === XLSX) {
      const parts = unpack(data, limits.unpacked);
      for (const part of parts) {
        const xml = part.data.includes('sheetData') ? part.data.toString('utf8') : '';
        if (area(xml) > limits.cells) return 'unreadable';
      }
      return (await readSheet(pack(parts))).map((row) => row.map(text));
    }
  } catch {
    // Not a zip, a broken workbook, or one that unpacks past the limit.
  }
  return 'unreadable';
}
