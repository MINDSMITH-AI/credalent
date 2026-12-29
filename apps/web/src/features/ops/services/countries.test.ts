import { VatError } from '@credalent/billing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addCountry, addRate, retireCountry } from './countries.ts';

// AIV-P5-074: the Countries and VAT server actions, called directly. Synthetic ids and names.
const operator = vi.fn<() => Promise<{ userId: string }>>();
const write = vi.fn(async (..._args: unknown[]) => {});
const at = new Date('2026-12-11T06:41:00Z');
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/server/operator', () => ({
  platformOperator: () => operator(),
  addVatCountry: (input: unknown) => write('add', input),
  addVatRate: (input: unknown) => write('rate', input),
  retireVatCountry: (input: unknown) => write('retire', input),
  countriesAndVat: async () => ({
    rules: [
      { version: 3, publisher: 'Theo Platform', publishedAt: at },
      { version: 1, publisher: null, publishedAt: new Date(0) },
    ],
  }),
}));

const rule = {
  expectedVersion: 2,
  countryKey: 'sg',
  treatment: 'reverse_charge' as const,
  rateBp: null,
  effectiveFrom: '2027-02-01',
  reason: 'First customer in Singapore',
};
const { expectedVersion, countryKey, reason } = rule;
const calls = {
  addCountry: () => addCountry(rule),
  addRate: () => addRate(rule),
  retireCountry: () => retireCountry({ expectedVersion, countryKey, reason }),
};

beforeEach(() => {
  vi.clearAllMocks();
  operator.mockResolvedValue({ userId: '0190d4a2-0000-7000-8000-00000000a002' });
});

describe('Countries and VAT (server actions)', () => {
  // SAFETY: mutation check: removed `await platformOperator()` from each action in turn -> its case here failed (it wrote)
  it.each(Object.entries(calls))('%s: anyone but an owner gets a 403, and nothing is written', async (_name, call) => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(call()).rejects.toThrow('403');
    expect(write).not.toHaveBeenCalled();
  });

  it('refuses a request that names its own label or currency: the server gives both', async () => {
    await expect(addCountry({ ...rule, label: 'Singapore', currency: 'USD' } as never)).rejects.toThrow();
    await expect(retireCountry(rule as never)).rejects.toThrow();
    expect(write).not.toHaveBeenCalled();
  });

  it('answers a refusal as its code, a stale save with who saved first, and rethrows anything else', async () => {
    write.mockRejectedValueOnce(new VatError('key_taken'));
    expect(await calls.addCountry()).toEqual({ ok: false, error: 'key_taken' });
    write.mockRejectedValueOnce(new VatError('stale'));
    expect(await calls.addRate()).toEqual({ ok: false, error: 'stale', by: { name: 'Theo Platform', version: 3, at } });
    write.mockRejectedValueOnce(new Error('db down'));
    await expect(calls.retireCountry()).rejects.toThrow('db down');
    expect(await calls.addCountry()).toEqual({ ok: true });
  });
});
