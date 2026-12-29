import { countryNames } from '@credalent/billing';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { historyOf, listed } from '@/features/ops/domain/countries.ts';
import { countriesAndVat, platformOperator } from '@/server/operator';
import { CountriesClient } from './CountriesClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('plans.manage');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.countries.title') };
}

// Countries and VAT (AIV-P5-074): owners only, and not found while the pilot runs (countriesAndVat, server/operator.ts).
// Loading and error: loading.tsx and error.tsx beside this page.
export default async function CountriesPage() {
  await platformOperator('plans.manage');
  const { countries, rules, version, today, operator } = await countriesAndVat();
  return (
    <CountriesClient
      rows={listed(countries)}
      history={historyOf(rules)}
      version={version}
      names={countryNames()}
      today={today}
      operator={operator}
    />
  );
}
