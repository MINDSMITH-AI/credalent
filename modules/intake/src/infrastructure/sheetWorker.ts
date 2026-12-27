// The worker thread's whole job (sheetFile.ts): one hostile file in, its cells as short, trimmed text or null out. A file
// that fills the memory or never ends takes this thread with it, not the process. The Excel reader takes the first
// sheet's stored values: formulas are never evaluated and nothing is fetched.
import { parentPort, workerData } from 'node:worker_threads';
import { crc32, inflateRawSync } from 'node:zlib';
// Not the node entry: that one starts threads of its own, outside this one's limits.
import { readSheet } from 'read-excel-file/universal-single-thread';
import { parseCsv } from '../domain/sheet.ts';
import type { SheetLimits } from './sheetFile.ts';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
// What is posted back, whatever the file holds: no name, address or signed link is longer, and no sheet anyone maps is wider.
const MAX_CHARS = 8000;
const MAX_COLUMNS = 1000;
const MAX_TOTAL = 20_000_000;

// SAFETY: a heap limit alone does not hold. When one array has to grow by more than the room left, V8 aborts the whole
// process, not this thread, and the parser fills every gap up to the last cell ("ZZZZZZ1"). So no array in this thread
// grows past Excel's own most rows, whatever the file says; everything smaller ends in this thread's own limit.
const MOST = 1_048_576;
const grown = (length: number) => {
  if (length > MOST) throw new Error('more than a sheet holds');
};
const { push, concat } = Array.prototype;
/* oxlint-disable no-extend-native -- only this thread's arrays, and the parser has no limit of its own */
Array.prototype.push = function (...items: unknown[]) {
  grown(this.length + items.length);
  return push.apply(this, items);
};
Array.prototype.concat = function (...items: unknown[]) {
  grown(items.reduce<number>((sum, item) => sum + (Array.isArray(item) ? item.length : 1), this.length));
  return concat.apply(this, items);
};
/* oxlint-enable no-extend-native */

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

/** The cells cut to size, without the blank rows at the end (or, with `skipBlank`, any). */
function bounded(rows: readonly (readonly unknown[])[], { rows: most, skipBlank }: SheetLimits): string[][] {
  const kept: string[][] = [];
  let total = 0;
  let filled = 0;
  for (const row of rows) {
    // Cut first: one very long text used in every cell must not be trimmed for each.
    const cells = row.slice(0, MAX_COLUMNS).map((cell) => text(cell).slice(0, MAX_CHARS).trim());
    const blank = cells.every((cell) => cell === '');
    if (blank && skipBlank) continue;
    kept.push(blank ? [] : cells);
    if (!blank) filled = kept.length;
    total += cells.reduce((sum, cell) => sum + cell.length, 0);
    if (total > MAX_TOTAL) throw new Error('too much text');
    // One more than the caller takes, so it can say there are too many.
    if (filled > most) break;
  }
  return kept.slice(0, filled);
}

async function read(data: Buffer, contentType: string, limits: SheetLimits): Promise<string[][] | null> {
  if (contentType === 'text/csv') return bounded(parseCsv(decode(data)), limits);
  if (contentType !== XLSX) return null;
  return bounded(await readSheet(pack(unpack(data, limits.unpacked)), { trim: false }), limits);
}

const { bytes, contentType, limits } = workerData as { bytes: Uint8Array; contentType: string; limits: SheetLimits };
// A worker's port has no origin: the rule is for window.postMessage.
/* oxlint-disable unicorn/require-post-message-target-origin */
// An error is not passed on: a parser's message can quote a cell.
void read(Buffer.from(bytes), contentType, limits).then(
  (cells) => parentPort?.postMessage(cells),
  () => parentPort?.postMessage(null),
);
