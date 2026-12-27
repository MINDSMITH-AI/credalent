import { Worker } from 'node:worker_threads';
import { crc32, deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { reader, readSheetCells } from './sheetFile.ts';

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

const XML = 'xl/worksheets/sheet1.xml';
const sheetOf = (rows: string) => ({
  ...workbook,
  [XML]: `<worksheet ${ns}><sheetData>${rows}</sheetData></worksheet>`,
});
/** A workbook whose cells read `shared`, one text however many cells name it. */
const sharing = (shared: string, rows: string) => ({
  ...sheetOf(rows),
  'xl/_rels/workbook.xml.rels': workbook['xl/_rels/workbook.xml.rels'].replace(
    '</Relationships>',
    `<Relationship Id="rId2" Type="${rels}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
  ),
  'xl/sharedStrings.xml': `<sst ${ns}><si><t xml:space="preserve">${shared}</t></si></sst>`,
});
const cellOf = (value: string) => `<row><c t="inlineStr"><is><t xml:space="preserve">${value}</t></is></c></row>`;
const SHARED = '<c t="s"><v>0</v></c>';
const LIST = { unpacked: 5 * 1024 * 1024, rows: 501, skipBlank: true } as const;
const read = (files: Record<string, string>, limits?: Parameters<typeof readSheetCells>[2]) =>
  readSheetCells(zip(files), XLSX, limits);
/** The answer, and the longest this process was kept from anything else while it waited. */
async function whileAnswering<T>(work: Promise<T>) {
  let last = performance.now();
  let longest = 0;
  const tick = setInterval(() => {
    longest = Math.max(longest, performance.now() - last);
    last = performance.now();
  }, 5);
  const answer = await work;
  clearInterval(tick);
  return { answer, longest };
}

describe('Scenario: Read and check: the file', () => {
  it('reads an Excel sheet as trimmed text cells, without the blank rows at its end', async () => {
    expect(await read(workbook)).toEqual([['Email'], ['hala@example.com']]);
    const rows = sheetOf([' Email ', ' ', 'hala@example.com', ' ', ''].map(cellOf).join(''));
    expect(await read(rows)).toEqual([['Email'], [], ['hala@example.com']]);
    expect(await read(rows, LIST)).toEqual([['Email'], ['hala@example.com']]);
  });

  it('reads a CSV, in UTF-8 or as Excel saves it on Windows', async () => {
    expect(await readSheetCells(Buffer.from('Name,Email\r\nZoé, zoe@example.com \r\n\r\n'), 'text/csv')).toEqual([
      ['Name', 'Email'],
      ['Zoé', 'zoe@example.com'],
    ]);
    expect(await readSheetCells(Buffer.from('Zoé', 'latin1'), 'text/csv')).toEqual([['Zoé']]);
  });

  it('gives one row more than the caller takes, so it can say there are too many', async () => {
    const csv = Buffer.from('Hala M,hala@example.com\n'.repeat(40_000));
    expect(await readSheetCells(csv, 'text/csv')).toHaveLength(1002);
    expect(await readSheetCells(csv, 'text/csv', LIST)).toHaveLength(502);
  });

  it('a file that is no workbook is unreadable', async () => {
    expect(await readSheetCells(Buffer.from('%PDF-1.7'), XLSX)).toBe('unreadable');
    expect(await readSheetCells(Buffer.from('Email'), 'application/pdf')).toBe('unreadable');
  });

  // SAFETY: mutation check: took the output limit out of unpack() -> both rows and "counts all the parts" failed
  it.each([
    ['states its real size', undefined],
    ['states 900 bytes', 900],
  ])('a small upload that unpacks past the limit and %s is refused', async (_case, states) => {
    // Spaces between the cells: a sheet Excel would open, 1 MB or 25 MB of it, from under 100 KB.
    const padded = (megabytes: number) =>
      zip(
        { ...workbook, [XML]: workbook[XML].replace('</sheetData>', `${' '.repeat(megabytes << 20)}</sheetData>`) },
        states,
      );
    expect(padded(25).length).toBeLessThan(100 * 1024);
    expect(await readSheetCells(padded(25), XLSX)).toBe('unreadable');
    expect(await readSheetCells(padded(1), XLSX)).toEqual([['Email'], ['hala@example.com']]);
    expect(await readSheetCells(padded(1), XLSX, { ...LIST, unpacked: 512 * 1024 })).toBe('unreadable');
  });

  it('counts all the parts together', async () => {
    const parts = Object.fromEntries(Array.from({ length: 6 }, (_, n) => [`xl/part${n}.xml`, ' '.repeat(1000)]));
    expect(await read({ ...workbook, ...parts }, { ...LIST, unpacked: 5000 })).toBe('unreadable');
  });
});

describe('a hostile file costs its own thread, never the process', () => {
  const far = '<!-- <row a=" --><row r="60000000"><c r="A60000000"><v>1</v></c></row><!-- "> -->';
  // SAFETY: mutation check, in a process of its own: took the array limit out of sheetWorker.ts -> the cell far to the
  // right aborted the whole process (exit 134), whatever the thread's heap limit.
  // Each a few KB. Without the limits these fill the process or hold it for seconds: never read one outside the thread.
  it.each([
    ['a row far down, hidden behind a comment', sheetOf(far), 'unreadable'],
    [
      'a cell far to the right, hidden the same way',
      sheetOf(far.replaceAll('60000000', '1').replace('"A1"', '"ZZZZZZ1"')),
      'unreadable',
    ],
    ['a tag that never ends, again and again', sheetOf('<c '.repeat(80_000)), 'unreadable'],
  ] as const)('%s', async (_case, files, expected) => {
    const { answer, longest } = await whileAnswering(read(files));
    expect(answer).toEqual(expected);
    expect(longest).toBeLessThan(1000);
  });

  it('one long text in thousands of header cells comes back cut', async () => {
    const { answer, longest } = await whileAnswering(
      read(sharing('Ab'.repeat(500_000), `<row>${SHARED.repeat(3000)}</row><row>${SHARED}</row>`), LIST),
    );
    expect(answer).toEqual(
      [Array(1000).fill('Ab'.repeat(4000)), ['Ab'.repeat(4000)]].map((row, n) =>
        n ? [...row, ...Array(999).fill('')] : row,
      ),
    );
    expect(longest).toBeLessThan(1000);
  });

  it('megabytes of spaces in ten thousand cells are an empty sheet', async () => {
    const rows = `<row>${SHARED.repeat(100)}</row>`.repeat(100);
    const { answer, longest } = await whileAnswering(read(sharing(' '.repeat(2_000_000), rows)));
    expect(answer).toEqual([]);
    expect(longest).toBeLessThan(1000);
  });

  // SAFETY: mutation check: took `resourceLimits` out of sheetFile.ts -> this test failed (no thread ran out of memory)
  it('one that fills the memory is ended for it, while the process goes on', async () => {
    // Every one of 20,000 rows as wide as the first: many small arrays, no single large one.
    const rows = `<row r="1"><c r="ZZZZ1"><v>1</v></c></row>${'<row><c><v>1</v></c></row>'.repeat(20_000)}`;
    const ended: string[] = [];
    const { answer, longest } = await whileAnswering(
      readSheetCells(zip(sheetOf(rows)), XLSX, undefined, (...file) => {
        const thread = reader(...file);
        thread.once('error', (error) => ended.push(String((error as NodeJS.ErrnoException).code)));
        return thread;
      }),
    );
    expect(answer).toBe('unreadable');
    // That flag, set in some shells, overrides a thread's own limit: the shared memory watch (inThread) ends it then.
    const flag = process.env['NODE_OPTIONS']?.includes('max-old-space-size');
    expect(ended).toEqual(flag ? [] : ['ERR_WORKER_OUT_OF_MEMORY']);
    expect(longest).toBeLessThan(1000);
  });

  // SAFETY: mutation check: did not pass `timeoutMs` to inThread -> this test failed (still running when the test's own 5 s were up)
  it('one that never ends is ended at the time limit, while the process goes on', async () => {
    const ticks = new Int32Array(new SharedArrayBuffer(4));
    const endless = () =>
      new Worker('const t = require("node:worker_threads").workerData; for (;;) Atomics.add(t, 0, 1);', {
        eval: true,
        workerData: ticks,
      });
    const { answer, longest } = await whileAnswering(readSheetCells(Buffer.from(''), XLSX, undefined, endless, 300));
    expect(answer).toBe('unreadable');
    expect(longest).toBeLessThan(1000);
    const stopped = Atomics.load(ticks, 0);
    expect(stopped).toBeGreaterThan(0);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(Atomics.load(ticks, 0)).toBe(stopped);
  });

  it('reads one file at a time, and goes on after one that failed', async () => {
    let running = 0;
    let most = 0;
    const counted: typeof reader = (...file) => {
      most = Math.max(most, ++running);
      const thread = reader(...file);
      thread.once('exit', () => running--);
      return thread;
    };
    const files = [zip(workbook), Buffer.from('%PDF'), zip(workbook)];
    const answers = await Promise.all(files.map((file) => readSheetCells(file, XLSX, undefined, counted)));
    expect(answers.map((answer) => answer === 'unreadable')).toEqual([false, true, false]);
    expect(most).toBe(1);
  });
});
