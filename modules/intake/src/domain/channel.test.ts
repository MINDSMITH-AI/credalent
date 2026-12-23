import { describe, expect, it } from 'vitest';
import { classifyAttachment } from './channel.ts';

const MB = 1024 * 1024;

describe('Scenario Outline: an unusable attachment (AIV-P2-168)', () => {
  it.each([
    ['portfolio.png', 200, 'file_type'],
    ['cv.pdf', 12 * MB, 'file_too_large'],
    ['cv.docx', 0, 'file_empty'],
    ['cv', 200, 'file_type'],
    ['cv.pdf.exe', 200, 'file_type'],
    ['cv.pptx', 200, 'file_type'],
  ])('%s of %d bytes is %s', (name, size, reason) => {
    expect(classifyAttachment(name, size)).toBe(reason);
  });

  it.each(['cv.pdf', 'CV.DOCX'])('%s is read, its content type taken from the name', (name) => {
    expect(classifyAttachment(name, 10 * MB)).toEqual({ contentType: expect.stringContaining('application/') });
  });
});
