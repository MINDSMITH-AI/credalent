import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { documentFixture } from '@/features/ops/domain/invoices.fixture.ts';
import { invoicePaper } from '@/features/ops/domain/invoicePaper.ts';
import { invoicePdf } from './invoicePdf';

// AIV-P5-050. The text is read back out of the PDF: each embedded font's map gives the letters of its glyph ids.
function textOf(pdf: Uint8Array): string {
  const raw = Buffer.from(pdf);
  const streams: string[] = [];
  for (let at = raw.indexOf('stream\n'); at !== -1; at = raw.indexOf('stream\n', at + 1)) {
    if (raw.subarray(at - 3, at).toString() === 'end') continue;
    const end = raw.indexOf('\nendstream', at);
    try {
      streams.push(inflateSync(raw.subarray(at + 7, end)).toString('latin1'));
    } catch {
      // The font files themselves are not text.
    }
  }
  const maps = streams.flatMap((s) => {
    const range = /beginbfrange\s([\s\S]*?)endbfrange/.exec(s)?.[1];
    if (!range) return [];
    const letters = [...range.matchAll(/<([0-9a-f]+)>(?=[^<]*(?:<|\]))/gi)].map((m) => m[1] ?? '');
    return [letters.slice(2).map((hex) => String.fromCodePoint(Number.parseInt(hex, 16)))];
  });
  const shown = streams.filter((s) => s.includes(' Tf')).join('\n');
  // Try every font's map for each run: the wrong one gives noise, which no expectation looks for.
  return maps
    .map((letters) =>
      [...shown.matchAll(/\[(.*?)\] TJ/g)]
        .map((run) =>
          [...(run[1] ?? '').matchAll(/<([0-9a-f]+)>/g)]
            .flatMap((hex) => (hex[1] ?? '').match(/.{4}/g) ?? [])
            .map((glyph) => letters[Number.parseInt(glyph, 16)] ?? '')
            .join(''),
        )
        .join(' '),
    )
    .join('\n')
    .replace(/\u00a0/g, ' ');
}
const pagesOf = (pdf: Uint8Array) =>
  Buffer.from(pdf)
    .toString('latin1')
    .match(/\/Type \/Page\b/g)?.length;
const draw = async (change: Parameters<typeof documentFixture>[0]) =>
  invoicePdf(invoicePaper(documentFixture(change), await getTranslations(defaultLocale, defaultTimeZone)), 'Credalent');

describe('the invoice PDF', () => {
  it('is one A4 page that says what the preview says', async () => {
    const pdf = await draw({});
    const text = textOf(pdf);
    expect(Buffer.from(pdf.subarray(0, 5)).toString()).toBe('%PDF-');
    expect(pagesOf(pdf)).toBe(1);
    for (const words of [
      'Tax invoice',
      'CR-INV-2026-0142',
      'Gulf Talent Partners',
      'AED 1,840.00',
      'AED 92.00',
      'AED 1,932.00',
      'Reference: CR-INV-2026-0142',
    ])
      expect(text).toContain(words);
    expect(text).not.toContain('Draft');
  });

  it('marks a draft', async () => {
    expect(textOf(await draw({ status: 'draft', number: null }))).toContain('Draft');
  });

  it('goes on to a second page when there are many lines, and loses none', async () => {
    const lines = Array.from({ length: 40 }, (_, i) => ({
      id: `m${i}`,
      kind: 'manual' as const,
      name: `Workshop day ${i + 1} of the programme`,
      included: null,
      quantity: 1,
      unitMinor: 1_000,
    }));
    const pdf = await draw({ lines });
    expect(pagesOf(pdf)).toBeGreaterThan(1);
    const text = textOf(pdf);
    for (const { name } of lines) expect(text).toContain(name);
  });
});
