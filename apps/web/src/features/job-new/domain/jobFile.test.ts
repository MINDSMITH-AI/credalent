import { describe, expect, it } from 'vitest';
import { fileKind, stillFromFile } from './jobFile.ts';

// AIV-P1-670: the file is saved only while the box still holds its text; the kind comes from the first bytes.
describe('stillFromFile', () => {
  it.each([
    ['the same text', 'Senior AI Engineer\nDubai', 'Senior AI Engineer\nDubai', true],
    ['line ends and outer spaces differ', 'A\r\nB', ' A\nB \n', true],
    ['an edited word', 'Senior AI Engineer', 'Junior AI Engineer', false],
    ['an emptied box', '  ', 'Senior AI Engineer', false],
  ])('%s', (_case, description, text, expected) => {
    expect(stillFromFile(description, text)).toBe(expected);
  });
});

describe('fileKind', () => {
  it.each([
    ['pdf', [0x25, 0x50, 0x44, 0x46, 0x2d, 1], 'pdf'],
    ['docx', [0x50, 0x4b, 0x03, 0x04, 9], 'docx'],
    ['png', [0x89, 0x50, 0x4e, 0x47], null],
    ['empty', [], null],
    ['three bytes', [0x25, 0x50, 0x44], null],
  ])('%s', (_case, bytes, kind) => {
    expect(fileKind(new Uint8Array(bytes))).toBe(kind);
  });
});
