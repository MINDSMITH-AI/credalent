// Synthetic PDF and Word files for the reader and its callers' tests. Never imported by production code.
import { strToU8, zipSync } from 'fflate';

export type Line = [x: number, y: number, text: string];
/** A link annotation: its box in points from the bottom left, and where it points. */
export type LinkAnnotation = [x0: number, y0: number, x1: number, y1: number, url: string];
/** `raw`: PDF drawing operators added after the lines, for text a fixture must hide. */
export type Page = { lines: Line[]; image?: boolean; links?: LinkAnnotation[]; raw?: string };

/** A tiny A4 PDF: Helvetica lines at points from the bottom left, and an optional one-pixel image. */
export function pdf(pages: Page[]): Uint8Array {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  objects.push(
    '<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 /Length 1 >>\nstream\nA\nendstream',
  );
  const kids = pages.map(({ lines, image, links = [], raw }) => {
    const text = [
      ...lines.map(([x, y, line]) => `BT /F1 10 Tf ${x} ${y} Td (${line.replace(/[\\()]/g, '\\$&')}) Tj ET`),
      ...(raw ? [raw] : []),
    ].join('\n');
    const content = image ? `${text}\nq 100 0 0 100 300 300 cm /Im1 Do Q` : text;
    objects.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    const annots = links.length
      ? ` /Annots [${links.map(([a, b, c, d, url]) => `<< /Type /Annot /Subtype /Link /Rect [${a} ${b} ${c} ${d}] /Border [0 0 0] /A << /S /URI /URI (${url}) >> >>`).join(' ')}]`
      : '';
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842]${annots} /Contents ${objects.length} 0 R /Resources << /Font << /F1 3 0 R >> /XObject << /Im1 4 0 R >> >> >>`,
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

/** A DOCX of the given body XML, with an optional header's XML and external hyperlink relationships. */
export function docx(body: string, header?: string, links: [id: string, url: string][] = [], styles = ''): Uint8Array {
  return zipSync(
    {
      ...(links.length
        ? {
            'word/_rels/document.xml.rels': strToU8(
              `<?xml version="1.0"?><Relationships>${links.map(([id, url]) => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${url}" TargetMode="External"/>`).join('')}</Relationships>`,
            ),
          }
        : {}),
      'word/document.xml': strToU8(`<?xml version="1.0"?><w:document><w:body>${body}</w:body></w:document>`),
      ...(styles ? { 'word/styles.xml': strToU8(`<?xml version="1.0"?><w:styles>${styles}</w:styles>`) } : {}),
      ...(header ? { 'word/header1.xml': strToU8(`<?xml version="1.0"?><w:hdr>${header}</w:hdr>`) } : {}),
    },
    // A fixed time, so the same content is the same bytes.
    { mtime: new Date(2026, 0, 1) },
  );
}

/** A DOCX whose word/document.xml inflates past the 5 MB cap. */
export const oversizedDocx = (): Uint8Array => zipSync({ 'word/document.xml': new Uint8Array(6 * 1024 * 1024) });
