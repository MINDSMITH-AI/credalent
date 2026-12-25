import { describe, expect, it, vi } from 'vitest';
import { generateMetadata as appLayout } from './layout.tsx';
import { generateMetadata as inbox } from './inbox/page.tsx';
import { interviewMetadata } from './interviews/[interviewId]/metadata.ts';
import { generateMetadata as compare } from './jobs/(job)/[jobId]/compare/page.tsx';
import { generateMetadata as message } from './jobs/(job)/[jobId]/message/page.tsx';
import { jobPageMetadata } from './jobs/(job)/[jobId]/metadata.ts';
import { packMetadata } from './jobs/(job)/[jobId]/packs/[packId]/metadata.ts';
import { generateMetadata as jobs } from './jobs/(list)/page.tsx';

vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
const found = vi.hoisted(() => ({ job: vi.fn(), pack: vi.fn(), interview: vi.fn(), access: vi.fn(), full: vi.fn() }));
vi.mock('@/features/compare/services/loadCompare.ts', () => ({
  loadCompare: found.full,
  loadCompareAccess: found.access,
}));
vi.mock('@/features/message-candidates/services/loadMessage.ts', () => ({
  loadMessage: found.full,
  loadMessageAccess: found.access,
}));
vi.mock('./jobs/(job)/[jobId]/loadJob.ts', () => ({ loadJob: found.job }));
vi.mock('./jobs/(job)/[jobId]/packs/[packId]/loadPackOnce.ts', () => ({ loadPackOnce: found.pack }));
vi.mock('./interviews/[interviewId]/seesInterviewOnce.ts', () => ({ seesInterviewOnce: found.interview }));

describe('page titles (WCAG 2.4.2)', () => {
  // SAFETY: mutation check: inbox page used screenMetadata('jobs') -> this test failed
  it('each section has its own title inside the "· Credalent" template', async () => {
    expect((await inbox()).title).toBe('Inbox');
    expect((await jobs()).title).toBe('Jobs');
    expect((await appLayout()).title).toEqual({ template: '%s · Credalent', default: 'Credalent' });
    expect((await appLayout()).robots).toEqual({ index: false, follow: false });
  });

  // The server sends "Not found", but once the page has hydrated the browser shows the title its metadata gave. Metadata
  // that ends in the same 404 gives the not-found page's.
  // SAFETY: mutation check: dropped each notFound() from the three metadata functions -> this test failed each time
  it('a page whose job, pack or interview is not found has no title of its own', async () => {
    const job = { params: Promise.resolve({ jobId: 'j1' }) };
    const pack = { params: Promise.resolve({ jobId: 'j1', packId: 'p1' }) };
    const interview = { params: Promise.resolve({ interviewId: 'i1' }) };
    found.job.mockResolvedValue({ header: { job: { title: 'Senior AI Engineer' } } });
    found.pack.mockResolvedValue({});
    found.interview.mockResolvedValue(true);
    expect((await packMetadata(pack)).title).toBe('Decision · Senior AI Engineer');
    expect((await interviewMetadata('scorecard.pageTitle')(interview)).title).toBe('Interview scorecard');

    // A refusal thrown by the read is the 403 page's title; any other failure is the error page's to answer.
    // SAFETY: mutation check: packMetadata without orNoAccess, and orNoAccess for every error -> this test failed
    found.pack.mockRejectedValueOnce(Object.assign(new Error(), { digest: 'NEXT_HTTP_ERROR_FALLBACK;403' }));
    expect((await packMetadata(pack)).title).toBe('No access');
    found.pack.mockRejectedValueOnce(new Error('database down'));
    await expect(packMetadata(pack)).rejects.toThrow('database down');

    found.pack.mockResolvedValue('notFound');
    await expect(packMetadata(pack)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
    found.interview.mockResolvedValue(false);
    await expect(interviewMetadata('scorecard.pageTitle')(interview)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
    found.job.mockResolvedValue({ missing: 'notFound' });
    await expect(jobPageMetadata('rubric')(job)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
    found.job.mockResolvedValue({ missing: 'forbidden' });
    expect((await jobPageMetadata('rubric')(job)).title).toBe('No access');
  });

  // AIV-P1-709: Next runs a page's metadata for every prefetched link, so it must not read what the page reads.
  // SAFETY: mutation check: each metadata back on loadCompare or loadMessage -> this test failed
  it.each([
    ['Compare', compare],
    ['Message candidates', message],
  ])(
    '%s: the title and the 404 come from the light access read, never the page’s full read',
    async (name, metadata) => {
      const props = { params: Promise.resolve({ jobId: 'j1' }), searchParams: Promise.resolve({}) } as never;
      found.job.mockResolvedValue({ header: { job: { title: 'Senior AI Engineer' } } });
      found.access.mockResolvedValue('ok');
      expect((await metadata(props)).title).toBe(`${name} · Senior AI Engineer`);
      found.access.mockResolvedValue('notFound');
      await expect(metadata(props)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
      expect(found.full).not.toHaveBeenCalled();
    },
  );

  it('Message candidates: a refused member gets the title of the 403 page', async () => {
    found.access.mockResolvedValue('forbidden');
    const props = { params: Promise.resolve({ jobId: 'j1' }), searchParams: Promise.resolve({}) } as never;
    expect((await message(props)).title).toBe('No access');
  });
});
