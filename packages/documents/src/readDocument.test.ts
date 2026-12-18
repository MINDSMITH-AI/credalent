import { describe, expect, it } from 'vitest';
import { docx, oversizedDocx, paragraph, pdf } from './fixtures.ts';
import { DocumentUnreadable, readDocument } from './readDocument.ts';

const synthetic = 'Senior AI Engineer, Meridian Digital, Dubai, on-site';

const reason = (bytes: Uint8Array) => readDocument(bytes).catch((e: DocumentUnreadable) => e.reason);

describe('the shared document reader (AIV-P3-010, AIV-P1-670)', () => {
  it('reads the text of a PDF and of a DOCX', async () => {
    expect((await readDocument(pdf([{ lines: [[60, 780, synthetic]] }]))).text).toContain(synthetic);
    expect((await readDocument(docx(paragraph(synthetic)))).text).toBe(synthetic);
  });

  it('judges the kind by content, not by name: a PNG is unreadable', async () => {
    await expect(readDocument(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]))).rejects.toThrow(
      DocumentUnreadable,
    );
  });

  it('names why in a fixed code: unsupported, too large when unzipped, corrupt', async () => {
    expect(await reason(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]))).toBe('unsupported');
    expect(await reason(new TextEncoder().encode('%PDF-1.4 not a pdf'))).toBe('corrupt');
    expect(await reason(oversizedDocx())).toBe('too_large');
  });

  it('cuts at 100,000 characters and says so', async () => {
    const long = await readDocument(docx(paragraph('word '.repeat(30_000))));
    expect(long.text).toHaveLength(100_000);
    expect(long.truncated).toBe(true);
  });

  it('reads at most 10 pages of a PDF', async () => {
    const doc = await readDocument(pdf(Array.from({ length: 12 }, () => ({ lines: [[60, 780, synthetic]] }))));
    expect(doc.pages).toHaveLength(10);
    expect(doc.truncated).toBe(true);
  });

  // SAFETY: mutation check: put the parser's own message into the thrown error -> this test failed
  it('says nothing of the file in its error', async () => {
    const corrupt = new TextEncoder().encode(`%PDF-1.4 ${synthetic} not a pdf`);
    const error = await readDocument(corrupt).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DocumentUnreadable);
    expect(String((error as Error).message) + String((error as Error).stack)).not.toContain('Meridian');
  });
});
