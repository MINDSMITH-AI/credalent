import { docx, oversizedDocx, paragraph, pdf } from '@credalent/documents/fixtures';
import { ForbiddenError, type Role } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readJobDescription } from './readJobDescription.ts';

// AIV-P1-670 Scenarios: uploading a PDF or Word file fills the description box; a file Credalent cannot read leaves it as it was.
let role: Role = 'recruiter';
const authorize = vi.fn(async (c: { role: Role }) => {
  if (c.role !== 'admin' && c.role !== 'recruiter') throw new ForbiddenError();
});
const warn = vi.hoisted(() => vi.fn());
vi.mock('@credalent/observability', () => ({ log: { warn } }));
vi.mock('@/server/workspace', () => ({
  getWorkspaces: () => ({ authorize }),
  inActiveWorkspace: async (fn: (c: { role: Role }) => Promise<unknown>) => {
    try {
      return { value: await fn({ role }) };
    } catch (error) {
      if (error instanceof ForbiddenError) throw new Error('NEXT_HTTP_ERROR_FALLBACK;403', { cause: error });
      throw error;
    }
  },
}));
vi.mock('next/navigation', () => ({
  forbidden: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;403');
  },
  unstable_rethrow: (error: unknown) => {
    if (error instanceof Error && error.message.startsWith('NEXT_')) throw error;
  },
}));

const text = 'Senior AI Engineer, Meridian Digital, Dubai, on-site';
const read = (bytes: Uint8Array, name = 'synthetic-job-description.pdf') => {
  const data = new FormData();
  data.set('file', new File([bytes as BlobPart], name));
  return readJobDescription(data);
};

beforeEach(() => {
  role = 'recruiter';
  warn.mockClear();
});

describe('readJobDescription (server action)', () => {
  it.each([
    ['pdf', pdf([{ lines: [[60, 780, text]] }])],
    ['docx', docx(paragraph(text))],
  ])('reads the text of a %s', async (_kind, bytes) => {
    await expect(read(bytes)).resolves.toEqual({ status: 'read', text });
  });

  it.each([
    ['a scanned PDF with no text', pdf([{ lines: [], image: true }]), 'noText'],
    ['a corrupt PDF', new TextEncoder().encode('%PDF-1.4 broken'), 'unreadable'],
    [
      'a PDF of 40 pages',
      pdf(Array.from({ length: 40 }, () => ({ lines: [[60, 780, text]] as [number, number, string][] }))),
      'tooLong',
    ],
    ['a .docx over 5 MB when unzipped', oversizedDocx(), 'tooLarge'],
    ['a DOCX of more text than the description box holds', docx(paragraph('word '.repeat(5000))), 'tooLong'],
    ['a PNG renamed to .pdf', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]), 'unsupported'],
  ] as const)('%s gets one fixed status', async (_what, bytes, status) => {
    await expect(read(bytes, 'renamed.pdf')).resolves.toEqual({ status });
  });

  // SAFETY: mutation check: logged the file name in the catch -> this test failed
  it('puts nothing of the file in a log: not its text, not its name', async () => {
    await read(new TextEncoder().encode(`%PDF-1.4 ${text}`), 'Meridian Digital Job.pdf');
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/Meridian|Dubai|Job\.pdf/);
  });

  // SAFETY: mutation check: removed the `job.create` authorize call -> the hiring owner's read went through and this test failed
  it.each(['hiring_owner', 'interviewer'] as const)('refuses a %s with 403 and reads nothing', async (refused) => {
    role = refused;
    await expect(read(pdf([{ lines: [[60, 780, text]] }]))).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
  });
});
