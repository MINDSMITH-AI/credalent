import { crc32, deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { readSheetCells } from './sheetFile.ts';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** A zip of these files, stating each one's real unpacked size unless `states` says otherwise. */
function zip(files: Record<string, string>, states?: number): Buffer {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const body = deflateRawSync(Buffer.from(text));
    const fields = Buffer.alloc(26);
    fields.writeUInt16LE(20, 0);
    fields.writeUInt16LE(8, 4);
    fields.writeUInt32LE(crc32(Buffer.from(text)), 10);
    fields.writeUInt32LE(body.length, 14);
    fields.writeUInt32LE(states ?? Buffer.byteLength(text), 18);
    fields.writeUInt16LE(name.length, 22);
    const local = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), fields, Buffer.from(name), body]);
    const rest = Buffer.alloc(14);
    rest.writeUInt32LE(offset, 10);
    directory.push(
      Buffer.concat([Buffer.from('PK\x01\x02', 'latin1'), Buffer.from([20, 0]), fields, rest, Buffer.from(name)]),
    );
    parts.push(local);
    offset += local.length;
  }
  const end = Buffer.alloc(18);
  end.writeUInt16LE(directory.length, 4);
  end.writeUInt16LE(directory.length, 6);
  end.writeUInt32LE(Buffer.concat(directory).length, 8);
  end.writeUInt32LE(offset, 12);
  return Buffer.concat([...parts, ...directory, Buffer.from('PK\x05\x06', 'latin1'), end]);
}

const ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const rels = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const workbook = {
  'xl/workbook.xml': `<workbook ${ns} xmlns:r="${rels}"><sheets><sheet name="People" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rels}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
  'xl/worksheets/sheet1.xml': `<worksheet ${ns}><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Email</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>hala@example.com</t></is></c></row></sheetData></worksheet>`,
};

describe('Scenario: Read and check: the file', () => {
  it('reads an Excel sheet as text cells', async () => {
    expect(await readSheetCells(zip(workbook), XLSX)).toEqual([['Email'], ['hala@example.com']]);
  });

  // SAFETY: mutation check: took the output limit out of unpack() -> both rows and "counts all the parts" failed (the
  // 60 MB sheet was read)
  it.each([
    ['states its real size', undefined],
    ['states 900 bytes', 900],
  ])(
    'a small upload that unpacks past the limit and %s is refused, for the import and for a smaller limit',
    async (_case, states) => {
      const { 'xl/worksheets/sheet1.xml': sheet, ...rest } = workbook;
      // Spaces between the cells: a sheet Excel would open, 1 MB or 60 MB of it, from under 100 KB.
      const padded = (megabytes: number) =>
        zip(
          {
            ...rest,
            'xl/worksheets/sheet1.xml': sheet.replace(
              '</sheetData>',
              `${' '.repeat(megabytes * 1024 * 1024)}</sheetData>`,
            ),
          },
          states,
        );
      expect(padded(60).length).toBeLessThan(100 * 1024);
      expect(await readSheetCells(padded(60), XLSX)).toBe('unreadable');
      expect(await readSheetCells(padded(1), XLSX)).toEqual([['Email'], ['hala@example.com']]);
      expect(await readSheetCells(padded(1), XLSX, { unpacked: 512 * 1024, cells: 1000 })).toBe('unreadable');
    },
  );

  it('counts all the parts together', async () => {
    const parts = Object.fromEntries(Array.from({ length: 6 }, (_, n) => [`xl/part${n}.xml`, ' '.repeat(1000)]));
    expect(await readSheetCells(zip({ ...workbook, ...parts }), XLSX, { unpacked: 5000, cells: 1000 })).toBe(
      'unreadable',
    );
  });

  // SAFETY: mutation check: ignored area() -> "a cell far to the right" failed (the sheet was read); "a row far down" was
  // not run without it, as it fills the process
  it.each([
    ['a cell far to the right', '<row r="1"><c r="ZZZZ1"><v>1</v></c></row>'],
    ['a row far down', '<row r="99999999"><c r="A99999999"><v>1</v></c></row>'],
    ['an address with other quotes and a > before it', `<row><c t=">" r = 'ZZZZ1'><v>1</v></c></row>`],
    ['an address only the parser would understand', '<row><c r="&#90;ZZZ1"><v>1</v></c></row>'],
    ['a row number used again and again', `${'<row r="1"><c/></row>'.repeat(2000)}<row r="1"><c><v>1</v></c></row>`],
  ])('%s is refused, though the file is tiny', async (_case, rows) => {
    const sheet = `<worksheet ${ns}><sheetData>${rows}</sheetData></worksheet>`;
    const file = zip({ ...workbook, 'xl/worksheets/sheet1.xml': sheet });
    expect(await readSheetCells(file, XLSX, { unpacked: 5 * 1024 * 1024, cells: 1000 })).toBe('unreadable');
  });

  it('a file that is no workbook is unreadable', async () => {
    expect(await readSheetCells(Buffer.from('%PDF-1.7'), XLSX)).toBe('unreadable');
  });
});
