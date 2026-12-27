import { crc32, deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { readSheetCells } from './sheetFile.ts';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** A zip of these files, its directory stating each one's real unpacked size unless `states` says otherwise. */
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

  // SAFETY: mutation check: removed the unpackedSize check from readSheetCells -> this test failed (the sheet was read)
  it('refuses a workbook that unpacks past the limit, without opening it', async () => {
    expect(await readSheetCells(zip(workbook, 60 * 1024 * 1024), XLSX)).toBe('unreadable');
  });

  it('a file that is no workbook is unreadable', async () => {
    expect(await readSheetCells(Buffer.from('%PDF-1.7'), XLSX)).toBe('unreadable');
  });
});
