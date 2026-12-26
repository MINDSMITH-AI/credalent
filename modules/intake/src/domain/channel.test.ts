import { describe, expect, it } from 'vitest';
import { classifyAttachment } from './channel.ts';

const MB = 1024 * 1024;
const bytes = (size: number, start = '%PDF-1.7') => {
  const data = Buffer.alloc(size);
  data.write(start.slice(0, size), 'latin1');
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
    expect(classifyAttachment(name, bytes(size), 'api')).toBe(reason);
  });

  it.each([
    ['cv.pdf', '%PDF-1.7', 'application/pdf'],
    ['CV.DOCX', 'PK\x03\x04', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    ['cv.jpg', '\xff\xd8\xff', 'image/jpeg'],
    ['cv.JPEG', '\xff\xd8\xff', 'image/jpeg'],
    ['cv.png', '\x89PNG', 'image/png'],
  ])('%s is read, its content type taken from the name', (name, start, contentType) => {
    expect(classifyAttachment(name, bytes(10 * MB, start), 'api')).toEqual({ contentType });
  });

  it('a PDF with anything before its header is refused, as the parser could not read it', () => {
    expect(classifyAttachment('cv.pdf', bytes(200, '\n%PDF-1.7'), 'api')).toBe('file_type');
  });

  // SAFETY: mutation check: dropped the first-bytes line -> this test failed
  it.each(['cv.pdf', 'cv.docx', 'cv.jpg'])('a PNG renamed %s is not a CV', (name) => {
    expect(classifyAttachment(name, bytes(200, '\x89PNG\r\n'), 'api')).toBe('file_type');
  });

  // SAFETY: mutation check: dropped the mailbox rule -> this test failed
  it.each(['email', 'outlook'] as const)('a picture by %s is a signature logo, never an applicant', (channel) => {
    expect(classifyAttachment('logo.png', bytes(200, '\x89PNG'), channel)).toBe('file_type');
    expect(classifyAttachment('cv.pdf', bytes(200), channel)).toEqual({ contentType: 'application/pdf' });
  });
});
