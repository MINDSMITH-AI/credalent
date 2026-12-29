'use server';

import { VatError } from '@credalent/billing';
import { revalidatePath } from 'next/cache';
import { addVatCountry, addVatRate, countriesAndVat, platformOperator, retireVatCountry } from '@/server/operator';
import {
  COUNTRIES_PAGE,
  countryRuleSchema,
  retireCountrySchema,
  type CountryResult,
  type CountryRuleRequest,
  type RetireCountryRequest,
} from '../domain/countries.ts';

/** An expected refusal comes back as its code, a stale one with who saved first; anything else is a failure and throws. */
async function refusing(work: () => Promise<void>): Promise<CountryResult> {
  try {
    await work();
  } catch (error) {
    if (!(error instanceof VatError)) throw error;
    if (error.code !== 'stale') return { ok: false, error: error.code };
    const { rules } = await countriesAndVat();
    const last = rules.toSorted((a, b) => b.version - a.version)[0];
    return {
      ok: false,
      error: 'stale',
      ...(last && { by: { name: last.publisher, version: last.version, at: last.publishedAt } }),
    };
  }
  revalidatePath(COUNTRIES_PAGE);
  return { ok: true };
}

/** Adds a country and how VAT applies there, once the operator confirmed it (AIV-P5-074). Owners only: anyone else gets a 403. */
export async function addCountry(input: CountryRuleRequest): Promise<CountryResult> {
  await platformOperator('plans.manage');
  const { expectedVersion, reason, ...rule } = countryRuleSchema.parse(input);
  return refusing(() => addVatCountry({ expectedVersion, reason, rule }));
}

/** A new treatment of a country from a later day. */
export async function addRate(input: CountryRuleRequest): Promise<CountryResult> {
  await platformOperator('plans.manage');
  const checked = countryRuleSchema.parse(input);
  return refusing(() => addVatRate(checked));
}

/** Retires a country from today: it stays in the list, and no new subscription or invoice can use it. */
export async function retireCountry(input: RetireCountryRequest): Promise<CountryResult> {
  await platformOperator('plans.manage');
  const checked = retireCountrySchema.parse(input);
  return refusing(() => retireVatCountry(checked));
}
