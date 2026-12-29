import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CountriesPage as Props } from '@/features/ops/domain/countries.ts';
import CountriesPage, { generateMetadata } from './page.tsx';

// AIV-P5-074: the page is for owners (the pilot's 404 and each role are tested with operator.ts). Synthetic ids.
const operator = vi.fn<() => Promise<{ userId: string }>>();
const countriesAndVat = vi.fn(async () => ({
  countries: [],
  rules: [],
  version: 1,
  today: '2026-11-20',
  operator: 'Pia Platform',
}));
vi.mock('@/server/operator', () => ({
  platformOperator: () => operator(),
  countriesAndVat: () => countriesAndVat(),
}));

beforeEach(() => {
  vi.clearAllMocks();
  operator.mockResolvedValue({ userId: '0190d4a2-0000-7000-8000-00000000a001' });
});

describe('the Countries and VAT page (server)', () => {
  it('gives the screen its list, the version to save against and every country by name', async () => {
    const { props } = (await CountriesPage()) as { props: Props };
    expect(props).toMatchObject({ rows: [], version: 1, today: '2026-11-20', operator: 'Pia Platform' });
    expect(props.names['sg']).toBe('Singapore');
    expect((await generateMetadata()).title).toBe('Countries and VAT');
  });

  // SAFETY: mutation check: removed `await platformOperator()` from the page -> this test failed (the master was read)
  it('a non-operator is refused before anything is read', async () => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(CountriesPage()).rejects.toThrow('403');
    expect(countriesAndVat).not.toHaveBeenCalled();
  });
});
