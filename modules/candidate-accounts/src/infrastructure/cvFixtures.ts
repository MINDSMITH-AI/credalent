// Synthetic CV files for the reader and check tests (the persona cast only). Never imported by the module.
import { strToU8, zipSync } from 'fflate';

export type Line = [x: number, y: number, text: string];
export type Page = { lines: Line[]; image?: boolean };

/** A tiny A4 PDF: Helvetica lines at points from the bottom left, and an optional one-pixel image. */
export function pdf(pages: Page[]): Uint8Array {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  objects.push(
    '<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 /Length 1 >>\nstream\nA\nendstream',
  );
  const kids = pages.map(({ lines, image }) => {
    const text = lines
      .map(([x, y, line]) => `BT /F1 10 Tf ${x} ${y} Td (${line.replace(/[\\()]/g, '\\$&')}) Tj ET`)
      .join('\n');
    const content = image ? `${text}\nq 100 0 0 100 300 300 cm /Im1 Do Q` : text;
    objects.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${objects.length} 0 R /Resources << /Font << /F1 3 0 R >> /XObject << /Im1 4 0 R >> >> >>`,
    );
    return `${objects.length} 0 R`;
  });
  objects[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`;
  let out = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const offset = out.length;
    out += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

export const paragraph = (text: string) => `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;

/** A DOCX of the given body XML, with an optional header's XML. */
export function docx(body: string, header?: string): Uint8Array {
  return zipSync({
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document><w:body>${body}</w:body></w:document>`),
    ...(header ? { 'word/header1.xml': strToU8(`<?xml version="1.0"?><w:hdr>${header}</w:hdr>`) } : {}),
  });
}

const column = (x: number, lines: string[], from = 780): Line[] => lines.map((line, i) => [x, from - i * 16, line]);

export const contactLines = ['Sara Al Qahtani', 'sara@example.com', '+44 7700 900123'];
export const experienceLines = [
  'Experience',
  'Senior AI Engineer, Example Retail',
  '2023 - Present',
  'Cut cost per request by 40%',
  'AI Engineer, Northwind',
  '2020 - 2023',
  'Built an evaluation set of common refund questions',
  'Led the move of the search service to a new index',
  'Wrote the on-call guide for the assistant team',
  'Education',
  'BSc Computer Science, 2016 - 2020',
];

/** Contact details and skills in a sidebar on the left, the work on the right. */
export const twoColumnCv = () =>
  pdf([
    {
      lines: [
        ...column(40, [...contactLines, 'Skills', 'Python', 'Retrieval', 'Evaluation', 'TypeScript']),
        ...column(250, experienceLines),
      ],
    },
  ]);

export const oneColumnCv = () =>
  pdf([{ lines: column(60, [...contactLines, ...experienceLines, 'Skills', 'Python']) }]);
