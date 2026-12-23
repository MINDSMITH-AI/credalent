import { describe, expect, it } from 'vitest';
import { classifyAttachment } from './channel.ts';

const MB = 1024 * 1024;
const bytes = (size: number, start = '%PDF-1.7') => {
  const data = Buffer.alloc(size);
  data.write(start.slice(0, size));
  return data;
};

describe('Scenario Outline: an unusable attachment (AIV-P2-168)', () => {
  it.each([
    ['portfolio.png', 200, 'file_type'],
    ['cv.pdf', 12 * MB, 'file_too_large'],
    ['cv.docx', 0, 'file_empty'],
    ['cv', 200, 'file_type'],
    ['cv.pdf.exe', 200, 'file_type'],
    ['cv.pptx', 200, 'file_type'],
  ])('%s of %d bytes is %s', (name, size, reason) => {
    expect(classifyAttachment(name, bytes(size))).toBe(reason);
  });

  it.each([
    ['cv.pdf', '%PDF-1.7'],
    ['CV.DOCX', 'PK\x03\x04'],
  ])('%s is read, its content type taken from the name', (name, start) => {
    expect(classifyAttachment(name, bytes(10 * MB, start))).toEqual({
      contentType: expect.stringContaining('application/'),
    });
  });

  it('a PDF with anything before its header is refused, as the parser could not read it', () => {
    expect(classifyAttachment('cv.pdf', bytes(200, '\n%PDF-1.7'))).toBe('file_type');
  });

  // SAFETY: mutation check: dropped the startsLike line -> this test failed
  it.each(['cv.pdf', 'cv.docx'])('a picture renamed %s is not a CV', (name) => {
    expect(classifyAttachment(name, bytes(200, '\x89PNG\r\n'))).toBe('file_type');
  });
});
