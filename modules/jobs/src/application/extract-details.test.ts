import { EXTRACT_WORK_MODES } from '@credalent/ai';
import { describe, expect, it, vi } from 'vitest';
import { WORK_PATTERNS } from '../domain/job.ts';
import { detailsExtraction } from './extract-details.ts';

const description = 'Senior AI Engineer\nMeridian Digital is hiring in Dubai. This is an on-site role.';
const cite = (quote: string) => [{ sourceId: 'description', quote, start: 0, end: quote.length, claim: false }];
const missing = { found: false } as const;
const extract = (answer: unknown) =>
  detailsExtraction({ generateStructured: vi.fn().mockResolvedValue(answer) } as never).extractDetails(
    'w1',
    description,
  );

describe('read the job details (AIV-P1-670)', () => {
  it('keeps each stated fact with its quote, and leaves an unstated one empty', async () => {
    const result = await extract({
      title: { found: true, value: 'Senior AI Engineer', citations: cite('Senior AI Engineer') },
      company: { found: true, value: 'Meridian Digital', citations: cite('Meridian Digital is hiring in Dubai.') },
      location: missing,
      workMode: { found: true, value: 'on_site', citations: cite('This is an on-site role.') },
    });
    expect(result.title).toEqual({ value: 'Senior AI Engineer', quote: 'Senior AI Engineer' });
    expect(result.company?.value).toBe('Meridian Digital');
    expect(result.workMode?.value).toBe('on_site');
    expect(result.location).toBeNull();
  });

  // SAFETY: mutation check: removed the quote test in keepCited -> this test failed
  it('drops a fact that cites nothing', async () => {
    const result = await extract({
      title: { found: true, value: 'Senior AI Engineer', citations: [] },
      company: missing,
      location: missing,
      workMode: missing,
    });
    expect(result.title).toBeNull();
  });

  it('drops an empty value and a work mode the job does not know', async () => {
    const result = await extract({
      title: missing,
      company: { found: true, value: '  ', citations: cite('x') },
      location: missing,
      workMode: { found: true, value: 'anywhere', citations: cite('x') },
    });
    expect(result.company).toBeNull();
    expect(result.workMode).toBeNull();
  });

  it('asks the model for the same work modes the job stores', () => {
    expect([...EXTRACT_WORK_MODES]).toEqual([...WORK_PATTERNS]);
  });
});
