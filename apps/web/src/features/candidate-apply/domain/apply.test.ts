import { describe, expect, it } from 'vitest';
import { applyErrors, applyInput, badLink, countWord, cvFileError, filledLinks, formatSize } from './apply.ts';

describe('countWord and badLink', () => {
  it('writes the rubric size as the copy reads, and flags only a filled link that is not a web address', () => {
    expect([countWord(6), countWord(4), countWord(11)]).toEqual(['six', 'four', '11']);
    expect([badLink(''), badLink('  '), badLink('https://a.credalent.example'), badLink('nope')]).toEqual([
      false,
      false,
      false,
      true,
    ]);
  });
});

// AIV-P1-376: the CV's type and size, checked before anything is uploaded.
describe('cvFileError and formatSize', () => {
  const MB = 1024 * 1024;
  it.each([
    ['a PDF', 'cv-sample.pdf', 2 * MB, null],
    ['a Word file, any case', 'CV-SAMPLE.DOCX', 1000, null],
    ['exactly 10 MB', 'cv-sample.pdf', 10 * MB, null],
    ['a 15 MB PDF', 'cv-sample.pdf', 15 * MB, 'tooBig'],
    ['an .exe file', 'cv-sample.exe', 2048, 'wrongType'],
    ['a file with no extension', 'cv-sample', 2048, 'wrongType'],
    ['a large .exe: the type is said first', 'cv-sample.exe', 15 * MB, 'wrongType'],
  ] as const)('%s', (_label, name, size, expected) => {
    expect(cvFileError({ name, size })).toBe(expected);
  });

  it('writes a size as the candidate reads it', () => {
    expect([formatSize(2_516_582), formatSize(348_160), formatSize(10)]).toEqual(['2.4 MB', '340 KB', '1 KB']);
  });
});

// AIV-P3-008: the form's schema, which the browser and the server both parse. Synthetic cast only.
const valid = {
  slug: 'senior-ai-engineer-3f9a1c0b2d4e',
  applyKey: '0190d4a2-0000-7000-8000-00000000a901',
  fullName: 'Sara Al Qahtani',
  shownEmail: 'sara.alqahtani@example.com',
  location: 'Riyadh, Saudi Arabia',
  cvFileId: null,
  workLinks: ['https://github.com/example/llm-eval-harness', ''],
  consent: true,
};

describe('applyInput', () => {
  it('accepts a full application, and one with a CV and no work links', () => {
    expect(applyErrors(valid)).toBeNull();
    expect(applyErrors({ ...valid, cvFileId: '0190d4a2-0000-7000-8000-00000000f001', workLinks: ['', ''] })).toBeNull();
  });

  // SAFETY: mutation check: changed consent: z.literal(true) to z.boolean() -> this test failed (no message, the form would send)
  it('Scenario: Consent is required: "Tick the box to agree before you send."', () => {
    expect(applyErrors({ ...valid, consent: false })).toEqual({ consent: 'consentRequired' });
    expect(applyInput.safeParse({ ...valid, consent: undefined }).success).toBe(false);
  });

  it('asks for a name', () => {
    expect(applyErrors({ ...valid, fullName: '   ' })).toEqual({ fullName: 'fullNameRequired' });
  });

  it('takes web links only, and a blank link is no link', () => {
    expect(applyErrors({ ...valid, workLinks: ['javascript:alert(1)', ''] })).toEqual({ workLinks: 'linkInvalid' });
    expect(applyErrors({ ...valid, workLinks: ['not a link', ''] })).toEqual({ workLinks: 'linkInvalid' });
    expect(applyErrors({ ...valid, workLinks: ['', ''] })).toBeNull();
    expect(filledLinks(['https://a.credalent.example', ''])).toEqual(['https://a.credalent.example']);
  });

  it('names the job by its public slug and refuses anything else posted, such as a workspace id, a job id or an email', () => {
    expect(applyInput.safeParse({ ...valid, slug: 'Not A Slug' }).success).toBe(false);
    expect(applyInput.safeParse({ ...valid, workspaceId: '0190d4a2-0000-7000-8000-000000000001' }).success).toBe(false);
    expect(applyInput.safeParse({ ...valid, email: 'someone.else@example.com' }).success).toBe(false);
    expect(applyInput.safeParse({ ...valid, jobId: '0190d4a2-0000-7000-8000-000000001031' }).success).toBe(false);
  });

  it('allows at most two work links', () => {
    expect(applyInput.safeParse({ ...valid, workLinks: ['', '', ''] }).success).toBe(false);
  });
});
