import 'server-only';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import tokens from '@credalent/tokens/tokens.json' with { type: 'json' };
import Pdf from 'pdfkit';
import type { InvoicePaper } from '@/features/ops/domain/invoicePaper.ts';

// An invoice as an A4 PDF (AIV-P5-050), drawn from the same words as the page's preview. pdfkit: pure JavaScript, no
// browser in the container. A PDF needs literal colours, so they are read from the light theme's tokens.
// shortcut: left to right and Latin letters only; the fonts are Inter cut to Latin. Add an Arabic font and shaping with
// the Arabic invoice.
const { light } = tokens.color;
const INK = light.text;
const SOFT = light['text-2'];
const LINE = light['border-strong'];

const LEFT = 48;
const WIDTH = 595.28 - 2 * LEFT;
const RIGHT = LEFT + WIDTH;
/** Below this a table row or a block starts a new page: the footer keeps the rest. */
const BOTTOM = 770;
const COLUMNS = [
  { x: LEFT, width: 217, align: 'left' },
  { x: 269, width: 34, align: 'right' },
  { x: 311, width: 88, align: 'right' },
  { x: 407, width: 40, align: 'right' },
  { x: 455, width: 92, align: 'right' },
] as const;

/** The two faces, read once. The server runs in apps/web, in development and in the container. */
let faces: Promise<[Buffer, Buffer]> | undefined;
const fonts = () =>
  (faces ??= Promise.all([
    readFile(join(process.cwd(), 'src/app/fonts/inter-regular.ttf')),
    readFile(join(process.cwd(), 'src/app/fonts/inter-bold.ttf')),
  ]));

export async function invoicePdf(paper: InvoicePaper, brand: string): Promise<Uint8Array> {
  const [regular, bold] = await fonts();
  // The types name only a path for `font`; pdfkit takes the bytes, and without them it opens its built-in Helvetica.
  const doc = new Pdf({
    size: 'A4',
    margin: 0,
    bufferPages: true,
    font: regular as unknown as string,
    info: { Title: `${paper.title} ${paper.number}`, Author: brand },
    lang: 'en',
  });
  const chunks: Buffer[] = [];
  const done = new Promise<Uint8Array>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(new Uint8Array(Buffer.concat(chunks))));
    doc.on('error', reject);
  });
  doc.registerFont('regular', regular);
  doc.registerFont('bold', bold);

  /** Text in a box; returns where the next line starts. */
  const write = (
    text: string,
    x: number,
    y: number,
    {
      font = 'regular',
      size = 9.5,
      color = INK,
      width = WIDTH,
      align = 'left',
    }: { font?: string; size?: number; color?: string; width?: number; align?: 'left' | 'right' } = {},
  ) => {
    doc.font(font).fontSize(size).fillColor(color).text(text, x, y, { width, align, lineGap: 1.5 });
    return doc.y;
  };
  const rule = (y: number) => doc.moveTo(LEFT, y).lineTo(RIGHT, y).lineWidth(0.75).strokeColor(LINE).stroke();

  // The Credalent mark (packages/ui Logo.tsx), 28 pt of its 40 unit box.
  doc.save().translate(LEFT, 44).scale(0.7);
  doc.roundedRect(0, 0, 40, 40, 12).fill(light.brand);
  doc.lineWidth(4).lineCap('round').lineJoin('round');
  doc.path('M25 10a11.3 11.3 0 1 0 3.4 17.8').stroke(light['on-brand']);
  doc.path('m16 19 4.6 4.6L32 12').stroke(light['brand-mint']);
  doc.restore();
  write(brand, LEFT + 37, 49, { font: 'bold', size: 15 });
  write(paper.numberLabel, 300, 44, { color: SOFT, size: 8.5, width: RIGHT - 300, align: 'right' });
  write(paper.number, 300, 56, { font: 'bold', size: 12, width: RIGHT - 300, align: 'right' });

  let y = write(paper.title, LEFT, 100, { font: 'bold', size: 20 }) + 2;
  if (paper.state) y = write(paper.state, LEFT, y, { color: SOFT, size: 10.5 });
  y += 18;

  const third = (WIDTH - 32) / 3;
  y =
    Math.max(
      ...paper.blocks.map(({ heading, lines }, i) => {
        const x = LEFT + i * (third + 16);
        let at = write(heading, x, y, { color: SOFT, size: 8.5, width: third }) + 2;
        for (const [n, line] of lines.entries())
          at = write(line, x, at, { width: third, font: n === 0 && i < 2 ? 'bold' : 'regular' });
        return at;
      }),
    ) + 22;

  const head = () => {
    for (const [i, { x, width, align }] of COLUMNS.entries())
      write(paper.columns[i] ?? '', x, y, { color: SOFT, size: 8.5, width, align });
    y += 16;
    rule(y);
    y += 8;
  };
  const room = (needed: number, again?: () => void) => {
    if (y + needed <= BOTTOM) return;
    doc.addPage();
    y = 48;
    again?.();
  };
  head();
  for (const row of paper.rows) {
    const [first] = COLUMNS;
    const tall =
      doc.font('bold').fontSize(9.5).heightOfString(row.title, { width: first.width, lineGap: 1.5 }) +
      (row.detail ? doc.font('regular').fontSize(8.5).heightOfString(row.detail, { width: first.width }) + 4 : 0) +
      12;
    room(tall, head);
    const top = y;
    let end = write(row.title, first.x, top, { font: 'bold', width: first.width });
    if (row.detail) end = write(row.detail, first.x, end, { color: SOFT, size: 8.5, width: first.width });
    for (const [i, value] of [row.quantity, row.unit, row.vat, row.amount].entries()) {
      const column = COLUMNS[i + 1];
      if (column) write(value, column.x, top, { width: column.width, align: column.align });
    }
    y = end + 6;
    rule(y);
    y += 8;
  }

  room(90);
  for (const [i, { label, value }] of paper.totals.entries()) {
    const last = i === paper.totals.length - 1;
    const style = { font: last ? 'bold' : 'regular', size: last ? 12 : 9.5, align: 'right' } as const;
    write(label, 269, y, { ...style, width: 178 });
    y = write(value, 455, y, { ...style, width: 92 }) + 5;
  }

  if (paper.placeholder) {
    room(40);
    y = write(`${paper.placeholder.label}: ${paper.placeholder.text}`, LEFT, y + 14, { font: 'bold' });
  }
  if (paper.pay) {
    room(80);
    y = write(paper.pay.heading, LEFT, y + 14, { font: 'bold', size: 10.5 }) + 3;
    for (const line of paper.pay.lines) y = write(line, LEFT, y);
  }
  if (paper.contact) {
    room(30);
    y = write(paper.contact, LEFT, y + 12, { color: SOFT, size: 8.5 });
  }

  const { count } = doc.bufferedPageRange();
  for (let page = 0; page < count; page += 1) {
    doc.switchToPage(page);
    rule(794);
    write(paper.footer, LEFT, 802, { color: SOFT, size: 8, width: WIDTH - 50 });
    if (count > 1)
      write(`${page + 1} / ${count}`, RIGHT - 45, 802, { color: SOFT, size: 8, width: 45, align: 'right' });
    if (paper.watermark) {
      doc
        .save()
        .rotate(-35, { origin: [297, 420] })
        .fillOpacity(0.08);
      doc.font('bold').fontSize(120).fillColor(INK).text(paper.watermark, 0, 350, { width: 595, align: 'center' });
      doc.restore();
    }
  }
  doc.end();
  return done;
}
